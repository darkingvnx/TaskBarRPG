use rand::Rng;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use crate::models::{
    CombatEvent, DerivedStats, DroppedLoot, EquipSlot, Facing, GameCatalog, GameSnapshot,
    HeroAnimState, HitRect, InventoryItem, ItemDef, ItemRarity, LootKind, MonsterDef,
    MonsterInstance, MonsterState, PlayerState, SaveData, ZoneDef,
};

const EMBEDDED_ZONES_JSON: &str = include_str!("../../assets/data/zones.json");
const EMBEDDED_MONSTERS_JSON: &str = include_str!("../../assets/data/monsters.json");
const EMBEDDED_ITEMS_JSON: &str = include_str!("../../assets/data/items.json");

const SAVE_VERSION: u32 = 1;
const HERO_MOVE_SPEED: f32 = 72.0;
const HERO_ATTACK_RANGE: f32 = 38.0;
const HERO_ATTACK_COOLDOWN_MS: u32 = 820;
const HERO_ATTACK_ANIM_MS: u32 = 340;
const AUTO_PICKUP_MS: u32 = 5000;
const MAX_INVENTORY_SIZE: usize = 48;

pub struct GameEngine {
    pub catalog: GameCatalog,
    zones_map: HashMap<String, ZoneDef>,
    monsters_map: HashMap<String, MonsterDef>,
    items_map: HashMap<String, ItemDef>,

    pub active_zone_id: String,
    pub player: PlayerState,
    pub monsters: Vec<MonsterInstance>,
    pub loots: Vec<DroppedLoot>,
    pub pending_events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,

    hero_attack_cd_ms: u32,
    hero_attack_anim_ms: u32,
    hero_hit_flash_ms: u32,
    hero_regen_accum_ms: u32,
    patrol_target_x: f32,
    spawn_timer_ms: u32,
    next_entity_uid: u64,
    next_item_seq: u64,
}

impl GameEngine {
    pub fn new() -> Self {
        let catalog = Self::load_catalog();
        let zones_map: HashMap<String, ZoneDef> = catalog
            .zones
            .iter()
            .cloned()
            .map(|z| (z.id.clone(), z))
            .collect();
        let monsters_map: HashMap<String, MonsterDef> = catalog
            .monsters
            .iter()
            .cloned()
            .map(|m| (m.id.clone(), m))
            .collect();
        let items_map: HashMap<String, ItemDef> = catalog
            .items
            .iter()
            .cloned()
            .map(|i| (i.id.clone(), i))
            .collect();

        let default_zone = catalog
            .zones
            .first()
            .map(|z| z.id.clone())
            .unwrap_or_else(|| "slime_forest".to_string());

        let mut engine = Self {
            catalog,
            zones_map,
            monsters_map,
            items_map,
            active_zone_id: default_zone,
            player: PlayerState::default(),
            monsters: Vec::new(),
            loots: Vec::new(),
            pending_events: Vec::new(),
            paused: false,
            playfield_width: 1280.0,
            hero_attack_cd_ms: 0,
            hero_attack_anim_ms: 0,
            hero_hit_flash_ms: 0,
            hero_regen_accum_ms: 0,
            patrol_target_x: 520.0,
            spawn_timer_ms: 800,
            next_entity_uid: 1,
            next_item_seq: 1,
        };

        // Give starter wooden sword if fresh profile
        if !engine.load_from_disk() {
            if engine.items_map.contains_key("wooden_sword") {
                let starter = engine.create_inventory_item("wooden_sword");
                engine.player.equipment.weapon = Some(starter);
            }
            let stats = engine.derived_stats();
            engine.player.current_hp = stats.max_hp;
        }

        // Spawn initial monsters so taskbar action starts immediately
        engine.spawn_monster();
        engine.spawn_monster();
        engine
    }

