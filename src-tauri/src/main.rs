#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod game_engine;
mod lan_pvp;
mod models;
mod win32_dock;

use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{
    image::Image,
    menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, State,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use game_engine::GameEngine;
use lan_pvp::LanPvpManager;
use models::{
    DockMetrics, DungeonKind, EquipSlot, GameCatalog, GameSnapshot, GemKind, HitRect, ItemRarity,
    LanPvpState, TalentBranch, WeaponType,
};
use serde::Serialize;
use win32_dock::DockState;

const TRAY_ICON_PNG: &[u8] = include_bytes!("../icons/32x32.png");

#[derive(Serialize)]
struct ActionOutcome {
    snapshot: GameSnapshot,
    message: String,
    success: bool,
}

struct AppState {
    engine: Arc<Mutex<GameEngine>>,
    dock: Arc<DockState>,
    lan_pvp: Arc<LanPvpManager>,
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
fn exit_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let _ = save_engine_nonblocking(&state.engine);
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn update_hitboxes(state: State<'_, AppState>, hitboxes: Vec<HitRect>) -> Result<(), String> {
    state.dock.update_frontend_hitboxes(hitboxes);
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
fn set_panel_toggle_hotkey(state: State<'_, AppState>, hotkey: String) -> Result<(), String> {
    state.dock.set_panel_toggle_hotkey(&hotkey);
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
fn select_class(state: State<'_, AppState>, class_id: String) -> Result<GameSnapshot, String> {
    let snap = {
        let mut engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.select_class(&class_id)?;
        engine.peek_snapshot()
    };
    let _ = save_engine_nonblocking(&state.engine);
    Ok(snap)
}

#[tauri::command]
fn set_skill_loadout(
    state: State<'_, AppState>,
    class_id: String,
    active_skills: Vec<String>,
    ultimate_skill: String,
) -> Result<GameSnapshot, String> {
    let snap = {
        let mut engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.set_skill_loadout(&class_id, active_skills, ultimate_skill)?;
        engine.peek_snapshot()
    };
    let _ = save_engine_nonblocking(&state.engine);
    Ok(snap)
}

#[tauri::command]
fn cast_ultimate(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.cast_ultimate()?;
    Ok(engine.take_snapshot())
}

#[tauri::command]
fn set_auto_ultimate(state: State<'_, AppState>, enabled: bool) -> Result<GameSnapshot, String> {
    let snap = {
        let mut engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.player.auto_ultimate = enabled;
        engine.bump_revision();
        engine.peek_snapshot()
    };
    let _ = save_engine_nonblocking(&state.engine);
    Ok(snap)
}

fn mutate_and_save<T, F>(engine: &Arc<Mutex<GameEngine>>, f: F) -> Result<T, String>
where
    F: FnOnce(&mut GameEngine) -> Result<T, String>,
{
    let (result, save_data) = {
        let mut guard = engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        let res = f(&mut guard)?;
        let data = guard.build_save_data();
        (res, data)
    };
    let _ = GameEngine::write_save_data_to_disk(&save_data);
    Ok(result)
}

#[tauri::command]
fn set_environment_settings(
    state: State<'_, AppState>,
    visible: bool,
    opacity: f32,
    brightness: f32,
) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.set_environment_settings(visible, opacity, brightness);
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn set_vfx_settings(
    state: State<'_, AppState>,
    fullscreen_enabled: bool,
    vfx_opacity: f32,
    focus_mode: Option<bool>,
    show_wings_aura: Option<bool>,
    boss_key_hotkey: Option<String>,
) -> Result<GameSnapshot, String> {
    if let Some(ref hk) = boss_key_hotkey {
        state.dock.set_boss_key_hotkey(hk);
    }
    mutate_and_save(&state.engine, |engine| {
        engine.set_vfx_settings(
            fullscreen_enabled,
            vfx_opacity,
            focus_mode.unwrap_or(false),
            show_wings_aura,
            boss_key_hotkey,
        );
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn equip_item(state: State<'_, AppState>, instance_id: String) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.equip_item(&instance_id)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn unequip_slot(state: State<'_, AppState>, slot: EquipSlot) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.unequip_slot(slot)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn enhance_item(state: State<'_, AppState>, instance_id: String) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let (lv, ok) = engine.enhance_item(&instance_id)?;
        let msg = if ok {
            format!("Cường hóa thành công lên +{lv}!")
        } else {
            format!("Cường hóa thất bại! Giữ nguyên +{lv} (+12% Pity lần sau).")
        };
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: ok,
        })
    })
}

#[tauri::command]
fn enhance_equipped(state: State<'_, AppState>, slot: EquipSlot) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let (lv, ok) = engine.enhance_equipped(slot)?;
        let msg = if ok {
            format!("Cường hóa thành công lên +{lv}!")
        } else {
            format!("Cường hóa thất bại! Giữ nguyên +{lv} (+12% Pity lần sau).")
        };
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: ok,
        })
    })
}

