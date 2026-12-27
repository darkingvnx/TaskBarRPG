use super::*;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl GameEngine {
    pub fn save_file_path() -> PathBuf {
        #[cfg(target_os = "windows")]
        {
            if let Ok(appdata) = std::env::var("APPDATA") {
                return PathBuf::from(appdata).join("TaskbarRPG").join("save.json");
            }
        }
        if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
            return PathBuf::from(xdg).join("TaskbarRPG").join("save.json");
        }
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home)
                .join(".config")
                .join("TaskbarRPG")
                .join("save.json");
        }
        PathBuf::from("save.json")
    }

    pub fn backup_path_for(path: &Path) -> PathBuf {
        path.with_extension("bak.json")
    }

    /// Snapshots `SaveData` under lock so disk I/O can safely execute outside `Mutex<GameEngine>`.
    pub fn build_save_data(&self) -> SaveData {
        let now_ms = now_unix_ms();
        SaveData {
            version: SAVE_VERSION,
            active_zone_id: self.active_zone_id.clone(),
            player: self.player.clone(),
            next_item_seq: self.next_item_seq,
            next_bounty_seq: self.next_bounty_seq,
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
            shop_level: self.shop_level,
            last_saved_unix_ms: now_ms,
            last_active_timestamp: now_ms / 1000,
        }
    }

    /// Atomic save with automatic `save.bak.json` backup and Windows-safe commit fallback.
    pub fn write_save_data_to_path(data: &SaveData, path: &Path) -> Result<PathBuf, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed creating save dir: {e}"))?;
        }
        let json =
            serde_json::to_string_pretty(data).map_err(|e| format!("Serialize error: {e}"))?;

        let tmp_path = path.with_extension("json.tmp");
        fs::write(&tmp_path, &json).map_err(|e| format!("Write temp save error: {e}"))?;

        // Keep a rolling backup of the last known-good save before replacing it
        if path.exists() {
            let bak_path = Self::backup_path_for(path);
            let _ = fs::copy(path, &bak_path);
        }

        if let Err(rename_err) = fs::rename(&tmp_path, path) {
            // Windows Defender / OneDrive can briefly lock destination during rename;
            // fall back to direct copy + temp cleanup.
            fs::copy(&tmp_path, path)
                .map_err(|e| format!("Commit save error ({rename_err} / {e})"))?;
            let _ = fs::remove_file(&tmp_path);
        }
        Ok(path.to_path_buf())
    }

    pub fn write_save_data_to_disk(data: &SaveData) -> Result<PathBuf, String> {
        let path = Self::save_file_path();
        Self::write_save_data_to_path(data, &path)
    }

    pub fn load_from_disk(&mut self) -> bool {
        let path = Self::save_file_path();
        self.load_from_path(&path)
    }

    /// Loads `save.json`, automatically falling back to `save.bak.json` if primary is missing or corrupted.
    pub fn load_from_path(&mut self, path: &Path) -> bool {
        let parsed = fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str::<SaveData>(&raw).ok())
            .or_else(|| {
                let bak = Self::backup_path_for(path);
                fs::read_to_string(&bak)
                    .ok()
                    .and_then(|raw| serde_json::from_str::<SaveData>(&raw).ok())
            });

        let Some(save) = parsed else {
            return false;
        };

        if self.zones_map.contains_key(&save.active_zone_id) {
            self.active_zone_id = save.active_zone_id;
        }
        self.player = save.player;
        self.player.inventory_capacity = self
            .player
            .inventory_capacity
            .clamp(DEFAULT_INV_CAPACITY, MAX_INV_CAPACITY);
        self.next_item_seq = save.next_item_seq.max(1);
        self.next_bounty_seq = save.next_bounty_seq.max(1);
        self.environment = save.environment;
        self.environment.opacity = self.environment.opacity.clamp(0.0, 1.0);
        self.environment.brightness = self.environment.brightness.clamp(0.50, 1.50);
        self.vfx_settings = save.vfx_settings;
        self.vfx_settings.vfx_opacity = self.vfx_settings.vfx_opacity.clamp(0.10, 0.80);
        if self.vfx_settings.boss_key_hotkey.trim().is_empty() {
            self.vfx_settings.boss_key_hotkey = "Ctrl+Alt+H".to_string();
        }
        self.shop_level = save.shop_level.clamp(1, MAX_SHOP_LEVEL);

        // Migrate legacy buff_remaining_ms into consumables.atk_buff_remaining_ms
        if self.player.buff_remaining_ms > self.player.consumables.atk_buff_remaining_ms {
            self.player.consumables.atk_buff_remaining_ms = self.player.buff_remaining_ms;
        }
        // Grant retroactive SP for legacy saves that leveled up before v3.4
        let spent_skills: u32 = self
            .player
            .skill_levels
            .values()
            .map(|lv| lv.saturating_sub(1) as u32)
            .sum();
        let spent_talents: u32 = self.player.talents.might as u32
            + self.player.talents.vitality as u32
            + self.player.talents.fortune as u32
            + self.player.talents.agility as u32;
        if self.player.level > 1
            && self.player.skill_points == 0
            && spent_skills == 0
            && spent_talents == 0
        {
            self.player.skill_points = self.player.level.saturating_sub(1);
        }
        // Keep piecewise V4.0 EXP curve synchronized with current level
        self.player.exp_to_next = self.exp_curve_for(self.player.level);

        // V7.0: Backfill gem sockets on legacy Tier III+ / Legendary / Mythic gear
        let items_map_ref = &self.items_map;
        let backfill = |item: &mut InventoryItem| {
            if item.max_sockets == 0 {
                if let Some(def) = items_map_ref.get(&item.item_id) {
                    if def.tier >= 3
                        || matches!(def.rarity, ItemRarity::Legendary | ItemRarity::Mythic)
                    {
                        item.max_sockets = GameEngine::roll_sockets_for_item(def.tier, def.rarity);
                    }
                }
            }
        };
        for item in &mut self.player.inventory {
            backfill(item);
        }
        for slot in [
            EquipSlot::Weapon,
            EquipSlot::Armor,
            EquipSlot::Helmet,
            EquipSlot::Boots,
            EquipSlot::Ring,
            EquipSlot::Amulet,
            EquipSlot::Relic,
        ] {
            if let Some(ref mut eq) = self.player.equipment.get_mut(slot) {
                backfill(eq);
            }
        }

        self.ensure_all_class_loadouts();
        self.ensure_campaign_initialized();
        self.ensure_pets_initialized();
        self.check_and_unlock_titles();

        // V7.0 Offline Progress (10 min minimum, 12 hours cap)
        let saved_ms = if save.last_saved_unix_ms > 0 {
            save.last_saved_unix_ms
        } else {
            save.last_active_timestamp.saturating_mul(1000)
        };
        let now_ms = now_unix_ms();
        if saved_ms > 0 && now_ms > saved_ms {
            let elapsed_ms = now_ms - saved_ms;
            self.pending_offline_reward = self.compute_offline_reward(elapsed_ms);
        }

        let stats = self.derived_stats();
        self.player.current_hp = self.player.current_hp.clamp(1, stats.max_hp);
        self.player.rage = self.player.rage.clamp(0.0, 100.0);
        self.player.ultimate_cooldown_ms = self
            .player
            .ultimate_cooldown_ms
            .min(ULTIMATE_HARD_COOLDOWN_MS);
        self.player.respawn_remaining_ms = 0;
        self.player.x = self
            .player
            .x
            .clamp(48.0, (self.playfield_width - 48.0).max(120.0));
        self.pet_x = (self.player.x - 34.0).max(28.0);
        self.bump_revision();
        true
    }
}
