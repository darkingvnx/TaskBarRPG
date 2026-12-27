mod combat;
mod dungeon;
mod economy;
mod save;
mod stats;
mod v7_systems;
#[cfg(test)]
mod tests;

use chrono::{Local, Timelike};
use rand::Rng;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use crate::models::{
    ActiveDungeonState, AdvancedClassDef, AffixKind, BalanceConfig, BountyKind, BountyQuest,
    BountyRewardKind, ClassDef, CombatEvent, DerivedStats, DroppedLoot, Element, EliteTrait,
    EnvironmentSettings, EquipSlot, Facing, GameCatalog, GameSnapshot, GameTickDelta,
    GameTickPacket, GemKind, GemStack, GroundTrap, HeroAnimState, HitRect, InventoryItem,
    ItemAffix, ItemDef, ItemRarity, LanPvpState, LootKind, MonsterBehavior, MonsterDef,
    MonsterInstance, MonsterSkillDef, MonsterSkillKind, MonsterState, MythicPassive,
    OfflineRewardSummary, PetDef, PetProgress, PlayerState, SaveData, SetBonusStatus, ShopOffer,
    ShopState, SkillDef, SkillLoadout, SocketedGem, StoryQuestDef, SummonInstance, TalentBranch,
    TimePhase, TitleDef, VfxSettings, WeaponPassive, WeaponType, ZoneDef,
};

const EMBEDDED_ZONES_JSON: &str = include_str!("../../../assets/data/zones.json");
const EMBEDDED_MONSTERS_JSON: &str = include_str!("../../../assets/data/monsters.json");
const EMBEDDED_ITEMS_JSON: &str = include_str!("../../../assets/data/items.json");
const EMBEDDED_CLASSES_JSON: &str = include_str!("../../../assets/data/classes.json");
const EMBEDDED_ADVANCED_CLASSES_JSON: &str =
    include_str!("../../../assets/data/advanced_classes.json");
const EMBEDDED_SKILLS_JSON: &str = include_str!("../../../assets/data/skills.json");
const EMBEDDED_MONSTER_SKILLS_JSON: &str = include_str!("../../../assets/data/monster_skills.json");
const EMBEDDED_QUESTS_JSON: &str = include_str!("../../../assets/data/quests.json");
const EMBEDDED_TITLES_JSON: &str = include_str!("../../../assets/data/titles.json");
const EMBEDDED_PETS_JSON: &str = include_str!("../../../assets/data/pets.json");
const EMBEDDED_BALANCE_JSON: &str = include_str!("../../../assets/data/balance.json");

const SAVE_VERSION: u32 = 10;
const BASE_HERO_MOVE_SPEED: f32 = 76.0;
const BASE_HERO_ATTACK_COOLDOWN_MS: u32 = 820;
const HERO_ATTACK_ANIM_MS: u32 = 340;
const AUTO_PICKUP_MS: u32 = 5000;
const MAX_ACTIVE_SUMMONS: usize = 4;

const DEFAULT_INV_CAPACITY: usize = 20;
const MAX_INV_CAPACITY: usize = 100;
const INV_EXPAND_STEP: usize = 8;

const MAX_ENHANCE_LEVEL: u8 = 15;
const MAX_SKILL_LEVEL: u8 = 5;
const MAX_SHOP_LEVEL: u32 = 10;
const SHOP_REFRESH_INTERVAL_MS: u32 = 600_000; // 10 minutes
const THREAT_STEP_INTERVAL_MS: u32 = 300_000; // 5 minutes
const MAX_THREAT_LEVEL: u32 = 10;
const BOSS_SPAWN_INTERVAL_MS: u32 = 900_000; // 15 minutes
const HERO_RESPAWN_DURATION_MS: u32 = 5_000; // 5 seconds
const TREASURE_GOBLIN_ESCAPE_MS: u32 = 15_000; // 15 seconds
const ULTIMATE_HARD_COOLDOWN_MS: u32 = 60_000; // 60-second hard cooldown after Ultimate
const RAGE_GAIN_MULT: f32 = 1.0 / 3.0; // Slowed to 1/3 rage generation rate
const AUTO_POTION_COOLDOWN_MS: u32 = 10_000; // 10s auto-potion cooldown
const ELIXIR_DURATION_MS: u32 = 300_000; // 5 minutes for ATK/Luck elixirs