#[tauri::command]
fn reforge_item(state: State<'_, AppState>, instance_id: String) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.reforge_item(&instance_id)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn reforge_equipped(state: State<'_, AppState>, slot: EquipSlot) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.reforge_equipped(slot)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn upgrade_skill(
    state: State<'_, AppState>,
    skill_id: String,
    use_gold: bool,
) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.upgrade_skill(&skill_id, use_gold)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn upgrade_talent(
    state: State<'_, AppState>,
    branch: TalentBranch,
    use_gold: bool,
) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.upgrade_talent(branch, use_gold)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn toggle_lock_item(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.toggle_lock_item(&instance_id)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn sell_item(state: State<'_, AppState>, instance_id: String) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.sell_item(&instance_id)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn sell_by_rarity(state: State<'_, AppState>, rarity: ItemRarity) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.sell_by_rarity(rarity);
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn sell_selected_items(
    state: State<'_, AppState>,
    instance_ids: Vec<String>,
) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.sell_selected_items(&instance_ids);
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn expand_inventory(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.expand_inventory()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_shop_offer(state: State<'_, AppState>, offer_id: String) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.buy_shop_offer(&offer_id)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn refresh_shop(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.refresh_shop()?;
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn upgrade_shop(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.upgrade_shop()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_potion(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.buy_potion()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_small_potion(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.buy_small_potion()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_large_potion(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.buy_large_potion()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_buff(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.buy_buff()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_luck_buff(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.buy_luck_buff()?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_mystery_box(
    state: State<'_, AppState>,
    class_focused: bool,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let label = engine.buy_mystery_box(class_focused)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: format!("🎁 Mở Rương Bí Ẩn nhận: {label}!"),
            success: true,
        })
    })
}

#[tauri::command]
fn claim_bounty(state: State<'_, AppState>, bounty_id: String) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.claim_bounty(&bounty_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn summon_world_boss(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    engine.summon_world_boss()?;
    Ok(engine.take_snapshot())
}

#[tauri::command]
fn select_zone(state: State<'_, AppState>, zone_id: String) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.select_zone(&zone_id)?;
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn enter_portal(state: State<'_, AppState>) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.enter_portal()?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn rebirth(
    state: State<'_, AppState>,
    next_base_class: Option<String>,
    next_advanced_class: Option<String>,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.rebirth(next_base_class, next_advanced_class)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn craft_relic(state: State<'_, AppState>, item_id: String) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.craft_relic(&item_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn enter_dungeon(
    state: State<'_, AppState>,
    kind: DungeonKind,
    tier: Option<u8>,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.enter_dungeon(kind, tier.unwrap_or(1))?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn exit_dungeon(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.exit_dungeon(None);
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn buy_dungeon_key(state: State<'_, AppState>) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.buy_dungeon_key()?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
async fn lan_host_room(
    state: State<'_, AppState>,
    port: Option<u16>,
) -> Result<LanPvpState, String> {
    let profile = {
        let engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.build_pvp_profile()
    };
    let lan_state = state
        .lan_pvp
        .host_room(profile, port.unwrap_or(lan_pvp::DEFAULT_LAN_TCP_PORT))
        .await?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
async fn lan_join_room(state: State<'_, AppState>, addr: String) -> Result<LanPvpState, String> {
    let profile = {
        let engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.build_pvp_profile()
    };
    let lan_state = state.lan_pvp.join_room(addr, profile).await?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_set_ready(state: State<'_, AppState>, ready: bool) -> Result<LanPvpState, String> {
    let width = state
        .engine
        .lock()
        .map(|g| g.playfield_width)
        .unwrap_or(1200.0);
    let lan_state = state.lan_pvp.set_ready(ready, width)?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_leave_room(state: State<'_, AppState>) -> Result<LanPvpState, String> {
    let lan_state = state.lan_pvp.leave_room();
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_get_state(state: State<'_, AppState>) -> Result<LanPvpState, String> {
    let lan_state = state.lan_pvp.snapshot_state();
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
    }
    Ok(lan_state)
}

// ============================================================================
// V7.0 Commands: Salvage, Target Craft, Gems, Pets, Titles, Offline, Pomodoro,
// Ghost PvP, LAN Co-op Dungeons & LAN Trade
// ============================================================================

#[tauri::command]
fn salvage_item(state: State<'_, AppState>, instance_id: String) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.salvage_item(&instance_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn salvage_by_rarity(state: State<'_, AppState>, rarity: ItemRarity) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.salvage_by_rarity(rarity);
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn craft_target_weapon(
    state: State<'_, AppState>,
    weapon_type: WeaponType,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.craft_target_weapon(weapon_type)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn socket_gem(
    state: State<'_, AppState>,
    instance_id: Option<String>,
    slot: Option<EquipSlot>,
    kind: GemKind,
    grade: u8,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.socket_gem(instance_id.as_deref(), slot, kind, grade)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn unsocket_gem(
    state: State<'_, AppState>,
    instance_id: Option<String>,
    slot: Option<EquipSlot>,
    socket_idx: usize,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.unsocket_gem(instance_id.as_deref(), slot, socket_idx)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn fuse_gems(
    state: State<'_, AppState>,
    kind: GemKind,
    grade: u8,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.fuse_gems(kind, grade)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn unlock_pet(state: State<'_, AppState>, pet_id: String) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.unlock_pet(&pet_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn equip_pet(state: State<'_, AppState>, pet_id: Option<String>) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.equip_pet(pet_id.as_deref())?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn feed_pet(
    state: State<'_, AppState>,
    pet_id: String,
    instance_id: String,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.feed_pet(&pet_id, &instance_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn feed_pet_surplus(state: State<'_, AppState>, pet_id: String) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.feed_pet_surplus(&pet_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn feed_pet_essence(
    state: State<'_, AppState>,
    pet_id: String,
    essence_amount: u64,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.feed_pet_essence(&pet_id, essence_amount)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn equip_wing(state: State<'_, AppState>, wing_id: Option<u8>) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.equip_wing(wing_id)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn equip_title(
    state: State<'_, AppState>,
    title_id: Option<String>,
) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.equip_title(title_id.as_deref())?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn claim_offline_reward(state: State<'_, AppState>) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.claim_offline_reward()?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn start_pomodoro(state: State<'_, AppState>, minutes: u32) -> Result<ActionOutcome, String> {
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.start_pomodoro(minutes)?;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn stop_pomodoro(state: State<'_, AppState>) -> Result<GameSnapshot, String> {
    mutate_and_save(&state.engine, |engine| {
        engine.stop_pomodoro();
        Ok(engine.peek_snapshot())
    })
}

#[tauri::command]
fn export_ghost_code(state: State<'_, AppState>) -> Result<String, String> {
    let profile = {
        let engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.build_pvp_profile()
    };
    lan_pvp::encode_ghost_code(&profile)
}

#[tauri::command]
fn import_ghost_duel(state: State<'_, AppState>, code: String) -> Result<LanPvpState, String> {
    let (profile, width) = {
        let engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        (engine.build_pvp_profile(), engine.playfield_width)
    };
    let lan_state = state.lan_pvp.start_ghost_duel(profile, &code, width)?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
async fn lan_host_coop(
    state: State<'_, AppState>,
    kind: DungeonKind,
    tier: u8,
    port: Option<u16>,
) -> Result<LanPvpState, String> {
    let profile = {
        let engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        engine.build_pvp_profile()
    };
    let lan_state = state
        .lan_pvp
        .host_coop_room(
            profile,
            kind,
            tier,
            port.unwrap_or(lan_pvp::DEFAULT_LAN_TCP_PORT),
        )
        .await?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_start_coop(state: State<'_, AppState>) -> Result<ActionOutcome, String> {
    let (lan_state, kind, tier, party_size) = state.lan_pvp.start_coop_dungeon()?;
    mutate_and_save(&state.engine, |engine| {
        let msg = engine.enter_coop_dungeon(kind, tier, party_size)?;
        engine.lan_pvp_cache = lan_state;
        Ok(ActionOutcome {
            snapshot: engine.peek_snapshot(),
            message: msg,
            success: true,
        })
    })
}

#[tauri::command]
fn lan_trade_open(state: State<'_, AppState>) -> Result<LanPvpState, String> {
    let lan_state = state.lan_pvp.trade_open()?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_trade_set_offer(
    state: State<'_, AppState>,
    instance_ids: Vec<String>,
    gold: u64,
) -> Result<LanPvpState, String> {
    let items = {
        let engine = state
            .engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        if engine.player.gold < gold {
            return Err("Không đủ Vàng để đưa vào giao dịch!".to_string());
        }
        let mut out = Vec::with_capacity(instance_ids.len());
        for id in &instance_ids {
            out.push(engine.validate_trade_item(id)?);
        }
        out
    };
    let lan_state = state.lan_pvp.trade_set_offer(items, gold)?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_trade_lock(state: State<'_, AppState>, locked: bool) -> Result<LanPvpState, String> {
    let lan_state = state.lan_pvp.trade_set_lock(locked)?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_trade_confirm(state: State<'_, AppState>) -> Result<LanPvpState, String> {
    let lan_state = state.lan_pvp.trade_confirm()?;
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

#[tauri::command]
fn lan_trade_cancel(state: State<'_, AppState>) -> Result<LanPvpState, String> {
    let lan_state = state.lan_pvp.trade_cancel();
    if let Ok(mut engine) = state.engine.lock() {
        engine.lan_pvp_cache = lan_state.clone();
        engine.bump_revision();
    }
    Ok(lan_state)
}

fn save_engine_nonblocking(engine: &Arc<Mutex<GameEngine>>) -> Result<std::path::PathBuf, String> {
    let data = {
        let guard = engine
            .lock()
            .map_err(|_| "Engine lock poisoned".to_string())?;
        guard.build_save_data()
    };
    GameEngine::write_save_data_to_disk(&data)
}

#[tauri::command]
fn set_paused(state: State<'_, AppState>, paused: bool) -> Result<GameSnapshot, String> {
    let mut engine = state
        .engine
        .lock()
        .map_err(|_| "Engine lock poisoned".to_string())?;
    if engine.paused != paused {
        engine.paused = paused;
        engine.bump_revision();
    }
    Ok(engine.peek_snapshot())
}

#[tauri::command]
fn save_now(state: State<'_, AppState>) -> Result<String, String> {
    let path = save_engine_nonblocking(&state.engine)?;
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

    let open_popup_item = MenuItemBuilder::with_id("open_popup", "Mở Bảng Nhân Vật").build(app)?;
    let toggle_pause_item = CheckMenuItemBuilder::with_id("toggle_pause", "Tạm dừng game")
        .checked(false)
        .build(app)?;
    let toggle_view_only = CheckMenuItemBuilder::with_id(
        "toggle_view_only",
        "Chế độ chỉ xem (Khóa xuyên chuột 100%)",
    )
    .checked(false)
    .build(app)?;
    let toggle_env_item =
        MenuItemBuilder::with_id("toggle_environment", "Hiện/Ẩn Môi Trường").build(app)?;
    let toggle_vis_item =
        MenuItemBuilder::with_id("toggle_visibility", "Hiện/Ẩn Game").build(app)?;
    let toggle_autostart =
        CheckMenuItemBuilder::with_id("toggle_autostart", "Khởi động cùng Windows")
            .checked(autostart_enabled)
            .build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "Thoát Hoàn Toàn").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&open_popup_item)
        .item(&toggle_pause_item)
        .item(&toggle_view_only)
        .item(&toggle_env_item)
        .item(&toggle_vis_item)
        .item(&toggle_autostart)
        .separator()
        .item(&quit_item)
        .build()?;

    let tray_icon = Image::from_bytes(TRAY_ICON_PNG)
        .ok()
        .or_else(|| app.default_window_icon().cloned());

    let mut builder = TrayIconBuilder::with_id("taskbar-rpg-tray")
        .tooltip("Taskbar RPG v7.0 — Ctrl+Alt+H ẩn nhanh")
        .menu(&menu)
        .show_menu_on_left_click(false);

    if let Some(icon) = tray_icon {
        builder = builder.icon(icon);
    }

    let engine_menu = Arc::clone(&engine);
    let dock_menu = Arc::clone(&dock);
    let autostart_item_clone = toggle_autostart.clone();
    let view_only_item_clone = toggle_view_only.clone();
    let pause_item_clone = toggle_pause_item.clone();

    builder
        .on_menu_event(move |app_handle, event| match event.id().as_ref() {
            "open_popup" => {
                win32_dock::ensure_user_visible(app_handle, &dock_menu);
                let _ = app_handle.emit("tray-open-popup", ());
            }
            "toggle_pause" => {
                if let Ok(mut guard) = engine_menu.lock() {
                    guard.paused = !guard.paused;
                    guard.bump_revision();
                    let next = guard.paused;
                    let snap = guard.peek_snapshot();
                    drop(guard);
                    let _ = pause_item_clone.set_checked(next);
                    let _ = app_handle.emit("game-tick", &snap);
                }
            }
            "toggle_view_only" => {
                let next = !dock_menu
                    .view_only_mode
                    .load(std::sync::atomic::Ordering::Relaxed);
                win32_dock::set_view_only_mode(app_handle, &dock_menu, next);
                let _ = view_only_item_clone.set_checked(next);
            }
            "toggle_environment" => {
                let snap_and_save = if let Ok(mut guard) = engine_menu.lock() {
                    guard.toggle_environment();
                    Some((guard.peek_snapshot(), guard.build_save_data()))
                } else {
                    None
                };
                if let Some((snap, data)) = snap_and_save {
                    let _ = GameEngine::write_save_data_to_disk(&data);
                    let _ = app_handle.emit("game-tick", &snap);
                }
            }
            "toggle_visibility" => {
                win32_dock::toggle_user_visibility(app_handle, &dock_menu);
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
                let _ = save_engine_nonblocking(&engine_menu);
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
                win32_dock::ensure_user_visible(tray.app_handle(), &dock);
                let _ = tray.app_handle().emit("tray-open-popup", ());
            }
        })
        .build(app)?;

    Ok(())
}

fn spawn_game_loops(
    app: &AppHandle,
    engine: Arc<Mutex<GameEngine>>,
    dock: Arc<DockState>,
    lan_pvp: Arc<LanPvpManager>,
) {
    let app_tick = app.clone();
    let engine_tick = Arc::clone(&engine);
    let dock_tick = Arc::clone(&dock);
    let lan_tick = Arc::clone(&lan_pvp);
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(33));
        let mut last_emitted_rev: u64 = 0;
        let mut hidden_bg_accum_ms: u32 = 0;

        loop {
            interval.tick().await;
            if !dock_tick.is_effectively_visible() {
                // V7.0 Boss Key / Hidden Lightweight Headless Background Farming (4Hz, 0 WebView IPC)
                hidden_bg_accum_ms = hidden_bg_accum_ms.saturating_add(33);
                if hidden_bg_accum_ms >= 250 {
                    let step = hidden_bg_accum_ms;
                    hidden_bg_accum_ms = 0;
                    if let Ok(mut guard) = engine_tick.lock() {
                        if !guard.paused {
                            guard.tick(step);
                            guard.pending_events.clear();
                        }
                    }
                }
                continue;
            }
            hidden_bg_accum_ms = 0;

            let metrics = dock_tick
                .last_metrics
                .lock()
                .map(|g| g.clone())
                .unwrap_or(DockMetrics {
                    width: 1920.0,
                    height: win32_dock::DOCK_COMPACT_HEIGHT,
                    taskbar_height: 40.0,
                    dpi_scale: 1.0,
                    popup_open: false,
                });

            let in_pvp = lan_tick.is_in_match();
            if in_pvp {
                let (actives, ult) = if let Ok(guard) = engine_tick.lock() {
                    guard.active_skill_defs()
                } else {
                    (Vec::new(), None)
                };
                lan_tick.tick_duel(33, metrics.width as f32, &actives, ult.as_ref());
            }

            let lan_snapshot = lan_tick.snapshot_state();
            let lan_events = lan_tick.take_pending_events();
            let lan_reward = lan_tick.take_match_reward();
            let ghost_reward = lan_tick.take_ghost_reward();
            let coop_start = lan_tick.take_coop_start();
            let coop_damages = lan_tick.take_coop_damage();
            let trade_commit = lan_tick.take_trade_commit();
            let mut need_immediate_save = false;
            let mut coop_sync_out: Option<(String, f32, models::Facing, models::HeroAnimState, i32, i32, i32)> = None;

            let packet_opt = if let Ok(mut guard) = engine_tick.lock() {
                if (guard.playfield_width - metrics.width as f32).abs() > 1.0 {
                    guard.set_playfield_width(metrics.width as f32);
                }
                guard.lan_pvp_cache = lan_snapshot.clone();
                if let Some(won) = lan_reward {
                    guard.apply_pvp_match_result(won);
                    need_immediate_save = true;
                }
                if let Some(won) = ghost_reward {
                    guard.apply_ghost_match_result(won);
                    need_immediate_save = true;
                }
                if let Some((kind, tier, party_size)) = coop_start {
                    let _ = guard.enter_coop_dungeon(kind, tier, party_size);
                }
                for (dmg, ax) in coop_damages {
                    guard.apply_coop_external_damage(dmg, ax);
                }
                if let Some(tc) = trade_commit {
                    match guard.commit_lan_trade(
                        &tc.outgoing_ids,
                        tc.outgoing_gold,
                        tc.incoming_items,
                        tc.incoming_gold,
                    ) {
                        Ok(msg) => {
                            let px = guard.player.x;
                            guard.pending_events.push(models::CombatEvent::QuestBanner {
                                x: px,
                                label: msg,
                                color: "#34d399".to_string(),
                            });
                            need_immediate_save = true;
                        }
                        Err(err) => {
                            let px = guard.player.x;
                            guard.pending_events.push(models::CombatEvent::QuestBanner {
                                x: px,
                                label: format!("⚠ {err}"),
                                color: "#f43f5e".to_string(),
                            });
                        }
                    }
                }
                if !lan_events.is_empty() {
                    guard.pending_events.extend(lan_events);
                }
                if in_pvp {
                    // Mirror local PvP fighter position/animation onto hero visually while PvE pauses
                    if let Some(ref lf) = lan_snapshot.local_fighter {
                        guard.player.x = lf.x;
                        guard.player.facing = lf.facing;
                        guard.player.anim_state = lf.anim_state;
                    }
                } else {
                    let prev_events_len = guard.pending_events.len();
                    guard.tick(33);
                    if lan_tick.is_in_coop_active() {
                        let dealt_this_tick: i32 = guard.pending_events[prev_events_len..]
                            .iter()
                            .filter_map(|ev| match ev {
                                models::CombatEvent::Damage {
                                    amount,
                                    is_player_hit: false,
                                    ..
                                } => Some(*amount),
                                _ => None,
                            })
                            .sum();
                        let max_hp = guard.derived_stats().max_hp;
                        coop_sync_out = Some((
                            guard.player.name.clone(),
                            guard.player.x,
                            guard.player.facing,
                            guard.player.anim_state,
                            guard.player.current_hp,
                            max_hp,
                            dealt_this_tick,
                        ));
                    }
                }
                let hitboxes = guard.compute_entity_hitboxes(metrics.height, metrics.taskbar_height);
                dock_tick.update_entity_hitboxes(hitboxes);
                let pkt = guard.take_delta_packet(last_emitted_rev);
                last_emitted_rev = pkt.delta.state_revision;
                Some(pkt)
            } else {
                None
            };

            if let Some((name, x, facing, anim, hp, max_hp, dmg)) = coop_sync_out {
                lan_tick.tick_coop_sync(33, &name, x, facing, anim, hp, max_hp, dmg, None);
            }
            if need_immediate_save {
                let _ = save_engine_nonblocking(&engine_tick);
            }

            if let Some(pkt) = packet_opt {
                let _ = app_tick.emit("game-tick-delta", &pkt);
            }
        }
    });

    // Non-blocking 30s auto-save: snapshots SaveData under lock, writes to disk outside lock
    let engine_save = Arc::clone(&engine);
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        interval.tick().await;
        loop {
            interval.tick().await;
            let _ = save_engine_nonblocking(&engine_save);
        }
    });
}

fn main() {
    let engine = Arc::new(Mutex::new(GameEngine::new()));
    let dock = Arc::new(DockState::default());
    if let Ok(guard) = engine.lock() {
        dock.set_boss_key_hotkey(&guard.vfx_settings.boss_key_hotkey);
    }
    let lan_pvp = Arc::new(LanPvpManager::new());

    let engine_setup = Arc::clone(&engine);
    let dock_setup = Arc::clone(&dock);
    let lan_setup = Arc::clone(&lan_pvp);
    let engine_exit = Arc::clone(&engine);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .manage(AppState {
            engine: Arc::clone(&engine),
            dock: Arc::clone(&dock),
            lan_pvp: Arc::clone(&lan_pvp),
        })
        .setup(move |app| {
            let handle = app.handle();
            // Enforce 100% click-through immediately at window creation before any rendering
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.set_ignore_cursor_events(true);
            }
            win32_dock::init_docking(handle, Arc::clone(&dock_setup));
            setup_system_tray(handle, Arc::clone(&engine_setup), Arc::clone(&dock_setup))?;
            lan_setup.start_discovery_listener();
            spawn_game_loops(
                handle,
                Arc::clone(&engine_setup),
                Arc::clone(&dock_setup),
                Arc::clone(&lan_setup),
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_game_data,
            get_game_state,
            exit_app,
            update_hitboxes,
            set_popup_state,
            update_popup_rect,
            set_panel_toggle_hotkey,
            click_monster,
            pickup_loot,
            select_class,
            set_skill_loadout,
            cast_ultimate,
            set_auto_ultimate,
            set_environment_settings,
            set_vfx_settings,
            equip_item,
            unequip_slot,
            enhance_item,
            enhance_equipped,
            reforge_item,
            reforge_equipped,
            upgrade_skill,
            upgrade_talent,
            toggle_lock_item,
            sell_item,
            sell_by_rarity,
            sell_selected_items,
            expand_inventory,
            buy_shop_offer,
            refresh_shop,
            upgrade_shop,
            buy_potion,
            buy_small_potion,
            buy_large_potion,
            buy_buff,
            buy_luck_buff,
            buy_mystery_box,
            claim_bounty,
            summon_world_boss,
            select_zone,
            enter_portal,
            rebirth,
            craft_relic,
            enter_dungeon,
            exit_dungeon,
            buy_dungeon_key,
            lan_host_room,
            lan_join_room,
            lan_set_ready,
            lan_leave_room,
            lan_get_state,
            salvage_item,
            salvage_by_rarity,
            craft_target_weapon,
            socket_gem,
            unsocket_gem,
            fuse_gems,
            unlock_pet,
            equip_pet,
            feed_pet,
            feed_pet_surplus,
            feed_pet_essence,
            equip_wing,
            equip_title,
            claim_offline_reward,
            start_pomodoro,
            stop_pomodoro,
            export_ghost_code,
            import_ghost_duel,
            lan_host_coop,
            lan_start_coop,
            lan_trade_open,
            lan_trade_set_offer,
            lan_trade_lock,
            lan_trade_confirm,
            lan_trade_cancel,
            set_paused,
            save_now
        ])
        .build(tauri::generate_context!())
        .expect("error while building Taskbar RPG application");

    app.run(move |_app_handle, event| {
        if matches!(event, RunEvent::ExitRequested { .. } | RunEvent::Exit) {
            let _ = save_engine_nonblocking(&engine_exit);
        }
    });
}
