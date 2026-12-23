#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod game_engine;
mod models;
mod win32_dock;

use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{
    menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, State,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use game_engine::GameEngine;
use models::{DockMetrics, EquipSlot, GameCatalog, GameSnapshot, HitRect};
use win32_dock::DockState;

struct AppState {
    engine: Arc<Mutex<GameEngine>>,
    dock: Arc<DockState>,
}

// ============================================================================
// Tauri Commands
// ============================================================================

#[tauri::command]
fn get_game_data(state: State<'_, AppState>) -> Result<GameCatalog, String> {
    let guard = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    Ok(guard.catalog.clone())
}

#[tauri::command]
fn get_game_state(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    let guard = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    Ok(guard.peek_snapshot())
}

#[tauri::command]
fn set_click_through(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        win32_dock::set_click_through(&window, &state.dock, enabled);
    }
    Ok(())
}

#[tauri::command]
fn set_popup_state(
    app: AppHandle,
    state: State<'_, AppState>,
    open: bool,
    extra_height: f64,
    popup_rect: Option<HitRect>,
) -> Result<Option<DockMetrics>, String> {
    let metrics = win32_dock::set_popup_mode(&app, &state.dock, open, extra_height, popup_rect);
    if let Some(ref m) = metrics {
        if let Ok(mut engine) = state.engine.lock() {
            engine.set_playfield_width(m.width as f32);
            let hitboxes = engine.compute_entity_hitboxes(m.height, m.taskbar_height);
            state.dock.update_entity_hitboxes(hitboxes);
        }
    }
    Ok(metrics)
}

#[tauri::command]
fn update_popup_rect(state: State<'_, AppState>, popup_rect: Option<HitRect>) -> Result<(), String> {
    state.dock.set_popup_rect(popup_rect);
    Ok(())
}

#[tauri::command]
fn click_monster(state: State<'_, AppState>, monster_uid: u64) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.click_monster(monster_uid);
    Ok(engine.take_snapshot())
}

#[tauri::command]
fn pickup_loot(state: State<'_, AppState>, loot_uid: u64) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.pickup_loot(loot_uid);
    Ok(engine.take_snapshot())
}

