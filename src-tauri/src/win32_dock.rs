use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, Mutex,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::models::{DockMetrics, HitRect, VisibilityPayload};

/// Compact horizontal overlay height anchored at the bottom of the screen (cuts WebView2 GPU/RAM ~10x).
pub const DOCK_COMPACT_HEIGHT: f64 = 110.0;
/// Fallback expanded height on non-Windows hosts; on Windows the overlay expands cleanly to
/// the monitor height while the detail management window is open (still 100% click-through outside `popup_rect`).
#[allow(dead_code)]
pub const DOCK_POPUP_HEIGHT: f64 = 760.0;

/// Shared Bottom-Strip Transparent Overlay, Rust Global Hit-Test (`GetCursorPos`),
/// fail-safe click-through, and visibility controller.
pub struct DockState {
    pub user_hidden: AtomicBool,
    pub fullscreen_hidden: AtomicBool,
    pub view_only_mode: AtomicBool,
    pub click_through_enabled: AtomicBool,
    pub popup_open: AtomicBool,
    pub hitboxes_rev: AtomicU64,
    pub last_cursor_state: Mutex<Option<(i32, i32, bool, u64)>>,
    pub popup_rect: Mutex<Option<HitRect>>,
    pub frontend_hitboxes: Mutex<Vec<HitRect>>,
    pub entity_hitboxes: Mutex<Vec<HitRect>>,
    pub last_metrics: Mutex<DockMetrics>,
    /// Cached physical geometry `(screen_w, screen_h, win_h)`.
    pub last_phys_size: Mutex<(i32, i32, i32)>,
    /// Customizable global Panic / Boss Key combo (default `"Ctrl+Alt+H"`).
    pub boss_key_hotkey: Mutex<String>,
    pub boss_key_rev: AtomicU64,
    /// Customizable global Detail Panel toggle shortcut (default `"Alt+Shift+R"`).
    pub panel_toggle_hotkey: Mutex<String>,
    pub panel_toggle_rev: AtomicU64,
}

impl Default for DockState {
    fn default() -> Self {
        Self {
            user_hidden: AtomicBool::new(false),
            fullscreen_hidden: AtomicBool::new(false),
            view_only_mode: AtomicBool::new(false),
            click_through_enabled: AtomicBool::new(true),
            popup_open: AtomicBool::new(false),
            hitboxes_rev: AtomicU64::new(1),
            last_cursor_state: Mutex::new(None),
            popup_rect: Mutex::new(None),
            frontend_hitboxes: Mutex::new(Vec::new()),
            entity_hitboxes: Mutex::new(Vec::new()),
            last_metrics: Mutex::new(DockMetrics {
                width: 1920.0,
                height: DOCK_COMPACT_HEIGHT,
                taskbar_height: 40.0,
                dpi_scale: 1.0,
                popup_open: false,
            }),
            last_phys_size: Mutex::new((0, 0, 0)),
            boss_key_hotkey: Mutex::new("Ctrl+Alt+H".to_string()),
            boss_key_rev: AtomicU64::new(1),
            panel_toggle_hotkey: Mutex::new("Alt+Shift+R".to_string()),
            panel_toggle_rev: AtomicU64::new(1),
        }
    }
}

impl DockState {
    pub fn is_effectively_visible(&self) -> bool {
        !self.user_hidden.load(Ordering::Relaxed) && !self.fullscreen_hidden.load(Ordering::Relaxed)
    }

    pub fn set_boss_key_hotkey(&self, hotkey: &str) {
        let trimmed = hotkey.trim();
        if trimmed.is_empty() {
            return;
        }
        if let Ok(mut g) = self.boss_key_hotkey.lock() {
            if *g != trimmed {
                *g = trimmed.to_string();
                self.boss_key_rev.fetch_add(1, Ordering::Relaxed);
            }
        }
    }

    pub fn set_panel_toggle_hotkey(&self, hotkey: &str) {
        let trimmed = hotkey.trim();
        if trimmed.is_empty() {
            return;
        }
        if let Ok(mut g) = self.panel_toggle_hotkey.lock() {
            if *g != trimmed {
                *g = trimmed.to_string();
                self.panel_toggle_rev.fetch_add(1, Ordering::Relaxed);
            }
        }
    }

