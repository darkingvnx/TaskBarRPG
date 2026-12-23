use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::models::{DockMetrics, HitRect, VisibilityPayload};

/// Shared Full-Screen Transparent Overlay, dynamic click-through, and visibility controller.
pub struct DockState {
    pub user_hidden: AtomicBool,
    pub fullscreen_hidden: AtomicBool,
    pub click_through_enabled: AtomicBool,
    pub manual_interactive_lock: AtomicBool,
    pub popup_open: AtomicBool,
    pub popup_rect: Mutex<Option<HitRect>>,
    pub entity_hitboxes: Mutex<Vec<HitRect>>,
    pub last_metrics: Mutex<DockMetrics>,
    pub last_phys_size: Mutex<(i32, i32)>,
}

impl Default for DockState {
    fn default() -> Self {
        Self {
            user_hidden: AtomicBool::new(false),
            fullscreen_hidden: AtomicBool::new(false),
            click_through_enabled: AtomicBool::new(true),
            manual_interactive_lock: AtomicBool::new(false),
            popup_open: AtomicBool::new(false),
            popup_rect: Mutex::new(None),
            entity_hitboxes: Mutex::new(Vec::new()),
            last_metrics: Mutex::new(DockMetrics {
                width: 1920.0,
                height: 1079.0,
                taskbar_height: 40.0,
                dpi_scale: 1.0,
                popup_open: false,
            }),
            last_phys_size: Mutex::new((0, 0)),
        }
    }
}

impl DockState {
    pub fn is_effectively_visible(&self) -> bool {
        !self.user_hidden.load(Ordering::Relaxed) && !self.fullscreen_hidden.load(Ordering::Relaxed)
    }

    pub fn update_entity_hitboxes(&self, rects: Vec<HitRect>) {
        if let Ok(mut guard) = self.entity_hitboxes.lock() {
            *guard = rects;
        }
    }

    pub fn set_popup_rect(&self, rect: Option<HitRect>) {
        if let Ok(mut guard) = self.popup_rect.lock() {
            *guard = rect;
        }
    }
}