#[tauri::command]
fn equip_item(state: State<'_, AppState>, instance_id: String) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.equip_item(&instance_id)?;
    let _ = engine.save_to_disk();
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn unequip_slot(state: State<'_, AppState>, slot: EquipSlot) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.unequip_slot(slot)?;
    let _ = engine.save_to_disk();
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn sell_item(state: State<'_, AppState>, instance_id: String) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.sell_item(&instance_id)?;
    let _ = engine.save_to_disk();
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn sell_common_items(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.sell_common_items();
    let _ = engine.save_to_disk();
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn buy_item(state: State<'_, AppState>, item_id: String) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.buy_item(&item_id)?;
    let _ = engine.save_to_disk();
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn select_zone(state: State<'_, AppState>, zone_id: String) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.select_zone(&zone_id)?;
    let _ = engine.save_to_disk();
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn set_paused(state: State<'_, AppState>, paused: bool) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.paused = paused;
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn save_now(state: State<'_, AppState>) -> Result<String, String> {
    let engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    let path = engine.save_to_disk()?;
    Ok(path.to_string_lossy().to_string())
}

// ============================================================================
// System Tray & Background Loops
// ============================================================================

fn setup_system_tray(
    app: &AppHandle,
    engine: Arc<Mutex<GameEngine>>,
    dock: Arc<DockState>,
) -> tauri::Result<()> {
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);

    let toggle_vis = MenuItemBuilder::with_id("toggle_visibility", "Hiện / Ẩn game").build(app)?;
    let toggle_pause = MenuItemBuilder::with_id("toggle_pause", "Tạm dừng / Tiếp tục").build(app)?;
    let toggle_autostart = CheckMenuItemBuilder::with_id("toggle_autostart", "Khởi động cùng Windows")
        .checked(autostart_enabled)
        .build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "Thoát Taskbar RPG").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&toggle_vis)
        .item(&toggle_pause)
        .item(&toggle_autostart)
        .separator()
        .item(&quit_item)
        .build()?;

    let mut builder = TrayIconBuilder::with_id("taskbar-rpg-tray")
        .tooltip("Taskbar RPG — Idle Pixel Adventure")
        .menu(&menu)
        .show_menu_on_left_click(false);

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let engine_menu = Arc::clone(&engine);
    let dock_menu = Arc::clone(&dock);
    let autostart_item_clone = toggle_autostart.clone();

    builder
        .on_menu_event(move |app_handle, event| match event.id().as_ref() {
            "toggle_visibility" => {
                win32_dock::toggle_user_visibility(app_handle, &dock_menu);
            }
            "toggle_pause" => {
                if let Ok(mut guard) = engine_menu.lock() {
                    guard.paused = !guard.paused;
                    let snap = guard.peek_snapshot();
                    let _ = app_handle.emit("game-tick", &snap);
                }
            }
            "toggle_autostart" => {
                let manager = app_handle.autolaunch();
                let currently = manager.is_enabled().unwrap_or(false);
                let result = if currently {
                    manager.disable()
                } else {
                    manager.enable()
                };
                if result.is_ok() {
                    let _ = autostart_item_clone.set_checked(!currently);
                }
            }
            "quit" => {
                if let Ok(guard) = engine_menu.lock() {
                    let _ = guard.save_to_disk();
                }
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                win32_dock::toggle_user_visibility(tray.app_handle(), &dock);
            }
        })
        .build(app)?;

    Ok(())
}

fn spawn_game_loops(app: &AppHandle, engine: Arc<Mutex<GameEngine>>, dock: Arc<DockState>) {
    // 1. 30Hz Simulation & Snapshot Broadcast Loop
    let app_tick = app.clone();
    let engine_tick = Arc::clone(&engine);
    let dock_tick = Arc::clone(&dock);
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(33));
        loop {
            interval.tick().await;
            if !dock_tick.is_effectively_visible() {
                continue;
            }

            let metrics = dock_tick
                .last_metrics
                .lock()
                .map(|g| g.clone())
                .unwrap_or(DockMetrics {
                    width: 1280.0,
                    height: 48.0,
                    taskbar_height: 48.0,
                    dpi_scale: 1.0,
                    popup_open: false,
                });

            let snapshot_opt = if let Ok(mut guard) = engine_tick.lock() {
                if (guard.playfield_width - metrics.width as f32).abs() > 1.0 {
                    guard.set_playfield_width(metrics.width as f32);
                }
                guard.tick(33);
                let hitboxes = guard.compute_entity_hitboxes(metrics.height, metrics.taskbar_height);
                dock_tick.update_entity_hitboxes(hitboxes);
                Some(guard.take_snapshot())
            } else {
                None
            };

            if let Some(snap) = snapshot_opt {
                let _ = app_tick.emit("game-tick", &snap);
            }
        }
    });

    // 2. Auto-Save every 30 seconds
    let engine_save = Arc::clone(&engine);
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        // Skip immediate first tick at t=0
        interval.tick().await;
        loop {
            interval.tick().await;
            if let Ok(guard) = engine_save.lock() {
                let _ = guard.save_to_disk();
            }
        }
    });
}

fn main() {
    let engine = Arc::new(Mutex::new(GameEngine::new()));
    let dock = Arc::new(DockState::default());

    let engine_setup = Arc::clone(&engine);
    let dock_setup = Arc::clone(&dock);
    let engine_exit = Arc::clone(&engine);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .manage(AppState {
            engine: Arc::clone(&engine),
            dock: Arc::clone(&dock),
        })
        .setup(move |app| {
            let handle = app.handle();
            win32_dock::init_docking(handle, Arc::clone(&dock_setup));
            setup_system_tray(handle, Arc::clone(&engine_setup), Arc::clone(&dock_setup))?;
            spawn_game_loops(handle, Arc::clone(&engine_setup), Arc::clone(&dock_setup));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_game_data,
            get_game_state,
            set_click_through,
            set_popup_state,
            update_popup_rect,
            click_monster,
            pickup_loot,
            equip_item,
            unequip_slot,
            sell_item,
            sell_common_items,
            buy_item,
            select_zone,
            set_paused,
            save_now
        ])
        .build(tauri::generate_context!())
        .expect("error while building Taskbar RPG application");

    app.run(move |_app_handle, event| {
        if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
            if let Ok(guard) = engine_exit.lock() {
                let _ = guard.save_to_disk();
            }
        }
    });
}