    fn bump_hitboxes_rev(&self) {
        self.hitboxes_rev.fetch_add(1, Ordering::Relaxed);
    }

    fn invalidate_cursor_cache(&self) {
        if let Ok(mut guard) = self.last_cursor_state.lock() {
            *guard = None;
        }
    }

    pub fn update_frontend_hitboxes(&self, rects: Vec<HitRect>) {
        if let Ok(mut guard) = self.frontend_hitboxes.lock() {
            *guard = rects;
        }
        self.bump_hitboxes_rev();
    }

    pub fn update_entity_hitboxes(&self, rects: Vec<HitRect>) {
        if let Ok(mut guard) = self.entity_hitboxes.lock() {
            *guard = rects;
        }
        self.bump_hitboxes_rev();
    }

    pub fn set_popup_rect(&self, rect: Option<HitRect>) {
        if let Ok(mut guard) = self.popup_rect.lock() {
            *guard = rect;
        }
        self.bump_hitboxes_rev();
    }
}

/// Official Tauri v2 click-through toggle (only invokes Win32/WebView API on state transition
/// unless `force` is true).
fn set_ignore_cursor(window: &WebviewWindow, dock: &DockState, enabled: bool, force: bool) {
    let prev = dock.click_through_enabled.swap(enabled, Ordering::Relaxed);
    if force || prev != enabled {
        let _ = window.set_ignore_cursor_events(enabled);
    }
}