pub struct GameEngine {
    pub catalog: GameCatalog,
    zones_map: HashMap<String, ZoneDef>,
    monsters_map: HashMap<String, MonsterDef>,
    items_map: HashMap<String, ItemDef>,
    classes_map: HashMap<String, ClassDef>,
    advanced_classes_map: HashMap<String, AdvancedClassDef>,
    skills_map: HashMap<String, SkillDef>,
    monster_skills_map: HashMap<String, MonsterSkillDef>,
    titles_map: HashMap<String, TitleDef>,
    pets_map: HashMap<String, PetDef>,

    pub active_zone_id: String,
    pub player: PlayerState,
    pub monsters: Vec<MonsterInstance>,
    pub summons: Vec<SummonInstance>,
    pub loots: Vec<DroppedLoot>,
    pub ground_traps: Vec<GroundTrap>,
    pub skill_cooldowns: HashMap<String, u32>,
    pub environment: EnvironmentSettings,
    pub vfx_settings: VfxSettings,
    pub shop_level: u32,
    pub shop_offers: Vec<ShopOffer>,
    pub shop_refresh_remaining_ms: u32,
    pub threat_level: u32,
    pub threat_timer_ms: u32,
    pub boss_spawn_remaining_ms: u32,

    pub active_dungeon: Option<ActiveDungeonState>,
    pub lan_pvp_cache: LanPvpState,
    pub pending_offline_reward: Option<OfflineRewardSummary>,
    pub pet_x: f32,
    pub pet_facing: Facing,
    pub coop_party_scale: f32,

    pub pending_events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,
    pub state_revision: u64,

    hero_attack_cd_ms: u32,
    hero_attack_anim_ms: u32,
    hero_hit_flash_ms: u32,
    hero_regen_accum_ms: u32,
    biome_burn_accum_ms: u32,
    in_combat_ms: u32,
    skill_gcd_ms: u32,
    skill_rotation_idx: usize,
    patrol_target_x: f32,
    spawn_timer_ms: u32,
    pet_skill_cd_ms: u32,
    pet_magnet_accum_ms: u32,
    next_entity_uid: u64,
    next_item_seq: u64,
    next_offer_seq: u64,
    next_bounty_seq: u64,
}

impl GameEngine {
    pub fn new() -> Self {
        Self::new_with_disk_load(true)
    }

    #[cfg(test)]
    pub(crate) fn new_fresh() -> Self {
        Self::new_with_disk_load(false)
    }

    fn new_with_disk_load(load_disk: bool) -> Self {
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
        let classes_map: HashMap<String, ClassDef> = catalog
            .classes
            .iter()
            .cloned()
            .map(|c| (c.id.clone(), c))
            .collect();
        let advanced_classes_map: HashMap<String, AdvancedClassDef> = catalog
            .advanced_classes
            .iter()
            .cloned()
            .map(|c| (c.id.clone(), c))
            .collect();
        let skills_map: HashMap<String, SkillDef> = catalog
            .skills
            .iter()
            .cloned()
            .map(|s| (s.id.clone(), s))
            .collect();
        let monster_skills_map: HashMap<String, MonsterSkillDef> = catalog
            .monster_skills
            .iter()
            .cloned()
            .map(|s| (s.id.clone(), s))
            .collect();
        let titles_map: HashMap<String, TitleDef> = catalog
            .titles
            .iter()
            .cloned()
            .map(|t| (t.id.clone(), t))
            .collect();
        let pets_map: HashMap<String, PetDef> = catalog
            .pets
            .iter()
            .cloned()
            .map(|p| (p.id.clone(), p))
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
            classes_map,
            advanced_classes_map,
            skills_map,
            monster_skills_map,
            titles_map,
            pets_map,
            active_zone_id: default_zone,
            player: PlayerState::default(),
            monsters: Vec::new(),
            summons: Vec::new(),
            loots: Vec::new(),
            ground_traps: Vec::new(),
            skill_cooldowns: HashMap::new(),
            environment: EnvironmentSettings::default(),
            vfx_settings: VfxSettings::default(),
            shop_level: 1,
            shop_offers: Vec::new(),
            shop_refresh_remaining_ms: SHOP_REFRESH_INTERVAL_MS,
            threat_level: 0,
            threat_timer_ms: THREAT_STEP_INTERVAL_MS,
            boss_spawn_remaining_ms: BOSS_SPAWN_INTERVAL_MS,
            active_dungeon: None,
            lan_pvp_cache: LanPvpState::default(),
            pending_offline_reward: None,
            pet_x: 146.0,
            pet_facing: Facing::Right,
            coop_party_scale: 1.0,
            pending_events: Vec::new(),
            paused: false,
            playfield_width: 1920.0,
            state_revision: 1,
            hero_attack_cd_ms: 0,
            hero_attack_anim_ms: 0,
            hero_hit_flash_ms: 0,
            hero_regen_accum_ms: 0,
            biome_burn_accum_ms: 0,
            in_combat_ms: 0,
            skill_gcd_ms: 400,
            skill_rotation_idx: 0,
            patrol_target_x: 520.0,
            spawn_timer_ms: 800,
            pet_skill_cd_ms: 4000,
            pet_magnet_accum_ms: 0,
            next_entity_uid: 1,
            next_item_seq: 1,
            next_offer_seq: 1,
            next_bounty_seq: 1,
        };