    /// Loads data-driven JSON from `assets/data/` on disk when available (for easy modding),
    /// falling back to the embedded JSON bundled at compile time.
    fn load_catalog() -> GameCatalog {
        let zones_str = Self::read_data_file("zones.json").unwrap_or_else(|| EMBEDDED_ZONES_JSON.to_string());
        let monsters_str =
            Self::read_data_file("monsters.json").unwrap_or_else(|| EMBEDDED_MONSTERS_JSON.to_string());
        let items_str = Self::read_data_file("items.json").unwrap_or_else(|| EMBEDDED_ITEMS_JSON.to_string());

        let zones: Vec<ZoneDef> = serde_json::from_str(&zones_str)
            .unwrap_or_else(|_| serde_json::from_str(EMBEDDED_ZONES_JSON).expect("valid embedded zones.json"));
        let monsters: Vec<MonsterDef> = serde_json::from_str(&monsters_str)
            .unwrap_or_else(|_| serde_json::from_str(EMBEDDED_MONSTERS_JSON).expect("valid embedded monsters.json"));
        let items: Vec<ItemDef> = serde_json::from_str(&items_str)
            .unwrap_or_else(|_| serde_json::from_str(EMBEDDED_ITEMS_JSON).expect("valid embedded items.json"));

        GameCatalog {
            zones,
            monsters,
            items,
        }
    }