// ============================================================================
// Windows Win32 Overlay & Global GetCursorPos Hit-Test Implementation
// ============================================================================
#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
        MOD_SHIFT,
    };
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetClassNameW, GetCursorPos, GetForegroundWindow, GetSystemMetrics,
        GetWindowLongPtrW, GetWindowRect, PeekMessageW, SetWindowLongPtrW, SetWindowPos,
        ShowWindow, GWL_EXSTYLE, GWL_STYLE, HWND_TOPMOST, MSG, PM_REMOVE, SM_CXSCREEN,
        SM_CYSCREEN, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
        SW_HIDE, SW_SHOWNOACTIVATE, WM_HOTKEY, WS_CAPTION, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_THICKFRAME,
    };

    fn get_hwnd(window: &WebviewWindow) -> Option<HWND> {
        window
            .hwnd()
            .ok()
            .map(|raw| HWND(raw.0 as *mut core::ffi::c_void))
    }

    fn query_taskbar_rect() -> Option<RECT> {
        unsafe {
            let tray_hwnd = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()).ok()?;
            if tray_hwnd.0.is_null() {
                return None;
            }
            let mut rect = RECT::default();
            GetWindowRect(tray_hwnd, &mut rect).ok()?;
            if rect.right > rect.left && rect.bottom > rect.top {
                Some(rect)
            } else {
                None
            }
        }
    }

    fn get_dpi_scale(hwnd: HWND) -> f64 {
        unsafe {
            let dpi = GetDpiForWindow(hwnd);
            if dpi == 0 {
                1.0
            } else {
                dpi as f64 / 96.0
            }
        }
    }

    /// Apply borderless layered toolwindow + topmost + no-activate styles and enforce
    /// 100% click-through via Tauri v2 `set_ignore_cursor_events(true)` immediately.
    pub fn configure_window_styles(window: &WebviewWindow, dock: &DockState) {
        if let Some(hwnd) = get_hwnd(window) {
            unsafe {
                let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                let ex = current
                    | (WS_EX_LAYERED.0 as isize)
                    | (WS_EX_TOOLWINDOW.0 as isize)
                    | (WS_EX_NOACTIVATE.0 as isize)
                    | (WS_EX_TOPMOST.0 as isize);
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
                );
            }
        }
        set_ignore_cursor(window, dock, true, true);
    }

    /// Size the transparent overlay as a compact bottom strip anchored flush with the bottom of
    /// the primary monitor: `110px` logical height by default, expanding dynamically to `310px`
    /// while the Popup UI is open, and immediately collapsing back to `110px` on close.
    pub fn sync_dock_geometry(
        window: &WebviewWindow,
        dock: &DockState,
        force_apply: bool,
    ) -> Option<DockMetrics> {
        let hwnd = get_hwnd(window)?;
        let dpi_scale = window
            .scale_factor()
            .unwrap_or_else(|_| get_dpi_scale(hwnd))
            .max(0.5);

        let (screen_w, screen_h) = unsafe {
            let cx = GetSystemMetrics(SM_CXSCREEN).max(640);
            let cy = GetSystemMetrics(SM_CYSCREEN).max(480);
            (cx, cy)
        };

        let popup_open = dock.popup_open.load(Ordering::Relaxed);
        let win_h = if popup_open {
            // Expand transparent overlay to full monitor height so the detail window can be
            // freely dragged and resized anywhere on screen (click-through outside popup_rect).
            (screen_h - 1).max(320)
        } else {
            ((DOCK_COMPACT_HEIGHT * dpi_scale).round() as i32)
                .clamp(80, (screen_h - 1).max(80))
        };
        let win_y = (screen_h - win_h).max(1);

        let tray_h_phys = query_taskbar_rect()
            .map(|r| (r.bottom - r.top).clamp(32, 140))
            .unwrap_or_else(|| (40.0 * dpi_scale).round() as i32);

        let metrics = DockMetrics {
            width: screen_w as f64 / dpi_scale,
            height: win_h as f64 / dpi_scale,
            taskbar_height: (tray_h_phys as f64 / dpi_scale).clamp(36.0, 96.0),
            dpi_scale,
            popup_open,
        };

        let geom_changed = if let Ok(mut phys) = dock.last_phys_size.lock() {
            let changed = *phys != (screen_w, screen_h, win_h);
            if changed {
                *phys = (screen_w, screen_h, win_h);
            }
            changed
        } else {
            true
        };

        unsafe {
            if force_apply || geom_changed {
                let flags = if force_apply && dock.is_effectively_visible() {
                    SWP_NOACTIVATE | SWP_SHOWWINDOW
                } else {
                    SWP_NOACTIVATE
                };
                let _ = SetWindowPos(hwnd, HWND_TOPMOST, 0, win_y, screen_w, win_h, flags);
            } else if dock.is_effectively_visible() {
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                );
            }
        }

        if let Ok(mut guard) = dock.last_metrics.lock() {
            *guard = metrics.clone();
        }
        Some(metrics)
    }

    pub fn set_window_visible(window: &WebviewWindow, visible: bool) {
        let Some(hwnd) = get_hwnd(window) else {
            return;
        };
        unsafe {
            if visible {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                );
            } else {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
    }

    fn is_desktop_shell_class(hwnd: HWND) -> bool {
        let mut buf = [0u16; 64];
        let len = unsafe { GetClassNameW(hwnd, &mut buf) } as usize;
        if len == 0 {
            return false;
        }
        let name = String::from_utf16_lossy(&buf[..len]);
        matches!(
            name.as_str(),
            "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "NotifyIconOverflowWindow"
        )
    }

    /// Strict fullscreen detector (D3D exclusive + Borderless Fullscreen video/game):
    /// Hides overlay when Windows reports `QUNS_RUNNING_D3D_FULL_SCREEN` OR when the foreground
    /// non-shell window is a borderless full-monitor surface (e.g., Chrome/Edge YouTube fullscreen
    /// or Borderless Windowed game), while NEVER false-triggering on maximized desktop apps or Taskbar.
    pub fn is_fullscreen_active(window: &WebviewWindow) -> bool {
        unsafe {
            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return false;
            }
            if get_hwnd(window) == Some(fg) {
                return false;
            }
            if is_desktop_shell_class(fg) {
                return false;
            }
            if let Ok(tray_hwnd) = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()) {
                if !tray_hwnd.0.is_null() && fg == tray_hwnd {
                    return false;
                }
            }
            if let Ok(sec_tray) = FindWindowW(w!("Shell_SecondaryTrayWnd"), PCWSTR::null()) {
                if !sec_tray.0.is_null() && fg == sec_tray {
                    return false;
                }
            }

            if let Ok(state) = SHQueryUserNotificationState() {
                if state == QUNS_RUNNING_D3D_FULL_SCREEN {
                    return true;
                }
            }

            // Borderless Fullscreen check (covers entire primary screen without standard titlebar)
            let mut rc = RECT::default();
            if GetWindowRect(fg, &mut rc).is_ok() {
                let sw = GetSystemMetrics(SM_CXSCREEN);
                let sh = GetSystemMetrics(SM_CYSCREEN);
                let covers_screen = sw > 0
                    && sh > 0
                    && rc.left <= 0
                    && rc.top <= 0
                    && rc.right >= sw
                    && rc.bottom >= sh;
                if covers_screen {
                    let style = GetWindowLongPtrW(fg, GWL_STYLE) as u32;
                    let has_caption = (style & WS_CAPTION.0) == WS_CAPTION.0;
                    let has_thickframe = (style & WS_THICKFRAME.0) == WS_THICKFRAME.0;
                    if !has_caption && !has_thickframe {
                        return true;
                    }
                }
            }
            false
        }
    }

    /// Global Rust Hit-Test (runs every 40ms on a dedicated background thread):
    /// 1. View-Only Mode or hidden overlay -> ALWAYS click-through (`true`).
    /// 2. Fast-path cache: skips Win32 geometry queries when cursor `(x, y)`, `popup_open`,
    ///    and `hitboxes_rev` have not changed since the last poll.
    /// 3. Absolute Fail-Safe: When Popup is CLOSED and cursor is above
    ///    `screen_height - taskbar_height - 15px` -> ALWAYS click-through (`true`).
    /// 4. Converts physical `GetCursorPos` coordinates using cached DPI `scale_factor`
    ///    and only disables click-through while cursor is inside a registered Hitbox.
    pub fn poll_cursor_hit_test(window: &WebviewWindow, dock: &DockState) {
        if dock.view_only_mode.load(Ordering::Relaxed) || !dock.is_effectively_visible() {
            set_ignore_cursor(window, dock, true, false);
            return;
        }

        let mut pt = POINT::default();
        unsafe {
            if GetCursorPos(&mut pt).is_err() {
                return;
            }
        }

        let popup_open = dock.popup_open.load(Ordering::Relaxed);
        let rev = dock.hitboxes_rev.load(Ordering::Relaxed);

        // Fast-path: if cursor, popup state, and hitboxes revision are identical, skip work!
        if let Ok(mut last) = dock.last_cursor_state.lock() {
            if *last == Some((pt.x, pt.y, popup_open, rev)) {
                return;
            }
            *last = Some((pt.x, pt.y, popup_open, rev));
        }

        let Some(hwnd) = get_hwnd(window) else {
            return;
        };

        let (scale_factor, taskbar_h_logical, cached_screen_h) = {
            let m = dock.last_metrics.lock().ok();
            let p = dock.last_phys_size.lock().ok();
            (
                m.as_ref().map(|g| g.dpi_scale).unwrap_or(1.0).max(0.5),
                m.as_ref().map(|g| g.taskbar_height).unwrap_or(40.0),
                p.as_ref().map(|g| g.1).unwrap_or(0),
            )
        };

        let mut win_rect = RECT::default();
        let screen_h_phys = unsafe {
            if GetWindowRect(hwnd, &mut win_rect).is_err() {
                return;
            }
            if cached_screen_h > 0 {
                cached_screen_h.max(win_rect.bottom)
            } else {
                GetSystemMetrics(SM_CYSCREEN).max(win_rect.bottom)
            }
        };

        if pt.x < win_rect.left
            || pt.x > win_rect.right
            || pt.y < win_rect.top
            || pt.y > win_rect.bottom
        {
            set_ignore_cursor(window, dock, true, false);
            return;
        }

        // ABSOLUTE FAIL-SAFE: Never block desktop clicks above the Taskbar when Popup is closed!
        let taskbar_h_phys = (taskbar_h_logical * scale_factor).round() as i32;
        let safety_margin_phys = (15.0 * scale_factor).round() as i32;
        if !popup_open && pt.y < (screen_h_phys - taskbar_h_phys - safety_margin_phys) {
            set_ignore_cursor(window, dock, true, false);
            return;
        }

        let local_x = (pt.x - win_rect.left) as f64 / scale_factor;
        let local_y = (pt.y - win_rect.top) as f64 / scale_factor;

        let mut hit = false;

        // 1. Open Popup UI bounds
        if popup_open {
            if let Ok(guard) = dock.popup_rect.lock() {
                if let Some(rect) = *guard {
                    if rect.contains(local_x, local_y) {
                        hit = true;
                    }
                }
            }
        }

        // 2. Frontend-synced Hitboxes (Hero, Monsters, Dropped Loots, Popup UI),
        //    falling back to Rust-computed entity hitboxes if frontend list is empty.
        if !hit {
            let checked_frontend = if let Ok(rects) = dock.frontend_hitboxes.lock() {
                if !rects.is_empty() {
                    for rect in rects.iter() {
                        if rect.contains(local_x, local_y) {
                            hit = true;
                            break;
                        }
                    }
                    true
                } else {
                    false
                }
            } else {
                false
            };

            if !checked_frontend {
                if let Ok(rects) = dock.entity_hitboxes.lock() {
                    for rect in rects.iter() {
                        if rect.contains(local_x, local_y) {
                            hit = true;
                            break;
                        }
                    }
                }
            }
        }

        set_ignore_cursor(window, dock, !hit, false);
    }

    fn parse_boss_key(spec: &str) -> (HOT_KEY_MODIFIERS, u32) {
        let mut mods = MOD_NOREPEAT;
        let mut vk: u32 = b'H' as u32;
        for part in spec.split('+') {
            let token = part.trim().to_ascii_uppercase();
            match token.as_str() {
                "CTRL" | "CONTROL" => mods |= MOD_CONTROL,
                "ALT" => mods |= MOD_ALT,
                "SHIFT" => mods |= MOD_SHIFT,
                "F8" => vk = 0x77,
                "F9" => vk = 0x78,
                "F10" => vk = 0x79,
                "F11" => vk = 0x7A,
                "F12" => vk = 0x7B,
                s if s.len() == 1 => {
                    let b = s.as_bytes()[0];
                    if b.is_ascii_alphanumeric() {
                        vk = b as u32;
                    }
                }
                _ => {}
            }
        }
        // If user picked a letter with no modifier, default to Ctrl+Alt so we don't hijack typing!
        if vk < 0x70 && (mods.0 & (MOD_CONTROL.0 | MOD_ALT.0 | MOD_SHIFT.0)) == 0 {
            mods |= MOD_CONTROL | MOD_ALT;
        }
        (mods, vk)
    }

    /// Global Hotkey thread using Win32 `RegisterHotKey`:
    /// - `HOTKEY_ID_BOSS` (0x7001): Boss Key (< 0.1s hide/show entire overlay)
    /// - `HOTKEY_ID_PANEL` (0x7002): Toggle Detail Management Window (`Alt+Shift+R` default)
    /// Automatically re-registers whenever either hotkey changes in Settings.
    pub fn spawn_boss_key_listener(app: AppHandle, dock: Arc<DockState>) {
        std::thread::spawn(move || {
            const HOTKEY_ID_BOSS: i32 = 0x7001;
            const HOTKEY_ID_PANEL: i32 = 0x7002;
            let mut active_boss_rev = 0u64;
            let mut active_panel_rev = 0u64;
            let mut boss_registered = false;
            let mut panel_registered = false;

            loop {
                let boss_rev = dock.boss_key_rev.load(Ordering::Relaxed);
                if boss_rev != active_boss_rev {
                    if boss_registered {
                        unsafe {
                            let _ = UnregisterHotKey(HWND::default(), HOTKEY_ID_BOSS);
                        }
                        boss_registered = false;
                    }
                    let spec = dock
                        .boss_key_hotkey
                        .lock()
                        .map(|g| g.clone())
                        .unwrap_or_else(|_| "Ctrl+Alt+H".to_string());
                    let (mods, vk) = parse_boss_key(&spec);
                    unsafe {
                        if RegisterHotKey(HWND::default(), HOTKEY_ID_BOSS, mods, vk).is_ok() {
                            boss_registered = true;
                        }
                    }
                    active_boss_rev = boss_rev;
                }

                let panel_rev = dock.panel_toggle_rev.load(Ordering::Relaxed);
                if panel_rev != active_panel_rev {
                    if panel_registered {
                        unsafe {
                            let _ = UnregisterHotKey(HWND::default(), HOTKEY_ID_PANEL);
                        }
                        panel_registered = false;
                    }
                    let spec = dock
                        .panel_toggle_hotkey
                        .lock()
                        .map(|g| g.clone())
                        .unwrap_or_else(|_| "Alt+Shift+R".to_string());
                    let (mods, vk) = parse_boss_key(&spec);
                    unsafe {
                        if RegisterHotKey(HWND::default(), HOTKEY_ID_PANEL, mods, vk).is_ok() {
                            panel_registered = true;
                        }
                    }
                    active_panel_rev = panel_rev;
                }

                unsafe {
                    let mut msg = MSG::default();
                    while PeekMessageW(&mut msg, HWND::default(), WM_HOTKEY, WM_HOTKEY, PM_REMOVE)
                        .as_bool()
                    {
                        if msg.message == WM_HOTKEY {
                            let id = msg.wParam.0 as i32;
                            if id == HOTKEY_ID_BOSS {
                                toggle_user_visibility(&app, &dock);
                            } else if id == HOTKEY_ID_PANEL {
                                ensure_user_visible(&app, &dock);
                                let _ = app.emit("toggle-detail-panel", ());
                            }
                        }
                    }
                }

                std::thread::sleep(Duration::from_millis(35));
            }
        });
    }
}