        let loaded = load_disk && engine.load_from_disk();
        if !loaded {
            if engine.items_map.contains_key("wooden_sword") {
                let starter = engine.create_inventory_item("wooden_sword");
                engine.player.equipment.weapon = Some(starter);
            }
            if engine.items_map.contains_key("cloth_tunic") {
                let tunic = engine.create_inventory_item("cloth_tunic");
                engine.player.inventory.push(tunic);
            }
            engine.player.exp_to_next = engine.exp_curve_for(engine.player.level);
            engine.ensure_all_class_loadouts();
            engine.ensure_bounties();
            engine.ensure_campaign_initialized();
            engine.ensure_pets_initialized();
            let stats = engine.derived_stats();
            engine.player.current_hp = stats.max_hp;
        } else {
            // V6.0: Legacy saves above Lv.1 or already reborn automatically lock their Class
            if engine.player.level > 1 || engine.player.rebirth_count > 0 {
                engine.player.class_locked = true;
            }
            engine.ensure_all_class_loadouts();
            engine.ensure_bounties();
            engine.ensure_campaign_initialized();
            engine.ensure_pets_initialized();
            engine.check_and_unlock_titles();
        }

        engine.pet_x = (engine.player.x - 34.0).max(28.0);
        engine.roll_shop_offers();
        engine.spawn_monster();
        engine.spawn_monster();
        engine
    }

    pub(crate) fn bump_revision(&mut self) {
        self.state_revision = self.state_revision.wrapping_add(1).max(1);
    }

    fn load_catalog() -> GameCatalog {
        let zones_str =
            Self::read_data_file("zones.json").unwrap_or_else(|| EMBEDDED_ZONES_JSON.to_string());
        let monsters_str = Self::read_data_file("monsters.json")
            .unwrap_or_else(|| EMBEDDED_MONSTERS_JSON.to_string());
        let items_str =
            Self::read_data_file("items.json").unwrap_or_else(|| EMBEDDED_ITEMS_JSON.to_string());
        let classes_str = Self::read_data_file("classes.json")
            .unwrap_or_else(|| EMBEDDED_CLASSES_JSON.to_string());
        let advanced_classes_str = Self::read_data_file("advanced_classes.json")
            .unwrap_or_else(|| EMBEDDED_ADVANCED_CLASSES_JSON.to_string());
        let skills_str =
            Self::read_data_file("skills.json").unwrap_or_else(|| EMBEDDED_SKILLS_JSON.to_string());
        let monster_skills_str = Self::read_data_file("monster_skills.json")
            .unwrap_or_else(|| EMBEDDED_MONSTER_SKILLS_JSON.to_string());
        let quests_str =
            Self::read_data_file("quests.json").unwrap_or_else(|| EMBEDDED_QUESTS_JSON.to_string());
        let titles_str =
            Self::read_data_file("titles.json").unwrap_or_else(|| EMBEDDED_TITLES_JSON.to_string());
        let pets_str =
            Self::read_data_file("pets.json").unwrap_or_else(|| EMBEDDED_PETS_JSON.to_string());
        let balance_str = Self::read_data_file("balance.json")
            .unwrap_or_else(|| EMBEDDED_BALANCE_JSON.to_string());

        let zones: Vec<ZoneDef> = serde_json::from_str(&zones_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_ZONES_JSON).expect("valid embedded zones.json")
        });
        let monsters: Vec<MonsterDef> = serde_json::from_str(&monsters_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_MONSTERS_JSON).expect("valid embedded monsters.json")
        });
        let items: Vec<ItemDef> = serde_json::from_str(&items_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_ITEMS_JSON).expect("valid embedded items.json")
        });
        let classes: Vec<ClassDef> = serde_json::from_str(&classes_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_CLASSES_JSON).expect("valid embedded classes.json")
        });
        let advanced_classes: Vec<AdvancedClassDef> = serde_json::from_str(&advanced_classes_str)
            .unwrap_or_else(|_| {
                serde_json::from_str(EMBEDDED_ADVANCED_CLASSES_JSON)
                    .expect("valid embedded advanced_classes.json")
            });
        let skills: Vec<SkillDef> = serde_json::from_str(&skills_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_SKILLS_JSON).expect("valid embedded skills.json")
        });
        let monster_skills: Vec<MonsterSkillDef> = serde_json::from_str(&monster_skills_str)
            .unwrap_or_else(|_| {
                serde_json::from_str(EMBEDDED_MONSTER_SKILLS_JSON)
                    .expect("valid embedded monster_skills.json")
            });
        let quests: Vec<StoryQuestDef> = serde_json::from_str(&quests_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_QUESTS_JSON).expect("valid embedded quests.json")
        });
        let titles: Vec<TitleDef> = serde_json::from_str(&titles_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_TITLES_JSON).expect("valid embedded titles.json")
        });
        let pets: Vec<PetDef> = serde_json::from_str(&pets_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_PETS_JSON).expect("valid embedded pets.json")
        });
        let balance: BalanceConfig = serde_json::from_str(&balance_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_BALANCE_JSON).unwrap_or_default()
        });

        GameCatalog {
            zones,
            monsters,
            items,
            classes,
            advanced_classes,
            skills,
            monster_skills,
            quests,
            titles,
            pets,
            balance,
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

    fn ensure_all_class_loadouts(&mut self) {
        if !self.classes_map.contains_key(&self.player.class_id) {
            self.player.class_id = "knight".to_string();
        }
        for class_def in &self.catalog.classes {
            self.player
                .class_loadouts
                .entry(class_def.id.clone())
                .or_insert_with(|| SkillLoadout {
                    active_skills: class_def.default_active_skills.clone(),
                    ultimate_skill: class_def.default_ultimate_skill.clone(),
                });
        }
    }

    fn active_class(&self) -> ClassDef {
        self.classes_map
            .get(&self.player.class_id)
            .cloned()
            .or_else(|| self.catalog.classes.first().cloned())
            .expect("at least one class in catalog")
    }

    fn active_loadout(&self) -> SkillLoadout {
        if let Some(loadout) = self.player.class_loadouts.get(&self.player.class_id) {
            return loadout.clone();
        }
        let class_def = self.active_class();
        SkillLoadout {
            active_skills: class_def.default_active_skills,
            ultimate_skill: class_def.default_ultimate_skill,
        }
    }

    /// Reads local Windows/OS clock to determine active Time-of-Day Phase:
    /// - 06:00-11:59: Bình Minh (+20% EXP)
    /// - 12:00-13:59: Săn Kho Báu (x3 Goblin Kho Báu)
    /// - 14:00-17:59: Làn Sóng Tinh Anh (+25% quái, x2 Elite)
    /// - 18:00-05:59: Huyết Nguyệt (+50% quái, tăng tỉ lệ Legendary)
    pub fn current_time_phase() -> TimePhase {
        let hour = Local::now().hour();
        match hour {
            6..=11 => TimePhase {
                id: "dawn".to_string(),
                name: "Bình Minh".to_string(),
                bonus_desc: "+20% EXP".to_string(),
                hour,
            },
            12..=13 => TimePhase {
                id: "treasure_hunt".to_string(),
                name: "Săn Kho Báu".to_string(),
                bonus_desc: "×3 Goblin Kho Báu".to_string(),
                hour,
            },
            14..=17 => TimePhase {
                id: "elite_wave".to_string(),
                name: "Làn Sóng Tinh Anh".to_string(),
                bonus_desc: "Quái +25% • ×2 Tinh Anh".to_string(),
                hour,
            },
            _ => TimePhase {
                id: "blood_moon".to_string(),
                name: "Huyết Nguyệt".to_string(),
                bonus_desc: "Quái +50% • +Tỉ lệ Cam".to_string(),
                hour,
            },
        }
    }


    pub fn compute_entity_hitboxes(&self, window_height: f64, taskbar_height: f64) -> Vec<HitRect> {
        let ground_y = (window_height - 4.0).max(40.0);
        let hero_h = taskbar_height.clamp(38.0, 48.0);
        let hero_top = (ground_y - hero_h).max(0.0);
        let mut rects = Vec::with_capacity(1 + self.monsters.len() + self.loots.len());

        rects.push(HitRect {
            x: (self.player.x as f64 - 20.0).max(0.0),
            y: hero_top,
            width: 40.0,
            height: hero_h + 4.0,
        });

        for m in &self.monsters {
            let eff_scale = if m.is_boss {
                1.55
            } else if m.is_elite {
                1.22
            } else {
                (m.scale as f64).min(1.15)
            };
            let half_w = 20.0 * eff_scale;
            let mon_h = (36.0 * eff_scale).clamp(30.0, 56.0);
            let top = (ground_y - mon_h - (m.y_offset as f64)).max(0.0);
            rects.push(HitRect {
                x: (m.x as f64 - half_w).max(0.0),
                y: top,
                width: half_w * 2.0,
                height: mon_h + 4.0,
            });
        }

        for l in &self.loots {
            rects.push(HitRect {
                x: (l.x as f64 - 14.0).max(0.0),
                y: (ground_y - 28.0).max(0.0),
                width: 28.0,
                height: 30.0,
            });
        }

        // Right-edge glowing Portal hitbox when next campaign map is unlocked
        if self.portal_status().0 {
            let px = (self.playfield_width as f64 - 44.0).max(120.0);
            rects.push(HitRect {
                x: px - 18.0,
                y: (ground_y - 46.0).max(0.0),
                width: 36.0,
                height: 48.0,
            });
        }

        rects
    }

    pub fn active_skill_defs(&self) -> (Vec<SkillDef>, Option<SkillDef>) {
        let loadout = self.active_loadout();
        let actives: Vec<SkillDef> = loadout
            .active_skills
            .iter()
            .filter_map(|id| self.skills_map.get(id).cloned())
            .collect();
        let ult = self.skills_map.get(&loadout.ultimate_skill).cloned();
        (actives, ult)
    }

    pub fn build_pvp_profile(&self) -> crate::lan_pvp::FighterProfile {
        let stats = self.derived_stats();
        let weapon_rarity = self
            .player
            .equipment
            .weapon
            .as_ref()
            .and_then(|w| self.items_map.get(&w.item_id))
            .map(|d| d.rarity);
        crate::lan_pvp::FighterProfile::from_engine(
            &self.player.name,
            &self.player.class_id,
            self.player.advanced_class.clone(),
            self.player.level,
            self.player.rebirth_count,
            &stats,
            weapon_rarity,
            self.player.equipped_wing_id,
        )
    }

    pub fn apply_pvp_match_result(&mut self, won: bool) {
        if won {
            self.player.pvp_record.wins += 1;
            let gold = 180 + (self.player.level as u64) * 35;
            let honor = 25u32;
            self.player.gold = self.player.gold.saturating_add(gold);
            self.player.pvp_honor = self.player.pvp_honor.saturating_add(honor);
            self.player.dungeon.dungeon_keys =
                (self.player.dungeon.dungeon_keys + 1).min(self.player.dungeon.max_dungeon_keys);
            self.pending_events.push(CombatEvent::QuestBanner {
                x: self.player.x,
                label: format!("🏆 THẮNG PVP LAN! +{gold}🪙 +{honor}🏅 +1🔑"),
                color: "#facc15".to_string(),
            });
        } else {
            self.player.pvp_record.losses += 1;
            let gold = 60 + (self.player.level as u64) * 12;
            let honor = 10u32;
            self.player.gold = self.player.gold.saturating_add(gold);
            self.player.pvp_honor = self.player.pvp_honor.saturating_add(honor);
        }
        self.check_and_unlock_titles();
        self.bump_revision();
    }

    pub fn take_delta_packet(&mut self, last_emitted_rev: u64) -> GameTickPacket {
        let events = std::mem::take(&mut self.pending_events);
        let (portal_active, portal_target_zone_name) = self.portal_status();
        let delta = GameTickDelta {
            state_revision: self.state_revision,
            player_x: self.player.x,
            player_facing: self.player.facing,
            player_anim_state: self.player.anim_state,
            current_hp: self.player.current_hp,
            exp: self.player.exp,
            gold: self.player.gold,
            rage: self.player.rage,
            ultimate_cooldown_ms: self.player.ultimate_cooldown_ms,
            respawn_remaining_ms: self.player.respawn_remaining_ms,
            atk_buff_remaining_ms: self.player.consumables.atk_buff_remaining_ms,
            luck_buff_remaining_ms: self.player.consumables.luck_buff_remaining_ms,
            potion_cooldown_ms: self.player.consumables.potion_cooldown_ms,
            total_kills: self.player.total_kills,
            total_clicks: self.player.total_clicks,
            monsters: self.monsters.clone(),
            summons: self.summons.clone(),
            loots: self.loots.clone(),
            ground_traps: self.ground_traps.clone(),
            skill_cooldowns: self.skill_cooldowns.clone(),
            threat_level: self.threat_level,
            threat_next_ms: self.threat_timer_ms,
            boss_spawn_remaining_ms: self.boss_spawn_remaining_ms,
            shop_refresh_remaining_ms: self.shop_refresh_remaining_ms,
            events,
            paused: self.paused,
            playfield_width: self.playfield_width,
            hero_hit_flash_ms: self.hero_hit_flash_ms,
            active_dungeon: self.active_dungeon.clone(),
            portal_active,
            portal_target_zone_name,
            lan_pvp: self.lan_pvp_cache.clone(),
            pet_x: self.pet_x,
            pet_facing: self.pet_facing,
            pomodoro_active: self.player.pomodoro.active,
            pomodoro_remaining_ms: self.player.pomodoro.remaining_ms,
        };
        let full_snapshot = if self.state_revision != last_emitted_rev {
            Some(self.peek_snapshot())
        } else {
            None
        };
        GameTickPacket {
            delta,
            full_snapshot,
        }
    }

    pub fn take_snapshot(&mut self) -> GameSnapshot {
        let events = std::mem::take(&mut self.pending_events);
        let (portal_active, portal_target_zone_name) = self.portal_status();
        GameSnapshot {
            player: self.player.clone(),
            derived_stats: self.derived_stats(),
            active_zone_id: self.active_zone_id.clone(),
            monsters: self.monsters.clone(),
            summons: self.summons.clone(),
            loots: self.loots.clone(),
            ground_traps: self.ground_traps.clone(),
            skill_cooldowns: self.skill_cooldowns.clone(),
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
            shop: self.build_shop_state(),
            threat_level: self.threat_level,
            threat_next_ms: self.threat_timer_ms,
            time_phase: Self::current_time_phase(),
            boss_spawn_remaining_ms: self.boss_spawn_remaining_ms,
            inventory_expand_cost: self.inventory_expand_cost(),
            events,
            paused: self.paused,
            playfield_width: self.playfield_width,
            hero_hit_flash_ms: self.hero_hit_flash_ms,
            state_revision: self.state_revision,
            active_dungeon: self.active_dungeon.clone(),
            portal_active,
            portal_target_zone_name,
            lan_pvp: self.lan_pvp_cache.clone(),
            pet_x: self.pet_x,
            pet_facing: self.pet_facing,
            pending_offline_reward: self.pending_offline_reward.clone(),
        }
    }

    pub fn peek_snapshot(&self) -> GameSnapshot {
        let (portal_active, portal_target_zone_name) = self.portal_status();
        GameSnapshot {
            player: self.player.clone(),
            derived_stats: self.derived_stats(),
            active_zone_id: self.active_zone_id.clone(),
            monsters: self.monsters.clone(),
            summons: self.summons.clone(),
            loots: self.loots.clone(),
            ground_traps: self.ground_traps.clone(),
            skill_cooldowns: self.skill_cooldowns.clone(),
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
            shop: self.build_shop_state(),
            threat_level: self.threat_level,
            threat_next_ms: self.threat_timer_ms,
            time_phase: Self::current_time_phase(),
            boss_spawn_remaining_ms: self.boss_spawn_remaining_ms,
            inventory_expand_cost: self.inventory_expand_cost(),
            events: Vec::new(),
            paused: self.paused,
            playfield_width: self.playfield_width,
            hero_hit_flash_ms: self.hero_hit_flash_ms,
            state_revision: self.state_revision,
            active_dungeon: self.active_dungeon.clone(),
            portal_active,
            portal_target_zone_name,
            lan_pvp: self.lan_pvp_cache.clone(),
            pet_x: self.pet_x,
            pet_facing: self.pet_facing,
            pending_offline_reward: self.pending_offline_reward.clone(),
        }
    }
}