    fn read_data_file(filename: &str) -> Option<String> {
        let mut candidates = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("assets").join("data").join(filename));
            }
        }
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("assets").join("data").join(filename));
            if let Some(parent) = cwd.parent() {
                candidates.push(parent.join("assets").join("data").join(filename));
            }
        }
        for path in candidates {
            if let Ok(content) = fs::read_to_string(&path) {
                return Some(content);
            }
        }
        None
    }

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

    pub fn save_to_disk(&self) -> Result<PathBuf, String> {
        let path = Self::save_file_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Failed creating save dir: {e}"))?;
        }
        let data = SaveData {
            version: SAVE_VERSION,
            active_zone_id: self.active_zone_id.clone(),
            player: self.player.clone(),
            next_item_seq: self.next_item_seq,
        };
        let json =
            serde_json::to_string_pretty(&data).map_err(|e| format!("Serialize error: {e}"))?;
        let tmp_path = path.with_extension("json.tmp");
        fs::write(&tmp_path, json).map_err(|e| format!("Write temp save error: {e}"))?;
        fs::rename(&tmp_path, &path).map_err(|e| format!("Commit save error: {e}"))?;
        Ok(path)
    }

    pub fn load_from_disk(&mut self) -> bool {
        let path = Self::save_file_path();
        let Ok(raw) = fs::read_to_string(&path) else {
            return false;
        };
        let Ok(save) = serde_json::from_str::<SaveData>(&raw) else {
            return false;
        };
        if self.zones_map.contains_key(&save.active_zone_id) {
            self.active_zone_id = save.active_zone_id;
        }
        self.player = save.player;
        self.next_item_seq = save.next_item_seq.max(1);
        let stats = self.derived_stats();
        self.player.current_hp = self.player.current_hp.clamp(1, stats.max_hp);
        self.player.x = self
            .player
            .x
            .clamp(48.0, (self.playfield_width - 48.0).max(120.0));
        true
    }

    pub fn set_playfield_width(&mut self, width: f32) {
        self.playfield_width = width.max(360.0);
        let max_x = (self.playfield_width - 48.0).max(120.0);
        self.player.x = self.player.x.clamp(48.0, max_x);
        for m in &mut self.monsters {
            m.x = m.x.clamp(48.0, max_x);
        }
        for l in &mut self.loots {
            l.x = l.x.clamp(48.0, max_x);
        }
    }

    pub fn derived_stats(&self) -> DerivedStats {
        let mut max_hp = self.player.base_max_hp;
        let mut atk = self.player.base_atk;
        let mut def = self.player.base_def;
        let mut crit_rate = self.player.base_crit_rate;

        for slot_item in [
            &self.player.equipment.weapon,
            &self.player.equipment.armor,
            &self.player.equipment.ring,
        ]
        .into_iter()
        .flatten()
        {
            if let Some(item_def) = self.items_map.get(&slot_item.item_id) {
                max_hp += item_def.hp_bonus;
                atk += item_def.atk_bonus;
                def += item_def.def_bonus;
                crit_rate += item_def.crit_rate_bonus;
            }
        }

        DerivedStats {
            max_hp: max_hp.max(10),
            atk: atk.max(1),
            def: def.max(0),
            crit_rate: crit_rate.clamp(0.05, 0.90),
            crit_damage: self.player.base_crit_damage,
        }
    }

    fn create_inventory_item(&mut self, item_id: &str) -> InventoryItem {
        let seq = self.next_item_seq;
        self.next_item_seq += 1;
        InventoryItem {
            instance_id: format!("itm_{seq}"),
            item_id: item_id.to_string(),
        }
    }

    fn alloc_uid(&mut self) -> u64 {
        let uid = self.next_entity_uid;
        self.next_entity_uid += 1;
        uid
    }

    /// Main fixed-step RPG simulation tick (called at ~30Hz).
    pub fn tick(&mut self, dt_ms: u32) {
        if self.paused {
            return;
        }
        let dt_sec = dt_ms as f32 / 1000.0;

        self.hero_attack_cd_ms = self.hero_attack_cd_ms.saturating_sub(dt_ms);
        self.hero_attack_anim_ms = self.hero_attack_anim_ms.saturating_sub(dt_ms);
        self.hero_hit_flash_ms = self.hero_hit_flash_ms.saturating_sub(dt_ms);

        // 1. Spawn monsters in active zone
        self.tick_spawner(dt_ms);

        // 2. Hero AI: engage nearest monster or patrol taskbar
        self.tick_hero(dt_sec);

        // 3. Monster AI: move toward hero & counter-attack
        self.tick_monsters(dt_ms, dt_sec);

        // 4. Dropped loot auto-pickup timer (5 seconds)
        self.tick_loot_auto_pickup(dt_ms);

        // 5. Gentle passive HP regeneration
        self.hero_regen_accum_ms += dt_ms;
        if self.hero_regen_accum_ms >= 1500 {
            self.hero_regen_accum_ms = 0;
            let max_hp = self.derived_stats().max_hp;
            if self.player.current_hp < max_hp {
                let regen = (max_hp / 30).max(2);
                self.player.current_hp = (self.player.current_hp + regen).min(max_hp);
            }
        }
    }

    fn tick_spawner(&mut self, dt_ms: u32) {
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return;
        };
        if self.monsters.len() >= zone.max_monsters {
            self.spawn_timer_ms = zone.spawn_interval_ms;
            return;
        }
        if self.spawn_timer_ms > dt_ms {
            self.spawn_timer_ms -= dt_ms;
        } else {
            self.spawn_monster();
            self.spawn_timer_ms = zone.spawn_interval_ms;
        }
    }

    fn spawn_monster(&mut self) {
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return;
        };
        if self.monsters.len() >= zone.max_monsters || zone.monster_ids.is_empty() {
            return;
        }

        let candidates: Vec<&MonsterDef> = zone
            .monster_ids
            .iter()
            .filter_map(|id| self.monsters_map.get(id))
            .collect();
        if candidates.is_empty() {
            return;
        }

        let mut rng = rand::thread_rng();
        let total_weight: u32 = candidates.iter().map(|m| m.spawn_weight.max(1)).sum();
        let mut roll = rng.gen_range(0..total_weight);
        let mut chosen = candidates[0].clone();
        for c in candidates {
            let w = c.spawn_weight.max(1);
            if roll < w {
                chosen = c.clone();
                break;
            }
            roll -= w;
        }

        // Spawn at a comfortable distance from hero along the Taskbar
        let min_x = 56.0_f32;
        let max_x = (self.playfield_width - 56.0).max(200.0);
        let mut spawn_x = rng.gen_range(min_x..=max_x);
        if (spawn_x - self.player.x).abs() < 140.0 {
            if self.player.x < self.playfield_width * 0.5 {
                spawn_x = (self.player.x + rng.gen_range(160.0..280.0)).min(max_x);
            } else {
                spawn_x = (self.player.x - rng.gen_range(160.0..280.0)).max(min_x);
            }
        }

        let uid = self.alloc_uid();
        let facing = if spawn_x >= self.player.x {
            Facing::Left
        } else {
            Facing::Right
        };

        self.monsters.push(MonsterInstance {
            uid,
            def_id: chosen.id,
            name: chosen.name,
            sprite_key: chosen.sprite_key,
            tint: chosen.tint,
            scale: chosen.scale,
            level: chosen.level,
            x: spawn_x,
            facing,
            hp: chosen.max_hp,
            max_hp: chosen.max_hp,
            atk: chosen.atk,
            def: chosen.def,
            move_speed: chosen.move_speed,
            attack_range: chosen.attack_range,
            attack_cooldown_ms: chosen.attack_cooldown_ms,
            cooldown_remaining_ms: chosen.attack_cooldown_ms / 2,
            hit_flash_ms: 0,
            state: MonsterState::Chase,
            is_boss: chosen.is_boss,
        });
    }

    fn tick_hero(&mut self, dt_sec: f32) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);

        // Find closest monster
        let target_idx = self
            .monsters
            .iter()
            .enumerate()
            .min_by(|(_, a), (_, b)| {
                let da = (a.x - self.player.x).abs();
                let db = (b.x - self.player.x).abs();
                da.total_cmp(&db)
            })
            .map(|(i, _)| i);

        if let Some(idx) = target_idx {
            let target_x = self.monsters[idx].x;
            let dx = target_x - self.player.x;
            self.player.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            if dx.abs() > HERO_ATTACK_RANGE {
                let dir = dx.signum();
                self.player.x = (self.player.x + dir * HERO_MOVE_SPEED * dt_sec).clamp(min_x, max_x);
                self.player.anim_state = if self.hero_attack_anim_ms > 0 {
                    HeroAnimState::Attack
                } else {
                    HeroAnimState::Run
                };
            } else if self.hero_attack_cd_ms == 0 {
                let target_uid = self.monsters[idx].uid;
                self.perform_hero_attack(target_uid, false);
            } else {
                self.player.anim_state = if self.hero_attack_anim_ms > 0 {
                    HeroAnimState::Attack
                } else {
                    HeroAnimState::Idle
                };
            }
        } else {
            // Peaceful patrol when waiting for monsters
            let dx = self.patrol_target_x - self.player.x;
            if dx.abs() < 12.0 {
                let mut rng = rand::thread_rng();
                self.patrol_target_x = rng.gen_range(min_x..=max_x);
                self.player.anim_state = HeroAnimState::Idle;
            } else {
                self.player.facing = if dx >= 0.0 {
                    Facing::Right
                } else {
                    Facing::Left
                };
                self.player.x =
                    (self.player.x + dx.signum() * (HERO_MOVE_SPEED * 0.65) * dt_sec)
                        .clamp(min_x, max_x);
                self.player.anim_state = HeroAnimState::Run;
            }
        }
    }

    fn perform_hero_attack(&mut self, target_uid: u64, force_click_crit: bool) {
        let Some(pos) = self.monsters.iter().position(|m| m.uid == target_uid) else {
            return;
        };

        let stats = self.derived_stats();
        let mut rng = rand::thread_rng();
        let is_crit = force_click_crit || rng.gen::<f32>() < stats.crit_rate;

        let monster_def = self.monsters[pos].def;
        let base_dmg = (stats.atk as f32 - monster_def as f32 * 0.45).max(stats.atk as f32 * 0.25);
        let variance = rng.gen_range(0.92..=1.08);
        let crit_mult = if is_crit {
            if force_click_crit {
                stats.crit_damage * 1.15
            } else {
                stats.crit_damage
            }
        } else {
            1.0
        };
        let damage = (base_dmg * variance * crit_mult).round().max(1.0) as i32;

        let mx = self.monsters[pos].x;
        self.player.facing = if mx >= self.player.x {
            Facing::Right
        } else {
            Facing::Left
        };
        self.player.anim_state = HeroAnimState::Attack;
        self.hero_attack_anim_ms = HERO_ATTACK_ANIM_MS;

        if force_click_crit {
            self.player.total_clicks += 1;
        } else {
            self.hero_attack_cd_ms = HERO_ATTACK_COOLDOWN_MS;
        }

        self.monsters[pos].hp -= damage;
        self.monsters[pos].hit_flash_ms = 140;

        self.pending_events.push(CombatEvent::Damage {
            target_uid: Some(target_uid),
            x: mx,
            amount: damage,
            is_crit,
            is_player_hit: false,
            from_click: force_click_crit,
        });

        if self.monsters[pos].hp <= 0 {
            let dead = self.monsters.remove(pos);
            self.handle_monster_killed(dead);
        }
    }

    fn handle_monster_killed(&mut self, monster: MonsterInstance) {
        self.player.total_kills += 1;

        let zone = self.zones_map.get(&self.active_zone_id).cloned();
        let (gold_mult, exp_mult) = zone
            .map(|z| (z.gold_multiplier, z.exp_multiplier))
            .unwrap_or((1.0, 1.0));

        let def = self.monsters_map.get(&monster.def_id).cloned();
        let mut rng = rand::thread_rng();

        let (exp_gain, gold_gain, drop_chance, drop_table) = match def {
            Some(d) => {
                let raw_gold = if d.gold_max > d.gold_min {
                    rng.gen_range(d.gold_min..=d.gold_max)
                } else {
                    d.gold_min
                };
                (
                    ((d.exp_reward as f32) * exp_mult).round().max(1.0) as u64,
                    ((raw_gold as f32) * gold_mult).round().max(1.0) as u64,
                    d.drop_chance,
                    d.drop_table,
                )
            }
            None => (15, 8, 0.2, Vec::new()),
        };

        self.pending_events.push(CombatEvent::MonsterDied {
            uid: monster.uid,
            x: monster.x,
            exp: exp_gain,
            gold: gold_gain,
        });

        // Grant EXP and handle multi-level-up cleanly
        self.grant_exp(exp_gain);

        // Drop Gold Coin right on the Taskbar
        let coin_uid = self.alloc_uid();
        self.loots.push(DroppedLoot {
            uid: coin_uid,
            x: (monster.x - 10.0).clamp(48.0, (self.playfield_width - 48.0).max(160.0)),
            loot: LootKind::Gold { amount: gold_gain },
            sprite_key: "coin".to_string(),
            tint: "#ffffff".to_string(),
            rarity: ItemRarity::Common,
            label: format!("+{gold_gain} Vàng"),
            age_ms: 0,
            auto_pickup_ms: AUTO_PICKUP_MS,
        });

        // Roll equipment / treasure chest drop
        if !drop_table.is_empty() && rng.gen::<f32>() < drop_chance {
            let total_w: u32 = drop_table.iter().map(|e| e.weight.max(1)).sum();
            let mut roll = rng.gen_range(0..total_w);
            let mut item_id = drop_table[0].item_id.clone();
            for entry in &drop_table {
                let w = entry.weight.max(1);
                if roll < w {
                    item_id = entry.item_id.clone();
                    break;
                }
                roll -= w;
            }

            if let Some(item_def) = self.items_map.get(&item_id).cloned() {
                let loot_uid = self.alloc_uid();
                let is_chest = monster.is_boss
                    || matches!(
                        item_def.rarity,
                        ItemRarity::Rare | ItemRarity::Epic | ItemRarity::Legendary
                    );
                let drop_x =
                    (monster.x + 14.0).clamp(48.0, (self.playfield_width - 48.0).max(160.0));

                if is_chest {
                    let bonus_gold = (gold_gain / 2).max(5);
                    self.loots.push(DroppedLoot {
                        uid: loot_uid,
                        x: drop_x,
                        loot: LootKind::Chest {
                            item_id: item_def.id.clone(),
                            bonus_gold,
                        },
                        sprite_key: "chest".to_string(),
                        tint: "#ffffff".to_string(),
                        rarity: item_def.rarity,
                        label: format!("Rương: {}", item_def.name),
                        age_ms: 0,
                        auto_pickup_ms: AUTO_PICKUP_MS,
                    });
                } else {
                    self.loots.push(DroppedLoot {
                        uid: loot_uid,
                        x: drop_x,
                        loot: LootKind::Item {
                            item_id: item_def.id.clone(),
                        },
                        sprite_key: item_def.sprite_key.clone(),
                        tint: item_def.tint.clone(),
                        rarity: item_def.rarity,
                        label: item_def.name.clone(),
                        age_ms: 0,
                        auto_pickup_ms: AUTO_PICKUP_MS,
                    });
                }
            }
        }
    }

    fn grant_exp(&mut self, amount: u64) {
        self.player.exp += amount;
        while self.player.exp >= self.player.exp_to_next {
            self.player.exp -= self.player.exp_to_next;
            self.player.level += 1;
            self.player.exp_to_next = Self::exp_curve(self.player.level);
            self.player.base_max_hp += 24;
            self.player.base_atk += 4;
            self.player.base_def += 2;
            self.player.base_crit_rate = (self.player.base_crit_rate + 0.005).min(0.35);

            let max_hp = self.derived_stats().max_hp;
            self.player.current_hp = max_hp;

            self.pending_events.push(CombatEvent::LevelUp {
                new_level: self.player.level,
                x: self.player.x,
            });
        }
    }

    fn exp_curve(level: u32) -> u64 {
        let lv = level as f64;
        (100.0 * lv.powf(1.42)).round() as u64
    }

    fn tick_monsters(&mut self, dt_ms: u32, dt_sec: f32) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_x = self.player.x;
        let hero_stats = self.derived_stats();

        let mut incoming_hits: Vec<i32> = Vec::new();
        let mut rng = rand::thread_rng();

        for m in &mut self.monsters {
            m.hit_flash_ms = m.hit_flash_ms.saturating_sub(dt_ms);
            m.cooldown_remaining_ms = m.cooldown_remaining_ms.saturating_sub(dt_ms);

            let dx = hero_x - m.x;
            m.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            if dx.abs() > m.attack_range {
                m.state = MonsterState::Chase;
                m.x = (m.x + dx.signum() * m.move_speed * dt_sec).clamp(min_x, max_x);
            } else {
                m.state = MonsterState::Attack;
                if m.cooldown_remaining_ms == 0 {
                    m.cooldown_remaining_ms = m.attack_cooldown_ms;
                    let raw = (m.atk as f32 - hero_stats.def as f32 * 0.55).max(1.0);
                    let dmg = (raw * rng.gen_range(0.9..=1.1)).round().max(1.0) as i32;
                    incoming_hits.push(dmg);
                }
            }
        }

        for dmg in incoming_hits {
            self.player.current_hp -= dmg;
            self.hero_hit_flash_ms = 140;
            self.pending_events.push(CombatEvent::Damage {
                target_uid: None,
                x: self.player.x,
                amount: dmg,
                is_crit: false,
                is_player_hit: true,
                from_click: false,
            });

            if self.player.current_hp <= 0 {
                // Cozy idle respawn: restore full HP and push back monsters slightly
                self.player.current_hp = hero_stats.max_hp;
                self.pending_events
                    .push(CombatEvent::HeroRespawned { x: self.player.x });
                for m in &mut self.monsters {
                    let push = if m.x >= self.player.x { 90.0 } else { -90.0 };
                    m.x = (m.x + push).clamp(min_x, max_x);
                }
                break;
            }
        }
    }

    fn tick_loot_auto_pickup(&mut self, dt_ms: u32) {
        let mut ready_uids = Vec::new();
        for l in &mut self.loots {
            l.age_ms = l.age_ms.saturating_add(dt_ms);
            if l.age_ms >= l.auto_pickup_ms {
                ready_uids.push(l.uid);
            }
        }
        for uid in ready_uids {
            self.pickup_loot(uid);
        }
    }

    /// Active player click on a monster: guaranteed Critical Hit (Click-to-crit)!
    pub fn click_monster(&mut self, monster_uid: u64) -> bool {
        if !self.monsters.iter().any(|m| m.uid == monster_uid) {
            return false;
        }
        self.perform_hero_attack(monster_uid, true);
        true
    }

    /// Collect dropped loot into player's gold/inventory.
    pub fn pickup_loot(&mut self, loot_uid: u64) -> bool {
        let Some(pos) = self.loots.iter().position(|l| l.uid == loot_uid) else {
            return false;
        };
        let dropped = self.loots.remove(pos);
        let mut final_label = dropped.label.clone();

        match dropped.loot {
            LootKind::Gold { amount } => {
                self.player.gold += amount;
            }
            LootKind::Item { item_id } => {
                self.add_item_or_auto_sell(&item_id, &mut final_label);
            }
            LootKind::Chest {
                item_id,
                bonus_gold,
            } => {
                self.player.gold += bonus_gold;
                self.add_item_or_auto_sell(&item_id, &mut final_label);
            }
        }

        self.pending_events.push(CombatEvent::LootPickedUp {
            uid: dropped.uid,
            x: dropped.x,
            label: final_label,
            rarity: dropped.rarity,
        });
        true
    }

    fn add_item_or_auto_sell(&mut self, item_id: &str, label_out: &mut String) {
        if self.player.inventory.len() < MAX_INVENTORY_SIZE {
            let item = self.create_inventory_item(item_id);
            self.player.inventory.push(item);
        } else if let Some(def) = self.items_map.get(item_id) {
            self.player.gold += def.sell_value;
            *label_out = format!("Túi đầy (+{} Vàng)", def.sell_value);
        }
    }

    pub fn equip_item(&mut self, instance_id: &str) -> Result<(), String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm trong túi đồ".to_string());
        };

        let inv_item = self.player.inventory.remove(idx);
        let Some(def) = self.items_map.get(&inv_item.item_id) else {
            self.player.inventory.push(inv_item);
            return Err("Dữ liệu vật phẩm không hợp lệ".to_string());
        };

        let previous = match def.slot {
            EquipSlot::Weapon => self.player.equipment.weapon.replace(inv_item),
            EquipSlot::Armor => self.player.equipment.armor.replace(inv_item),
            EquipSlot::Ring => self.player.equipment.ring.replace(inv_item),
        };

        if let Some(prev_item) = previous {
            self.player.inventory.push(prev_item);
        }

        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = self.player.current_hp.min(max_hp);
        Ok(())
    }

    pub fn unequip_slot(&mut self, slot: EquipSlot) -> Result<(), String> {
        if self.player.inventory.len() >= MAX_INVENTORY_SIZE {
            return Err("Túi đồ đã đầy".to_string());
        }
        let taken = match slot {
            EquipSlot::Weapon => self.player.equipment.weapon.take(),
            EquipSlot::Armor => self.player.equipment.armor.take(),
            EquipSlot::Ring => self.player.equipment.ring.take(),
        };
        if let Some(item) = taken {
            self.player.inventory.push(item);
            let max_hp = self.derived_stats().max_hp;
            self.player.current_hp = self.player.current_hp.min(max_hp);
            Ok(())
        } else {
            Err("Ô trang bị đang trống".to_string())
        }
    }

    pub fn sell_item(&mut self, instance_id: &str) -> Result<u64, String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        let item = self.player.inventory.remove(idx);
        let value = self
            .items_map
            .get(&item.item_id)
            .map(|d| d.sell_value)
            .unwrap_or(5);
        self.player.gold += value;
        Ok(value)
    }

    pub fn sell_common_items(&mut self) -> u64 {
        let mut gained = 0_u64;
        let items_map = &self.items_map;
        self.player.inventory.retain(|inv| {
            if let Some(def) = items_map.get(&inv.item_id) {
                if def.rarity == ItemRarity::Common {
                    gained += def.sell_value;
                    return false;
                }
            }
            true
        });
        self.player.gold += gained;
        gained
    }

    pub fn buy_item(&mut self, item_id: &str) -> Result<(), String> {
        if self.player.inventory.len() >= MAX_INVENTORY_SIZE {
            return Err("Túi đồ đã đầy".to_string());
        }
        let Some(def) = self.items_map.get(item_id).cloned() else {
            return Err("Vật phẩm không tồn tại".to_string());
        };
        if !def.in_shop {
            return Err("Vật phẩm không bán trong cửa hàng".to_string());
        }
        if self.player.gold < def.buy_value {
            return Err("Không đủ Vàng".to_string());
        }
        self.player.gold -= def.buy_value;
        let inv = self.create_inventory_item(&def.id);
        self.player.inventory.push(inv);
        Ok(())
    }

    pub fn select_zone(&mut self, zone_id: &str) -> Result<(), String> {
        let Some(zone) = self.zones_map.get(zone_id).cloned() else {
            return Err("Bản đồ không tồn tại".to_string());
        };
        if self.player.level < zone.min_level {
            return Err(format!(
                "Cần cấp {} để mở khóa {}",
                zone.min_level, zone.name
            ));
        }
        if self.active_zone_id != zone.id {
            self.active_zone_id = zone.id;
            self.monsters.clear();
            self.spawn_timer_ms = 500;
            self.spawn_monster();
            self.spawn_monster();
        }
        Ok(())
    }

    /// Compute clickable hitboxes in logical window coordinates for Win32 cursor hit-testing.
    /// Entities always live inside the bottom `taskbar_height` strip of the overlay window.
    pub fn compute_entity_hitboxes(&self, window_height: f64, taskbar_height: f64) -> Vec<HitRect> {
        let strip_top = (window_height - taskbar_height).max(0.0);
        let mut rects = Vec::with_capacity(1 + self.monsters.len() + self.loots.len());

        // Hero hitbox (slightly generous for easy clicking on a 48px taskbar)
        rects.push(HitRect {
            x: (self.player.x as f64 - 22.0).max(0.0),
            y: strip_top,
            width: 44.0,
            height: taskbar_height,
        });

        for m in &self.monsters {
            let half_w = 22.0 * (m.scale as f64);
            rects.push(HitRect {
                x: (m.x as f64 - half_w).max(0.0),
                y: strip_top,
                width: half_w * 2.0,
                height: taskbar_height,
            });
        }

        for l in &self.loots {
            rects.push(HitRect {
                x: (l.x as f64 - 16.0).max(0.0),
                y: strip_top + (taskbar_height - 34.0).max(0.0),
                width: 32.0,
                height: 34.0,
            });
        }

        rects
    }

    pub fn take_snapshot(&mut self) -> GameSnapshot {
        let events = std::mem::take(&mut self.pending_events);
        GameSnapshot {
            player: self.player.clone(),
            derived_stats: self.derived_stats(),
            active_zone_id: self.active_zone_id.clone(),
            monsters: self.monsters.clone(),
            loots: self.loots.clone(),
            events,
            paused: self.paused,
            playfield_width: self.playfield_width,
            hero_hit_flash_ms: self.hero_hit_flash_ms,
        }
    }

    pub fn peek_snapshot(&self) -> GameSnapshot {
        GameSnapshot {
            player: self.player.clone(),
            derived_stats: self.derived_stats(),
            active_zone_id: self.active_zone_id.clone(),
            monsters: self.monsters.clone(),
            loots: self.loots.clone(),
            events: Vec::new(),
            paused: self.paused,
            playfield_width: self.playfield_width,
            hero_hit_flash_ms: self.hero_hit_flash_ms,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_catalog_and_spawns_monsters() {
        let engine = GameEngine::new();
        assert_eq!(engine.catalog.zones.len(), 3);
        assert!(engine.catalog.monsters.len() >= 9);
        assert!(engine.catalog.items.len() >= 12);
        assert!(!engine.monsters.is_empty());
    }

    #[test]
    fn click_monster_deals_guaranteed_crit() {
        let mut engine = GameEngine::new();
        let target_uid = engine.monsters[0].uid;
        let hp_before = engine.monsters[0].hp;
        assert!(engine.click_monster(target_uid));

        let snap = engine.take_snapshot();
        let dmg_ev = snap.events.iter().find_map(|e| match e {
            CombatEvent::Damage {
                is_crit,
                from_click,
                amount,
                ..
            } => Some((*is_crit, *from_click, *amount)),
            _ => None,
        });
        assert!(dmg_ev.is_some());
        let (is_crit, from_click, amount) = dmg_ev.unwrap();
        assert!(is_crit);
        assert!(from_click);
        assert!(amount > 0);
        if let Some(m) = engine.monsters.iter().find(|m| m.uid == target_uid) {
            assert!(m.hp < hp_before);
        }
    }

    #[test]
    fn buy_equip_unequip_sell_cycle() {
        let mut engine = GameEngine::new();
        engine.player.gold = 500;
        let base_atk = engine.derived_stats().atk;

        engine.buy_item("iron_shortsword").expect("buy succeeds");
        let inst_id = engine
            .player
            .inventory
            .last()
            .unwrap()
            .instance_id
            .clone();

        engine.equip_item(&inst_id).expect("equip succeeds");
        assert!(engine.derived_stats().atk > base_atk);

        engine
            .unequip_slot(EquipSlot::Weapon)
            .expect("unequip succeeds");
        let gold_before_sell = engine.player.gold;
        let gained = engine.sell_item(&inst_id).expect("sell succeeds");
        assert!(gained > 0);
        assert_eq!(engine.player.gold, gold_before_sell + gained);
    }

    #[test]
    fn loot_auto_picks_up_after_5_seconds() {
        let mut engine = GameEngine::new();
        let start_gold = engine.player.gold;
        let uid = engine.alloc_uid();
        engine.loots.push(DroppedLoot {
            uid,
            x: 200.0,
            loot: LootKind::Gold { amount: 42 },
            sprite_key: "coin".to_string(),
            tint: "#ffffff".to_string(),
            rarity: ItemRarity::Common,
            label: "+42 Vàng".to_string(),
            age_ms: 0,
            auto_pickup_ms: AUTO_PICKUP_MS,
        });

        engine.tick_loot_auto_pickup(5000);
        assert!(engine.loots.is_empty());
        assert_eq!(engine.player.gold, start_gold + 42);
    }
}