// ============================================================================
// Non-Windows Fallback Stubs
// ============================================================================
#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;

    pub fn configure_window_styles(window: &WebviewWindow, dock: &DockState) {
        set_ignore_cursor(window, dock, true, true);
    }

    pub fn sync_dock_geometry(
        _window: &WebviewWindow,
        dock: &DockState,
        _force_apply: bool,
    ) -> Option<DockMetrics> {
        let popup_open = dock.popup_open.load(Ordering::Relaxed);
        let metrics = DockMetrics {
            width: 1920.0,
            height: if popup_open {
                DOCK_POPUP_HEIGHT
            } else {
                DOCK_COMPACT_HEIGHT
            },
            taskbar_height: 40.0,
            dpi_scale: 1.0,
            popup_open,
        };
        if let Ok(mut guard) = dock.last_metrics.lock() {
            *guard = metrics.clone();
        }
        Some(metrics)
    }

    pub fn set_window_visible(window: &WebviewWindow, visible: bool) {
        if visible {
            let _ = window.show();
        } else {
            let _ = window.hide();
        }
    }

    pub fn is_fullscreen_active(_window: &WebviewWindow) -> bool {
        false
    }

    pub fn poll_cursor_hit_test(window: &WebviewWindow, dock: &DockState) {
        if dock.view_only_mode.load(Ordering::Relaxed) {
            set_ignore_cursor(window, dock, true, false);
        }
    }

    pub fn spawn_boss_key_listener(_app: AppHandle, _dock: Arc<DockState>) {}
}