// ============================================================================
// Windows Win32 Full-Screen Transparent Overlay Implementation
// ============================================================================
#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetCursorPos, GetForegroundWindow, GetSystemMetrics, GetWindowLongPtrW,
        GetWindowRect, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE, HWND_TOPMOST,
        SM_CXSCREEN, SM_CYSCREEN, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNOACTIVATE, WS_EX_LAYERED, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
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

    /// Apply borderless layered toolwindow + topmost + no-activate + full click-through styles.
    pub fn configure_window_styles(window: &WebviewWindow, click_through: bool) {
        let Some(hwnd) = get_hwnd(window) else {
            return;
        };
        unsafe {
            let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let mut ex = current
                | (WS_EX_LAYERED.0 as isize)
                | (WS_EX_TOOLWINDOW.0 as isize)
                | (WS_EX_NOACTIVATE.0 as isize)
                | (WS_EX_TOPMOST.0 as isize);
            if click_through {
                ex |= WS_EX_TRANSPARENT.0 as isize;
            } else {
                ex &= !(WS_EX_TRANSPARENT.0 as isize);
            }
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

    pub fn apply_click_through(window: &WebviewWindow, dock: &DockState, enabled: bool) {
        let prev = dock.click_through_enabled.swap(enabled, Ordering::Relaxed);
        if prev == enabled {
            return;
        }
        let Some(hwnd) = get_hwnd(window) else {
            return;
        };
        unsafe {
            let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let updated = if enabled {
                current | (WS_EX_TRANSPARENT.0 as isize)
            } else {
                current & !(WS_EX_TRANSPARENT.0 as isize)
            };
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, updated);
        }
    }

    /// Lightweight Z-order keep-alive: keeps overlay above Taskbar without moving, resizing,
    /// calling ShowWindow, or triggering Shell fullscreen transitions.
    pub fn keep_topmost(window: &WebviewWindow) {
        let Some(hwnd) = get_hwnd(window) else {
            return;
        };
        unsafe {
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

    /// Size the transparent overlay to `(x = 0, y = 1, width = SM_CXSCREEN, height = SM_CYSCREEN - 1)`.
    /// Leaving a 1px inset at the top edge prevents Windows Shell from ever misclassifying
    /// this overlay as a Fullscreen application while keeping its bottom edge flush with the Taskbar.
    pub fn sync_fullscreen_geometry(
        window: &WebviewWindow,
        dock: &DockState,
        force_apply: bool,
    ) -> Option<DockMetrics> {
        let hwnd = get_hwnd(window)?;
        let dpi_scale = get_dpi_scale(hwnd);

        let (screen_w, screen_h) = unsafe {
            let cx = GetSystemMetrics(SM_CXSCREEN).max(640);
            let cy = GetSystemMetrics(SM_CYSCREEN).max(480);
            (cx, cy)
        };
        let win_y = 1;
        let win_h = (screen_h - 1).max(400);

        let tray_h_phys = query_taskbar_rect()
            .map(|r| (r.bottom - r.top).clamp(32, 140))
            .unwrap_or_else(|| (40.0 * dpi_scale).round() as i32);

        let popup_open = dock.popup_open.load(Ordering::Relaxed);

        let metrics = DockMetrics {
            width: screen_w as f64 / dpi_scale,
            height: win_h as f64 / dpi_scale,
            taskbar_height: (tray_h_phys as f64 / dpi_scale).clamp(36.0, 96.0),
            dpi_scale,
            popup_open,
        };

        let geom_changed = if let Ok(mut phys) = dock.last_phys_size.lock() {
            let changed = *phys != (screen_w, win_h);
            if changed {
                *phys = (screen_w, win_h);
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
                // Only refresh topmost Z-order gently without resizing or flickering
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

    /// Strict true-fullscreen detector:
    /// Only hides overlay when Windows reports `QUNS_RUNNING_D3D_FULL_SCREEN` AND
    /// the foreground window is neither this overlay nor the Windows Taskbar (`Shell_TrayWnd`).
    /// Never hides on `QUNS_BUSY` or when the user clicks the Taskbar.
    pub fn is_fullscreen_active(window: &WebviewWindow) -> bool {
        unsafe {
            let Ok(state) = SHQueryUserNotificationState() else {
                return false;
            };
            if state != QUNS_RUNNING_D3D_FULL_SCREEN {
                return false;
            }

            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return false;
            }
            if get_hwnd(window) == Some(fg) {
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
            true
        }
    }

    /// Strict Full-Screen Dynamic Click-Through Hit-Tester (30Hz):
    /// Entire desktop above the Taskbar ALWAYS remains `WS_EX_TRANSPARENT`.
    /// Only disables click-through when cursor enters an RPG entity hitbox or the open Popup UI.
    pub fn poll_cursor_hit_test(window: &WebviewWindow, dock: &DockState) {
        if !dock.is_effectively_visible() {
            return;
        }
        if dock.manual_interactive_lock.load(Ordering::Relaxed) {
            apply_click_through(window, dock, false);
            return;
        }

        let Some(hwnd) = get_hwnd(window) else {
            return;
        };

        let mut pt = POINT::default();
        let mut win_rect = RECT::default();
        unsafe {
            if GetCursorPos(&mut pt).is_err() || GetWindowRect(hwnd, &mut win_rect).is_err() {
                return;
            }
        }

        if pt.x < win_rect.left
            || pt.x > win_rect.right
            || pt.y < win_rect.top
            || pt.y > win_rect.bottom
        {
            apply_click_through(window, dock, true);
            return;
        }

        let dpi_scale = get_dpi_scale(hwnd);
        let local_x = (pt.x - win_rect.left) as f64 / dpi_scale;
        let local_y = (pt.y - win_rect.top) as f64 / dpi_scale;

        let mut hit = false;

        // 1. Open Popup UI bounds (only when open)
        if dock.popup_open.load(Ordering::Relaxed) {
            if let Ok(guard) = dock.popup_rect.lock() {
                if let Some(rect) = *guard {
                    if rect.contains(local_x, local_y) {
                        hit = true;
                    }
                }
            }
        }

        // 2. RPG Entities (Hero, Monsters, Dropped Loots) along bottom Taskbar strip
        if !hit {
            if let Ok(rects) = dock.entity_hitboxes.lock() {
                for rect in rects.iter() {
                    if rect.contains(local_x, local_y) {
                        hit = true;
                        break;
                    }
                }
            }
        }

        apply_click_through(window, dock, !hit);
    }
}

// ============================================================================
// Non-Windows Fallback Stubs
// ============================================================================
#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;

    pub fn configure_window_styles(_window: &WebviewWindow, _click_through: bool) {}

    pub fn apply_click_through(window: &WebviewWindow, dock: &DockState, enabled: bool) {
        dock.click_through_enabled.store(enabled, Ordering::Relaxed);
        let _ = window.set_ignore_cursor_events(enabled);
    }

    pub fn keep_topmost(_window: &WebviewWindow) {}

    pub fn sync_fullscreen_geometry(
        _window: &WebviewWindow,
        dock: &DockState,
        _force_apply: bool,
    ) -> Option<DockMetrics> {
        let popup_open = dock.popup_open.load(Ordering::Relaxed);
        let metrics = DockMetrics {
            width: 1920.0,
            height: 1079.0,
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

    pub fn poll_cursor_hit_test(_window: &WebviewWindow, _dock: &DockState) {}
}

// ============================================================================
// Public Cross-Platform API
// ============================================================================

pub fn init_docking(app: &AppHandle, dock: Arc<DockState>) {
    if let Some(window) = app.get_webview_window("main") {
        imp::configure_window_styles(&window, true);
        if let Some(metrics) = imp::sync_fullscreen_geometry(&window, &dock, true) {
            let _ = app.emit("dock-metrics-changed", &metrics);
        }
    }

    // 30Hz dynamic click-through cursor monitor
    let app_cursor = app.clone();
    let dock_cursor = Arc::clone(&dock);
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(33));
        loop {
            ticker.tick().await;
            if let Some(window) = app_cursor.get_webview_window("main") {
                imp::poll_cursor_hit_test(&window, &dock_cursor);
            }
        }
    });

    // 2Hz monitor for resolution/DPI changes, Taskbar height updates, Z-order keep-alive,
    // and true D3D Fullscreen detection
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
                if let Some(metrics) = imp::sync_fullscreen_geometry(&window, &dock_env, false) {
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

pub fn set_click_through(window: &WebviewWindow, dock: &DockState, enabled: bool) {
    dock.manual_interactive_lock
        .store(!enabled, Ordering::Relaxed);
    imp::apply_click_through(window, dock, enabled);
}

/// Toggle Popup RPG hit-test region without resizing or flickering the overlay.
pub fn set_popup_mode(
    app: &AppHandle,
    dock: &DockState,
    open: bool,
    _extra_height: f64,
    popup_rect: Option<HitRect>,
) -> Option<DockMetrics> {
    dock.popup_open.store(open, Ordering::Relaxed);
    dock.set_popup_rect(if open { popup_rect } else { None });
    if !open {
        dock.manual_interactive_lock.store(false, Ordering::Relaxed);
    }

    let window = app.get_webview_window("main")?;
    imp::keep_topmost(&window);
    let metrics = dock.last_metrics.lock().ok().map(|mut m| {
        m.popup_open = open;
        m.clone()
    })?;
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