// ============================================================================
// Public Cross-Platform API
// ============================================================================

pub fn init_docking(app: &AppHandle, dock: Arc<DockState>) {
    if let Some(window) = app.get_webview_window("main") {
        imp::configure_window_styles(&window, &dock);
        if let Some(metrics) = imp::sync_dock_geometry(&window, &dock, true) {
            let _ = app.emit("dock-metrics-changed", &metrics);
        }
    }

    // Dedicated global Panic / Boss Key listener thread (<0.1s hide/show)
    imp::spawn_boss_key_listener(app.clone(), Arc::clone(&dock));

    // Dedicated 40ms background OS thread for global GetCursorPos hit-testing
    let app_cursor = app.clone();
    let dock_cursor = Arc::clone(&dock);
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(40));
        if let Some(window) = app_cursor.get_webview_window("main") {
            imp::poll_cursor_hit_test(&window, &dock_cursor);
        }
    });

    // 2Hz monitor for resolution/DPI changes, Taskbar height updates, Z-order keep-alive,
    // and true D3D/Borderless Fullscreen detection
    let app_env = app.clone();
    let dock_env = Arc::clone(&dock);
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(500));
        let mut last_sent: Option<DockMetrics> = None;

        loop {
            ticker.tick().await;
            let Some(window) = app_env.get_webview_window("main") else {
                continue;
            };

            let fs_now = imp::is_fullscreen_active(&window);
            let fs_prev = dock_env
                .fullscreen_hidden
                .swap(fs_now, Ordering::Relaxed);
            if fs_now != fs_prev {
                let effective_visible = dock_env.is_effectively_visible();
                imp::set_window_visible(&window, effective_visible);
                if !effective_visible {
                    set_ignore_cursor(&window, &dock_env, true, true);
                }
                let _ = app_env.emit(
                    "overlay-visibility-changed",
                    VisibilityPayload {
                        visible: effective_visible,
                        reason: if fs_now {
                            "fullscreen".to_string()
                        } else {
                            "restored".to_string()
                        },
                    },
                );
            }

            if dock_env.is_effectively_visible() {
                if let Some(metrics) = imp::sync_dock_geometry(&window, &dock_env, false) {
                    let changed = match &last_sent {
                        None => true,
                        Some(prev) => {
                            (prev.width - metrics.width).abs() > 0.5
                                || (prev.height - metrics.height).abs() > 0.5
                                || (prev.taskbar_height - metrics.taskbar_height).abs() > 0.5
                                || (prev.dpi_scale - metrics.dpi_scale).abs() > 0.01
                                || prev.popup_open != metrics.popup_open
                        }
                    };
                    if changed {
                        last_sent = Some(metrics.clone());
                        let _ = app_env.emit("dock-metrics-changed", &metrics);
                    }
                }
            }
        }
    });
}

/// Toggle "View-Only Mode (100% Locked Click-Through)" from System Tray.
pub fn set_view_only_mode(app: &AppHandle, dock: &DockState, enabled: bool) -> bool {
    dock.view_only_mode.store(enabled, Ordering::Relaxed);
    if enabled {
        if let Some(window) = app.get_webview_window("main") {
            set_ignore_cursor(&window, dock, true, true);
        }
    }
    enabled
}

/// Toggle Popup RPG mode: dynamically expands window to `310px` when open and immediately
/// shrinks back to compact `110px` when closed to keep WebView2 RAM/GPU usage minimal.
pub fn set_popup_mode(
    app: &AppHandle,
    dock: &DockState,
    open: bool,
    _extra_height: f64,
    popup_rect: Option<HitRect>,
) -> Option<DockMetrics> {
    dock.popup_open.store(open, Ordering::Relaxed);
    dock.set_popup_rect(if open { popup_rect } else { None });
    dock.invalidate_cursor_cache();
    let window = app.get_webview_window("main")?;
    if !open {
        // Immediately restore click-through when closing Popup
        set_ignore_cursor(&window, dock, true, true);
    }
    let metrics = imp::sync_dock_geometry(&window, dock, true)?;
    let _ = app.emit("dock-metrics-changed", &metrics);
    Some(metrics)
}

pub fn ensure_user_visible(app: &AppHandle, dock: &DockState) {
    if dock.user_hidden.swap(false, Ordering::Relaxed) {
        let effective_visible = dock.is_effectively_visible();
        if let Some(window) = app.get_webview_window("main") {
            imp::set_window_visible(&window, effective_visible);
        }
        let _ = app.emit(
            "overlay-visibility-changed",
            VisibilityPayload {
                visible: effective_visible,
                reason: "tray_open_popup".to_string(),
            },
        );
    }
}

pub fn toggle_user_visibility(app: &AppHandle, dock: &DockState) -> bool {
    let was_hidden = dock.user_hidden.load(Ordering::Relaxed);
    let now_hidden = !was_hidden;
    dock.user_hidden.store(now_hidden, Ordering::Relaxed);

    let effective_visible = dock.is_effectively_visible();
    if let Some(window) = app.get_webview_window("main") {
        imp::set_window_visible(&window, effective_visible);
        if !effective_visible {
            set_ignore_cursor(&window, dock, true, true);
        }
    }
    let _ = app.emit(
        "overlay-visibility-changed",
        VisibilityPayload {
            visible: effective_visible,
            reason: if now_hidden {
                "tray_hide".to_string()
            } else {
                "tray_show".to_string()
            },
        },
    );
    effective_visible
}
