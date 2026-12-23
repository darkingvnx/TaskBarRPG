use chrono::{Local, Timelike};
use rand::Rng;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use crate::models::{
    AffixKind, BountyKind, BountyQuest, BountyRewardKind, ClassDef, CombatEvent, DerivedStats,
    DroppedLoot, EliteTrait, EnvironmentSettings, EquipSlot, Facing, GameCatalog, GameSnapshot,
    GroundTrap, HeroAnimState, HitRect, InventoryItem, ItemAffix, ItemDef, ItemRarity, LootKind,
    MonsterBehavior, MonsterDef, MonsterInstance, MonsterSkillDef, MonsterSkillKind, MonsterState,
    PlayerState, SaveData, SetBonusStatus, ShopOffer, ShopState, SkillDef, SkillLoadout,
    SummonInstance, TalentBranch, TimePhase, VfxSettings, WeaponPassive, WeaponType, ZoneDef,
};

const EMBEDDED_ZONES_JSON: &str = include_str!("../../assets/data/zones.json");
const EMBEDDED_MONSTERS_JSON: &str = include_str!("../../assets/data/monsters.json");
const EMBEDDED_ITEMS_JSON: &str = include_str!("../../assets/data/items.json");
const EMBEDDED_CLASSES_JSON: &str = include_str!("../../assets/data/classes.json");
const EMBEDDED_SKILLS_JSON: &str = include_str!("../../assets/data/skills.json");
const EMBEDDED_MONSTER_SKILLS_JSON: &str = include_str!("../../assets/data/monster_skills.json");

const SAVE_VERSION: u32 = 5;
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
const MAX_TALENT_LEVEL: u8 = 20;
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
    skills_map: HashMap<String, SkillDef>,
    monster_skills_map: HashMap<String, MonsterSkillDef>,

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

    pub pending_events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,

    hero_attack_cd_ms: u32,
    hero_attack_anim_ms: u32,
    hero_hit_flash_ms: u32,
    hero_regen_accum_ms: u32,
    in_combat_ms: u32,
    skill_gcd_ms: u32,
    skill_rotation_idx: usize,
    patrol_target_x: f32,
    spawn_timer_ms: u32,
    next_entity_uid: u64,
    next_item_seq: u64,
    next_offer_seq: u64,
    next_bounty_seq: u64,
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
        let classes_map: HashMap<String, ClassDef> = catalog
            .classes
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
            skills_map,
            monster_skills_map,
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
            pending_events: Vec::new(),
            paused: false,
            playfield_width: 1920.0,
            hero_attack_cd_ms: 0,
            hero_attack_anim_ms: 0,
            hero_hit_flash_ms: 0,
            hero_regen_accum_ms: 0,
            in_combat_ms: 0,
            skill_gcd_ms: 400,
            skill_rotation_idx: 0,
            patrol_target_x: 520.0,
            spawn_timer_ms: 800,
            next_entity_uid: 1,
            next_item_seq: 1,
            next_offer_seq: 1,
            next_bounty_seq: 1,
        };

        if !engine.load_from_disk() {
            if engine.items_map.contains_key("wooden_sword") {
                let starter = engine.create_inventory_item("wooden_sword");
                engine.player.equipment.weapon = Some(starter);
            }
            if engine.items_map.contains_key("cloth_tunic") {
                let tunic = engine.create_inventory_item("cloth_tunic");
                engine.player.inventory.push(tunic);
            }
            engine.ensure_all_class_loadouts();
            engine.ensure_bounties();
            let stats = engine.derived_stats();
            engine.player.current_hp = stats.max_hp;
        } else {
            engine.ensure_all_class_loadouts();
            engine.ensure_bounties();
        }

        engine.roll_shop_offers();
        engine.spawn_monster();
        engine.spawn_monster();
        engine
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
        let skills_str =
            Self::read_data_file("skills.json").unwrap_or_else(|| EMBEDDED_SKILLS_JSON.to_string());
        let monster_skills_str = Self::read_data_file("monster_skills.json")
            .unwrap_or_else(|| EMBEDDED_MONSTER_SKILLS_JSON.to_string());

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
        let skills: Vec<SkillDef> = serde_json::from_str(&skills_str).unwrap_or_else(|_| {
            serde_json::from_str(EMBEDDED_SKILLS_JSON).expect("valid embedded skills.json")
        });
        let monster_skills: Vec<MonsterSkillDef> = serde_json::from_str(&monster_skills_str)
            .unwrap_or_else(|_| {
                serde_json::from_str(EMBEDDED_MONSTER_SKILLS_JSON)
                    .expect("valid embedded monster_skills.json")
            });

        GameCatalog {
            zones,
            monsters,
            items,
            classes,
            skills,
            monster_skills,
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
            next_bounty_seq: self.next_bounty_seq,
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
            shop_level: self.shop_level,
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
        // Keep exponential curve synchronized with current level
        self.player.exp_to_next = Self::exp_curve(self.player.level);

        self.ensure_all_class_loadouts();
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
        true
    }

    pub fn set_playfield_width(&mut self, width: f32) {
        self.playfield_width = width.max(360.0);
        let max_x = (self.playfield_width - 48.0).max(120.0);
        self.player.x = self.player.x.clamp(48.0, max_x);
        for m in &mut self.monsters {
            m.x = m.x.clamp(48.0, max_x);
        }
        for s in &mut self.summons {
            s.x = s.x.clamp(48.0, max_x);
        }
        for l in &mut self.loots {
            l.x = l.x.clamp(48.0, max_x);
        }
    }

    fn enhance_stat_multiplier(enhance_level: u8) -> f32 {
        let lv = enhance_level.min(MAX_ENHANCE_LEVEL);
        if lv <= 10 {
            1.0 + 0.10 * (lv as f32)
        } else {
            2.0 + 0.12 * ((lv - 10) as f32)
        }
    }

    pub fn derived_stats(&self) -> DerivedStats {
        let class_def = self.active_class();

        let mut raw_max_hp = self.player.base_max_hp;
        let mut raw_atk = self.player.base_atk;
        let mut raw_def = self.player.base_def;
        let mut crit_rate = self.player.base_crit_rate + class_def.crit_rate_bonus;
        let mut crit_damage = self.player.base_crit_damage;
        let mut lifesteal = 0.0_f32;
        let mut atk_speed_bonus = 0.0_f32;
        let mut gold_find = 0.0_f32;
        let mut magic_find = (self.threat_level as f32) * 0.10;
        let mut cdr = 0.0_f32;
        let mut range_bonus = 0.0_f32;
        let mut armor_pen = 0.0_f32;
        let mut ult_damage_mult = 1.0_f32;
        let mut summon_hp_mult = 1.0_f32;
        let mut summon_speed_mult = 1.0_f32;
        let mut summon_atk_mult = 1.0_f32;

        let mut set_counts: HashMap<String, u8> = HashMap::new();

        for inv in self.player.equipment.iter() {
            if let Some(item_def) = self.items_map.get(&inv.item_id) {
                let enh_mult = Self::enhance_stat_multiplier(inv.enhance_level);
                raw_max_hp += ((item_def.hp_bonus as f32) * enh_mult).round() as i32;
                raw_atk += ((item_def.atk_bonus as f32) * enh_mult).round() as i32;
                raw_def += ((item_def.def_bonus as f32) * enh_mult).round() as i32;
                crit_rate += item_def.crit_rate_bonus * enh_mult;
                if let Some(ref sid) = item_def.set_id {
                    *set_counts.entry(sid.clone()).or_insert(0) += 1;
                }
            }
            for af in &inv.affixes {
                match af.kind {
                    AffixKind::Lifesteal => lifesteal += af.value,
                    AffixKind::AttackSpeed => atk_speed_bonus += af.value,
                    AffixKind::GoldFind => gold_find += af.value,
                    AffixKind::CritRate => crit_rate += af.value,
                    AffixKind::CooldownReduction => cdr += af.value,
                    AffixKind::MagicFind => magic_find += af.value,
                }
            }
        }

        // Weapon-Class compatibility, WeaponType specialization & Class Resonance (+15% vs -65% DMG penalty)
        let mut weapon_compatible = true;
        let mut weapon_warning: Option<String> = None;
        let mut weapon_resonance: Option<String> = None;
        let mut equipped_weapon_type: Option<WeaponType> = None;
        let mut equipped_weapon_passive: Option<WeaponPassive> = None;
        let mut equipped_weapon_enhance: u8 = 0;

        let mut weapon_atk_mult = 1.0_f32;
        let mut weapon_def_mult = 1.0_f32;
        let mut weapon_hp_mult = 1.0_f32;

        if let Some(ref w_inv) = self.player.equipment.weapon {
            equipped_weapon_passive = w_inv.weapon_passive;
            equipped_weapon_enhance = w_inv.enhance_level;
            if let Some(w_def) = self.items_map.get(&w_inv.item_id) {
                equipped_weapon_type = w_def.weapon_type;
                if let Some(wtype) = w_def.weapon_type {
                    if wtype.owner_class() == self.player.class_id {
                        weapon_compatible = true;
                        // Specialized weapon_type identity
                        match wtype {
                            WeaponType::Sword => {
                                weapon_atk_mult *= 1.05;
                                weapon_def_mult *= 1.08;
                            }
                            WeaponType::Greatsword => {
                                weapon_atk_mult *= 1.22;
                                atk_speed_bonus -= 0.14;
                            }
                            WeaponType::Spear => {
                                range_bonus += 24.0;
                                armor_pen += 0.22;
                            }
                            WeaponType::Longbow => {
                                range_bonus += 28.0;
                                crit_rate += 0.10;
                            }
                            WeaponType::Crossbow => {
                                weapon_atk_mult *= 1.16;
                                armor_pen += 0.20;
                            }
                            WeaponType::TwinBow => {
                                atk_speed_bonus += 0.24;
                                weapon_atk_mult *= 0.95;
                            }
                            WeaponType::Staff => {
                                weapon_atk_mult *= 1.14;
                            }
                            WeaponType::Wand => {
                                atk_speed_bonus += 0.16;
                                cdr += 0.10;
                            }
                            WeaponType::Grimoire => {
                                ult_damage_mult += 0.35;
                            }
                            WeaponType::Dagger => {
                                crit_rate += 0.10;
                                atk_speed_bonus += 0.15;
                            }
                            WeaponType::TwinBlades => {
                                atk_speed_bonus += 0.22;
                                lifesteal += 0.04;
                            }
                            WeaponType::Katana => {
                                weapon_atk_mult *= 1.12;
                                crit_damage += 0.15;
                            }
                            WeaponType::Scepter => {
                                summon_hp_mult += 0.35;
                                weapon_hp_mult *= 1.10;
                            }
                            WeaponType::SpiritBell => {
                                summon_speed_mult += 0.30;
                                atk_speed_bonus += 0.08;
                            }
                            WeaponType::AncientTome => {
                                summon_atk_mult += 0.22;
                                weapon_atk_mult *= 1.10;
                            }
                        }

                        // +15% Class Resonance reward for matching class weapon
                        let res_text = match self.player.class_id.as_str() {
                            "knight" => {
                                weapon_atk_mult *= 1.15;
                                weapon_def_mult *= 1.15;
                                "Cộng hưởng Hiệp Sĩ (+15% ATK & DEF)"
                            }
                            "archer" => {
                                crit_rate += 0.08;
                                atk_speed_bonus += 0.15;
                                "Cộng hưởng Cung Thủ (+15% Tốc bắn & +8% Crit)"
                            }
                            "mage" => {
                                weapon_atk_mult *= 1.15;
                                cdr += 0.06;
                                "Cộng hưởng Pháp Sư (+15% Sát thương phép)"
                            }
                            "assassin" => {
                                weapon_atk_mult *= 1.15;
                                crit_damage += 0.15;
                                "Cộng hưởng Sát Thủ (+15% ATK & +15% Crit DMG)"
                            }
                            "summoner" => {
                                summon_atk_mult += 0.15;
                                summon_hp_mult += 0.15;
                                weapon_atk_mult *= 1.15;
                                "Cộng hưởng Triệu Hồi (+15% Sức mạnh Đệ tử)"
                            }
                            _ => "Cộng hưởng Hệ phái (+15%)",
                        };
                        weapon_resonance = Some(format!("{} • {}", wtype.label(), res_text));
                    } else {
                        // Wrong class weapon penalty: -65% actual damage & disables resonance!
                        weapon_compatible = false;
                        weapon_atk_mult *= 0.35;
                        weapon_warning = Some(
                            "⚠️ Vũ khí không phù hợp hệ phái (-65% Sát thương)".to_string(),
                        );
                    }
                }
            }
        }

        // 3 Equipment Sets (2-piece & 4-piece bonuses)
        let mut active_sets: Vec<SetBonusStatus> = Vec::new();
        let mut set_atk_mult = 1.0_f32;
        let mut set_hp_mult = 1.0_f32;
        let mut set_def_mult = 1.0_f32;

        let set_specs = [
            ("warlord", "Chiến Thần"),
            ("shadow", "Sát Ảnh"),
            ("fortune", "Hoàng Kim"),
        ];
        for (sid, sname) in set_specs {
            let cnt = *set_counts.get(sid).unwrap_or(&0);
            if cnt == 0 {
                continue;
            }
            let b2 = cnt >= 2;
            let b4 = cnt >= 4;
            let summary = match sid {
                "warlord" => {
                    if b4 {
                        set_atk_mult *= 1.25;
                        set_hp_mult *= 1.15;
                        set_def_mult *= 1.20;
                        crit_damage += 0.15;
                        "2m: +15% ATK/HP • 4m: +25% ATK, +20% DEF, +15% CritDMG"
                    } else if b2 {
                        set_atk_mult *= 1.15;
                        set_hp_mult *= 1.15;
                        "2m: +15% ATK & +15% HP (4m: +25% ATK/+20% DEF)"
                    } else {
                        "2m: +15% ATK/HP • 4m: +25% ATK/+20% DEF"
                    }
                }
                "shadow" => {
                    if b4 {
                        crit_rate += 0.20;
                        atk_speed_bonus += 0.25;
                        lifesteal += 0.08;
                        "2m: +12% Crit/+15% Tốc • 4m: +20% Crit, +25% Tốc, +8% Hút máu"
                    } else if b2 {
                        crit_rate += 0.12;
                        atk_speed_bonus += 0.15;
                        "2m: +12% Crit & +15% Tốc đánh (4m: +20% Crit/+8% Hút máu)"
                    } else {
                        "2m: +12% Crit/+15% Tốc • 4m: +20% Crit/+8% Hút máu"
                    }
                }
                _ => {
                    if b4 {
                        gold_find += 0.75;
                        magic_find += 0.55;
                        cdr += 0.15;
                        "2m: +35% Vàng/+25% MF • 4m: +75% Vàng, +55% MF, +15% CDR"
                    } else if b2 {
                        gold_find += 0.35;
                        magic_find += 0.25;
                        "2m: +35% Vàng & +25% Magic Find (4m: +75% Vàng/+15% CDR)"
                    } else {
                        "2m: +35% Vàng/+25% MF • 4m: +75% Vàng/+55% MF"
                    }
                }
            };
            active_sets.push(SetBonusStatus {
                set_id: sid.to_string(),
                name: sname.to_string(),
                count: cnt,
                bonus_2_active: b2,
                bonus_4_active: b4,
                summary: summary.to_string(),
            });
        }

        // 4 Passive Talent Branches
        let t = &self.player.talents;
        let talent_atk_mult = 1.0 + 0.06 * (t.might as f32);
        crit_rate += 0.015 * (t.might as f32);
        let talent_hp_mult = 1.0 + 0.08 * (t.vitality as f32);
        let talent_def_mult = 1.0 + 0.06 * (t.vitality as f32);
        gold_find += 0.10 * (t.fortune as f32);
        magic_find += 0.08 * (t.fortune as f32);
        atk_speed_bonus += 0.04 * (t.agility as f32);
        cdr += 0.02 * (t.agility as f32);

        // Elixir Buffs (5 min ATK +25% & Luck +30% Magic Find)
        let atk_elixir_active =
            self.player.consumables.atk_buff_remaining_ms > 0 || self.player.buff_remaining_ms > 0;
        let buff_atk_mult = if atk_elixir_active { 1.25 } else { 1.0 };
        if self.player.consumables.luck_buff_remaining_ms > 0 {
            magic_find += 0.30;
        }

        let max_hp = ((raw_max_hp as f32)
            * class_def.hp_mult
            * weapon_hp_mult
            * set_hp_mult
            * talent_hp_mult)
            .round() as i32;
        let atk = ((raw_atk as f32)
            * class_def.atk_mult
            * weapon_atk_mult
            * set_atk_mult
            * talent_atk_mult
            * buff_atk_mult)
            .round() as i32;
        let def = ((raw_def as f32)
            * class_def.def_mult
            * weapon_def_mult
            * set_def_mult
            * talent_def_mult)
            .round() as i32;

        DerivedStats {
            max_hp: max_hp.max(20),
            atk: atk.max(1),
            def: def.max(0),
            crit_rate: crit_rate.clamp(0.05, 0.95),
            crit_damage: crit_damage.clamp(1.5, 3.5),
            speed: (class_def.speed_mult * (1.0 + atk_speed_bonus)).clamp(0.65, 2.8),
            attack_range: (class_def.attack_range + range_bonus).clamp(36.0, 220.0),
            lifesteal: lifesteal.clamp(0.0, 0.30),
            gold_find: gold_find.clamp(0.0, 3.5),
            magic_find: magic_find.clamp(0.0, 3.5),
            cdr: cdr.clamp(0.0, 0.50),
            weapon_compatible,
            weapon_warning,
            weapon_resonance,
            equipped_weapon_type,
            equipped_weapon_passive,
            equipped_weapon_enhance,
            active_sets,
            ult_damage_mult,
            summon_hp_mult,
            summon_speed_mult,
            summon_atk_mult,
            armor_pen: armor_pen.clamp(0.0, 0.50),
        }
    }

    fn create_inventory_item(&mut self, item_id: &str) -> InventoryItem {
        let seq = self.next_item_seq;
        self.next_item_seq += 1;
        let (rarity, is_weapon, weapon_type) = self
            .items_map
            .get(item_id)
            .map(|d| (d.rarity, d.slot == EquipSlot::Weapon, d.weapon_type))
            .unwrap_or((ItemRarity::Common, false, None));
        let affixes = Self::roll_affixes(rarity);
        let weapon_passive = if is_weapon
            && matches!(
                rarity,
                ItemRarity::Rare | ItemRarity::Epic | ItemRarity::Legendary
            ) {
            Some(Self::roll_weapon_passive(weapon_type))
        } else {
            None
        };
        InventoryItem {
            instance_id: format!("itm_{seq}"),
            item_id: item_id.to_string(),
            enhance_level: 0,
            affixes,
            weapon_passive,
            locked: false,
        }
    }

    fn roll_weapon_passive(weapon_type: Option<WeaponType>) -> WeaponPassive {
        let mut rng = rand::thread_rng();
        // Signature bias on iconic weapons while still offering variety
        if rng.gen::<f32>() < 0.38 {
            match weapon_type {
                Some(WeaponType::Katana) => return WeaponPassive::BleedSlash,
                Some(WeaponType::Spear | WeaponType::Crossbow) => return WeaponPassive::ArmorBreak,
                Some(WeaponType::Staff | WeaponType::Wand) => return WeaponPassive::ChainLightning,
                Some(WeaponType::Dagger) => return WeaponPassive::VenomEdge,
                Some(WeaponType::Longbow) => return WeaponPassive::FrostStrike,
                Some(WeaponType::TwinBlades) => return WeaponPassive::BloodCrit,
                _ => {}
            }
        }
        let all = [
            WeaponPassive::FrostStrike,
            WeaponPassive::VenomEdge,
            WeaponPassive::ChainLightning,
            WeaponPassive::BloodCrit,
            WeaponPassive::ArmorBreak,
            WeaponPassive::BleedSlash,
        ];
        all[rng.gen_range(0..all.len())]
    }

    /// Rare -> 1 random affix, Epic -> 2 random affixes, Legendary -> 3 random affixes.
    fn roll_affixes(rarity: ItemRarity) -> Vec<ItemAffix> {
        let count = match rarity {
            ItemRarity::Common | ItemRarity::Uncommon => 0,
            ItemRarity::Rare => 1,
            ItemRarity::Epic => 2,
            ItemRarity::Legendary => 3,
        };
        if count == 0 {
            return Vec::new();
        }
        let tier_scale = match rarity {
            ItemRarity::Rare => 1.0,
            ItemRarity::Epic => 1.45,
            ItemRarity::Legendary => 2.0,
            _ => 1.0,
        };

        let mut pool = vec![
            AffixKind::Lifesteal,
            AffixKind::AttackSpeed,
            AffixKind::GoldFind,
            AffixKind::CritRate,
            AffixKind::CooldownReduction,
            AffixKind::MagicFind,
        ];
        let mut rng = rand::thread_rng();
        let mut out = Vec::with_capacity(count);
        for _ in 0..count {
            if pool.is_empty() {
                break;
            }
            let idx = rng.gen_range(0..pool.len());
            let kind = pool.swap_remove(idx);
            let raw: f32 = match kind {
                AffixKind::Lifesteal => rng.gen_range(0.012..=0.028) * tier_scale,
                AffixKind::AttackSpeed => rng.gen_range(0.03..=0.075) * tier_scale,
                AffixKind::GoldFind => rng.gen_range(0.05..=0.12) * tier_scale,
                AffixKind::CritRate => rng.gen_range(0.015..=0.04) * tier_scale,
                AffixKind::CooldownReduction => rng.gen_range(0.025..=0.065) * tier_scale,
                AffixKind::MagicFind => rng.gen_range(0.04..=0.09) * tier_scale,
            };
            // Round to 3 decimal places for crisp UI percentage display
            let value = (raw * 1000.0).round() / 1000.0;
            out.push(ItemAffix { kind, value });
        }
        out
    }

    fn alloc_uid(&mut self) -> u64 {
        let uid = self.next_entity_uid;
        self.next_entity_uid += 1;
        uid
    }

    pub fn sell_bonus_multiplier(&self) -> f32 {
        1.0 + 0.05 * ((self.shop_level.saturating_sub(1)) as f32)
    }

    /// v3.4 Economy Rebalance: Common & Uncommon sell value reduced by 30% so Gold stays meaningful.
    pub fn item_sell_price(&self, item: &InventoryItem) -> u64 {
        let (base, rarity) = self
            .items_map
            .get(&item.item_id)
            .map(|d| (d.sell_value, d.rarity))
            .unwrap_or((10, ItemRarity::Common));
        let rarity_mult = match rarity {
            ItemRarity::Common | ItemRarity::Uncommon => 0.70,
            _ => 1.0,
        };
        let enh_bonus = 1.0 + 0.15 * (item.enhance_level as f32);
        ((base as f32) * rarity_mult * enh_bonus * self.sell_bonus_multiplier())
            .round()
            .max(1.0) as u64
    }

    pub fn enhance_success_rate(next_level: u8) -> f32 {
        match next_level {
            0..=10 => 1.0,
            11 => 0.80,
            12 => 0.65,
            13 => 0.50,
            14 => 0.38,
            _ => 0.28,
        }
    }

    pub fn enhance_cost(&self, item: &InventoryItem) -> Option<u64> {
        if item.enhance_level >= MAX_ENHANCE_LEVEL {
            return None;
        }
        let rarity_base = match self
            .items_map
            .get(&item.item_id)
            .map(|d| d.rarity)
            .unwrap_or(ItemRarity::Common)
        {
            ItemRarity::Common => 32.0,
            ItemRarity::Uncommon => 65.0,
            ItemRarity::Rare => 130.0,
            ItemRarity::Epic => 260.0,
            ItemRarity::Legendary => 480.0,
        };
        let next = (item.enhance_level as f64) + 1.0;
        let high_tier_mult = if next > 10.0 {
            1.0 + (next - 10.0) * 0.35
        } else {
            1.0
        };
        Some((rarity_base * next.powf(1.55) * high_tier_mult).round() as u64)
    }

    pub fn reforge_cost(&self, item: &InventoryItem) -> Option<u64> {
        let def = self.items_map.get(&item.item_id)?;
        let base = match def.rarity {
            ItemRarity::Common | ItemRarity::Uncommon => return None,
            ItemRarity::Rare => 90,
            ItemRarity::Epic => 220,
            ItemRarity::Legendary => 460,
        };
        Some(base + (def.tier as u64) * 35)
    }

    pub fn inventory_expand_cost(&self) -> Option<u64> {
        if self.player.inventory_capacity >= MAX_INV_CAPACITY {
            return None;
        }
        let steps = (self.player.inventory_capacity.saturating_sub(DEFAULT_INV_CAPACITY))
            / INV_EXPAND_STEP;
        Some((150.0 * 1.55_f64.powi(steps as i32)).round() as u64)
    }

    pub fn shop_upgrade_cost(&self) -> Option<u64> {
        if self.shop_level >= MAX_SHOP_LEVEL {
            return None;
        }
        Some((260.0 * 1.68_f64.powi((self.shop_level - 1) as i32)).round() as u64)
    }

    pub fn shop_refresh_cost(&self) -> u64 {
        35 + (self.shop_level as u64) * 20
    }

    pub fn shop_small_potion_cost(&self) -> u64 {
        28 + (self.player.level as u64) * 7
    }

    pub fn shop_large_potion_cost(&self) -> u64 {
        65 + (self.player.level as u64) * 14
    }

    pub fn shop_potion_cost(&self) -> u64 {
        self.shop_small_potion_cost()
    }

    pub fn shop_buff_cost(&self) -> u64 {
        115 + (self.player.level as u64) * 24
    }

    pub fn shop_luck_buff_cost(&self) -> u64 {
        130 + (self.player.level as u64) * 26
    }

    pub fn shop_mystery_box_cost(&self) -> u64 {
        160 + (self.shop_level as u64) * 65 + (self.player.level as u64) * 18
    }

    fn shop_slot_count(&self) -> usize {
        match self.shop_level {
            1..=3 => 4,
            4..=6 => 5,
            _ => 6,
        }
    }

    fn roll_shop_rarity(&self) -> ItemRarity {
        let lv = (self.shop_level.saturating_sub(1)) as f32; // 0..=9
        let leg = (0.4 + lv * 1.05).min(10.0);
        let epic = (2.5 + lv * 2.5).min(25.0);
        let rare = (11.0 + lv * 3.2).min(38.0);
        let uncommon = (32.0 - lv * 0.8).max(20.0);
        let common = (100.0 - leg - epic - rare - uncommon).max(5.0);

        let total = common + uncommon + rare + epic + leg;
        let mut roll = rand::thread_rng().gen_range(0.0..total);
        if roll < leg {
            return ItemRarity::Legendary;
        }
        roll -= leg;
        if roll < epic {
            return ItemRarity::Epic;
        }
        roll -= epic;
        if roll < rare {
            return ItemRarity::Rare;
        }
        roll -= rare;
        if roll < uncommon {
            return ItemRarity::Uncommon;
        }
        ItemRarity::Common
    }

    fn pick_item_id_for_rarity_filtered(
        &self,
        rarity: ItemRarity,
        prefer_class: Option<&str>,
    ) -> Option<String> {
        let mut rng = rand::thread_rng();
        let all_rarity: Vec<&ItemDef> = self
            .catalog
            .items
            .iter()
            .filter(|i| i.rarity == rarity)
            .collect();
        if all_rarity.is_empty() {
            return self.catalog.items.first().map(|i| i.id.clone());
        }

        if let Some(cls) = prefer_class {
            let cls_matching: Vec<&ItemDef> = all_rarity
                .iter()
                .copied()
                .filter(|i| i.class_req.as_deref() == Some(cls) || i.class_req.is_none())
                .collect();
            if !cls_matching.is_empty() {
                return Some(cls_matching[rng.gen_range(0..cls_matching.len())].id.clone());
            }
        }

        Some(all_rarity[rng.gen_range(0..all_rarity.len())].id.clone())
    }

    fn pick_item_id_for_rarity(&self, rarity: ItemRarity) -> Option<String> {
        let mut rng = rand::thread_rng();
        // 55% chance to bias loot drops toward player's current class (still drops other classes too!)
        let prefer = if rng.gen::<f32>() < 0.55 {
            Some(self.player.class_id.as_str())
        } else {
            None
        };
        self.pick_item_id_for_rarity_filtered(rarity, prefer)
    }

    pub fn roll_shop_offers(&mut self) {
        let count = self.shop_slot_count();
        let mut offers = Vec::with_capacity(count);
        for _ in 0..count {
            let rarity = self.roll_shop_rarity();
            let Some(item_id) = self.pick_item_id_for_rarity(rarity) else {
                continue;
            };
            let item = self.create_inventory_item(&item_id);
            let price = self
                .items_map
                .get(&item_id)
                .map(|d| d.buy_value)
                .unwrap_or(50);
            let oid = format!("off_{}", self.next_offer_seq);
            self.next_offer_seq += 1;
            offers.push(ShopOffer {
                offer_id: oid,
                item,
                price,
                sold: false,
            });
        }
        self.shop_offers = offers;
        self.shop_refresh_remaining_ms = SHOP_REFRESH_INTERVAL_MS;
    }

    pub fn build_shop_state(&self) -> ShopState {
        ShopState {
            level: self.shop_level,
            max_level: MAX_SHOP_LEVEL,
            offers: self.shop_offers.clone(),
            refresh_remaining_ms: self.shop_refresh_remaining_ms,
            refresh_cost: self.shop_refresh_cost(),
            upgrade_cost: self.shop_upgrade_cost(),
            sell_bonus_pct: ((self.shop_level.saturating_sub(1)) as f32) * 5.0,
            potion_cost: self.shop_potion_cost(),
            small_potion_cost: self.shop_small_potion_cost(),
            large_potion_cost: self.shop_large_potion_cost(),
            buff_cost: self.shop_buff_cost(),
            luck_buff_cost: self.shop_luck_buff_cost(),
            mystery_box_cost: self.shop_mystery_box_cost(),
        }
    }

    // ========================================================================
    // Main Simulation Tick (30Hz)
    // ========================================================================

    pub fn tick(&mut self, dt_ms: u32) {
        if self.paused {
            return;
        }
        let dt_sec = dt_ms as f32 / 1000.0;

        self.hero_attack_cd_ms = self.hero_attack_cd_ms.saturating_sub(dt_ms);
        self.hero_attack_anim_ms = self.hero_attack_anim_ms.saturating_sub(dt_ms);
        self.hero_hit_flash_ms = self.hero_hit_flash_ms.saturating_sub(dt_ms);
        self.in_combat_ms = self.in_combat_ms.saturating_sub(dt_ms);
        self.skill_gcd_ms = self.skill_gcd_ms.saturating_sub(dt_ms);
        self.player.buff_remaining_ms = self.player.buff_remaining_ms.saturating_sub(dt_ms);
        self.player.consumables.potion_cooldown_ms = self
            .player
            .consumables
            .potion_cooldown_ms
            .saturating_sub(dt_ms);
        self.player.consumables.atk_buff_remaining_ms = self
            .player
            .consumables
            .atk_buff_remaining_ms
            .saturating_sub(dt_ms);
        self.player.consumables.luck_buff_remaining_ms = self
            .player
            .consumables
            .luck_buff_remaining_ms
            .saturating_sub(dt_ms);
        self.player.ultimate_cooldown_ms =
            self.player.ultimate_cooldown_ms.saturating_sub(dt_ms);

        for cd in self.skill_cooldowns.values_mut() {
            *cd = cd.saturating_sub(dt_ms);
        }

        // Shop 10-minute auto-refresh timer
        if self.shop_refresh_remaining_ms > dt_ms {
            self.shop_refresh_remaining_ms -= dt_ms;
        } else {
            self.roll_shop_offers();
        }

        // Real-time Threat Level timer (+1 every 5 minutes, max 10)
        if self.threat_level < MAX_THREAT_LEVEL {
            if self.threat_timer_ms > dt_ms {
                self.threat_timer_ms -= dt_ms;
            } else {
                self.threat_level = (self.threat_level + 1).min(MAX_THREAT_LEVEL);
                self.threat_timer_ms = THREAT_STEP_INTERVAL_MS;
            }
        } else {
            self.threat_timer_ms = 0;
        }

        // World Boss 15-minute auto-spawn timer
        let has_boss = self.monsters.iter().any(|m| m.is_boss);
        if !has_boss {
            if self.boss_spawn_remaining_ms > dt_ms {
                self.boss_spawn_remaining_ms -= dt_ms;
            } else {
                let _ = self.summon_world_boss();
            }
        }

        // Handle Hero 5-second Death / Respawn countdown
        if self.player.respawn_remaining_ms > 0 {
            self.player.respawn_remaining_ms =
                self.player.respawn_remaining_ms.saturating_sub(dt_ms);
            self.player.anim_state = HeroAnimState::Idle;
            if self.player.respawn_remaining_ms == 0 {
                let stats = self.derived_stats();
                self.player.current_hp = stats.max_hp;
                self.player.x = 140.0;
                self.in_combat_ms = 0;
                // Push monsters back so hero spawns in a safe pocket
                let max_x = (self.playfield_width - 48.0).max(200.0);
                for m in &mut self.monsters {
                    if (m.x - self.player.x).abs() < 150.0 {
                        m.x = (self.player.x + 220.0).min(max_x);
                    }
                }
                self.pending_events
                    .push(CombatEvent::HeroRespawned { x: self.player.x });
            }
            self.tick_loot_auto_pickup(dt_ms);
            return;
        }

        // 0. Auto-drink HP Potion when Hero drops below 35% HP (10s cooldown)
        self.try_auto_drink_potion();

        // 1. Spawn monsters
        self.tick_spawner(dt_ms);

        // 2. Hero combat & skill rotation
        self.tick_hero(dt_sec);

        // 3. Autonomous Summoner minions
        self.tick_summons(dt_ms, dt_sec);

        // 4. Monster AI (melee, ranged, flying, splitter, treasure goblin, elite, boss, casting)
        self.tick_monsters(dt_ms, dt_sec);

        // 4b. Active ground traps DoT
        self.tick_ground_traps(dt_ms);

        // 5. Loot auto-pickup
        self.tick_loot_auto_pickup(dt_ms);

        // 6. Rebalanced HP Regen: very slow in combat so players must gear up, faster out of combat
        self.hero_regen_accum_ms += dt_ms;
        if self.hero_regen_accum_ms >= 2000 {
            self.hero_regen_accum_ms = 0;
            let max_hp = self.derived_stats().max_hp;
            if self.player.current_hp < max_hp {
                let regen = if self.in_combat_ms > 0 {
                    ((max_hp as f32) * 0.008).round().max(1.0) as i32
                } else {
                    ((max_hp as f32) * 0.06).round().max(3.0) as i32
                };
                self.player.current_hp = (self.player.current_hp + regen).min(max_hp);
            }
        }
    }

    fn try_auto_drink_potion(&mut self) {
        if self.player.respawn_remaining_ms > 0 || self.player.consumables.potion_cooldown_ms > 0 {
            return;
        }
        let max_hp = self.derived_stats().max_hp;
        if max_hp <= 0 || self.player.current_hp * 100 >= max_hp * 35 {
            return;
        }
        let use_large = if self.player.current_hp * 100 <= max_hp * 20 {
            self.player.consumables.large_potions > 0
        } else {
            self.player.consumables.small_potions == 0 && self.player.consumables.large_potions > 0
        };

        if use_large && self.player.consumables.large_potions > 0 {
            self.player.consumables.large_potions -= 1;
            self.player.consumables.potion_cooldown_ms = AUTO_POTION_COOLDOWN_MS;
            let heal = ((max_hp as f32) * 0.75).round().max(45.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(max_hp);
            self.pending_events.push(CombatEvent::AutoPotion {
                heal,
                x: self.player.x,
                label: format!("🧪 Tự uống Bình Lớn (+{heal} HP)"),
            });
        } else if self.player.consumables.small_potions > 0 {
            self.player.consumables.small_potions -= 1;
            self.player.consumables.potion_cooldown_ms = AUTO_POTION_COOLDOWN_MS;
            let heal = ((max_hp as f32) * 0.40).round().max(25.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(max_hp);
            self.pending_events.push(CombatEvent::AutoPotion {
                heal,
                x: self.player.x,
                label: format!("🧪 Tự uống Bình Nhỏ (+{heal} HP)"),
            });
        }
    }

    fn tick_spawner(&mut self, dt_ms: u32) {
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return;
        };
        let non_boss_count = self.monsters.iter().filter(|m| !m.is_boss).count();
        if non_boss_count >= zone.max_monsters {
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

    fn time_phase_monster_mult(&self) -> f32 {
        match Self::current_time_phase().id.as_str() {
            "elite_wave" => 1.25,
            "blood_moon" => 1.50,
            _ => 1.0,
        }
    }

    fn spawn_monster(&mut self) {
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return;
        };
        let non_boss_count = self.monsters.iter().filter(|m| !m.is_boss).count();
        if non_boss_count >= zone.max_monsters || zone.monster_ids.is_empty() {
            return;
        }

        let phase = Self::current_time_phase();
        let mut rng = rand::thread_rng();

        // Roll Treasure Goblin spawn (base 3%, x3 = 9% during 12:00-13:59 Treasure Hunt!)
        let goblin_chance = if phase.id == "treasure_hunt" {
            0.09
        } else {
            0.03
        };
        let has_goblin = self
            .monsters
            .iter()
            .any(|m| m.behavior == MonsterBehavior::Treasure);

        if !has_goblin && rng.gen::<f32>() < goblin_chance {
            if let Some(gob) = self.monsters_map.get("treasure_goblin").cloned() {
                self.spawn_monster_from_def(gob, false, false, None);
                return;
            }
        }

        let candidates: Vec<&MonsterDef> = zone
            .monster_ids
            .iter()
            .filter_map(|id| self.monsters_map.get(id))
            .collect();
        if candidates.is_empty() {
            return;
        }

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

        // 15% Elite chance (x2 = 30% during 14:00-17:59 Elite Wave)
        let elite_chance = if phase.id == "elite_wave" { 0.30 } else { 0.15 };
        let is_elite = !chosen.is_boss && rng.gen::<f32>() < elite_chance;
        self.spawn_monster_from_def(chosen, is_elite, false, None);
    }

    pub fn summon_world_boss(&mut self) -> Result<(), String> {
        if self.monsters.iter().any(|m| m.is_boss) {
            return Err("Boss Thế Giới đang hiện diện trên Taskbar!".to_string());
        }
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return Err("Không tìm thấy khu vực hiện tại".to_string());
        };
        let Some(boss_def) = self.monsters_map.get(&zone.boss_id).cloned() else {
            return Err("Không tìm thấy dữ liệu Boss cho khu vực này".to_string());
        };
        let boss_name = boss_def.name.clone();
        let spawn_x = self.spawn_monster_from_def(boss_def, false, false, None);
        self.boss_spawn_remaining_ms = BOSS_SPAWN_INTERVAL_MS;
        self.pending_events.push(CombatEvent::BossSpawned {
            name: boss_name,
            x: spawn_x,
        });
        Ok(())
    }

    fn spawn_monster_from_def(
        &mut self,
        def: MonsterDef,
        is_elite: bool,
        is_mini_split: bool,
        forced_x: Option<f32>,
    ) -> f32 {
        let mut rng = rand::thread_rng();
        let min_x = 64.0_f32;
        let max_x = (self.playfield_width - 64.0).max(220.0);

        let spawn_x = forced_x.unwrap_or_else(|| {
            let mut sx = rng.gen_range(min_x..=max_x);
            if (sx - self.player.x).abs() < 160.0 {
                if self.player.x < self.playfield_width * 0.5 {
                    sx = (self.player.x + rng.gen_range(180.0..320.0)).min(max_x);
                } else {
                    sx = (self.player.x - rng.gen_range(180.0..320.0)).max(min_x);
                }
            }
            sx
        });

        let threat_hp = 1.0 + 0.15 * (self.threat_level as f32);
        let threat_atk = 1.0 + 0.12 * (self.threat_level as f32);
        let phase_mult = self.time_phase_monster_mult();

        let mut hp = ((def.max_hp as f32) * threat_hp * phase_mult).round() as i32;
        let mut atk = ((def.atk as f32) * threat_atk * phase_mult).round() as i32;
        let mut mdef = def.def;
        let mut speed = def.move_speed;
        let mut cd = def.attack_cooldown_ms;
        let mut scale = def.scale;
        let mut name = def.name.clone();
        let mut trait_opt = None;

        // v3.4 World Boss Power Buff: 3.5x Base HP, 2.0x Base ATK, fortified DEF!
        if def.is_boss {
            hp = ((hp as f32) * 3.5).round() as i32;
            atk = ((atk as f32) * 2.0).round() as i32;
            mdef = ((mdef as f32) * 1.65).round() as i32 + 12;
        }

        // Scale Treasure Goblin HP modestly with current zone level so it takes real hits to kill
        if def.behavior == MonsterBehavior::Treasure {
            let zone_lvl = self
                .zones_map
                .get(&self.active_zone_id)
                .map(|z| z.recommended_level)
                .unwrap_or(1);
            hp = ((def.max_hp as f32) * (1.0 + (zone_lvl as f32) * 0.45) * threat_hp).round() as i32;
        }

        if is_elite {
            scale *= 1.3;
            hp = ((hp as f32) * 1.55).round() as i32;
            atk = ((atk as f32) * 1.35).round() as i32;
            let traits = [
                EliteTrait::Armored,
                EliteTrait::Enraged,
                EliteTrait::Vampiric,
                EliteTrait::Swift,
            ];
            let tr = traits[rng.gen_range(0..traits.len())];
            trait_opt = Some(tr);
            let prefix = match tr {
                EliteTrait::Armored => {
                    hp = ((hp as f32) * 1.25).round() as i32;
                    mdef = ((mdef as f32) * 1.65).round() as i32 + 4;
                    "[Giáp Sắt]"
                }
                EliteTrait::Enraged => {
                    atk = ((atk as f32) * 1.45).round() as i32;
                    "[Cuồng Nộ]"
                }
                EliteTrait::Vampiric => "[Hút Máu]",
                EliteTrait::Swift => {
                    speed *= 1.45;
                    cd = ((cd as f32) * 0.72).round().max(520.0) as u32;
                    "[Thần Tốc]"
                }
            };
            name = format!("★ {prefix} {}", def.name);
        } else if is_mini_split {
            scale *= 0.72;
            hp = ((hp as f32) * 0.36).round().max(15.0) as i32;
            atk = ((atk as f32) * 0.65).round().max(3.0) as i32;
            speed *= 1.2;
            name = format!("{} (Nhỏ)", def.name);
        }

        let y_offset = if def.behavior == MonsterBehavior::Flying {
            18.0
        } else {
            0.0
        };
        let escape_remaining_ms = if def.behavior == MonsterBehavior::Treasure {
            Some(TREASURE_GOBLIN_ESCAPE_MS)
        } else {
            None
        };

        let uid = self.alloc_uid();
        let facing = if spawn_x >= self.player.x {
            Facing::Left
        } else {
            Facing::Right
        };

        let assigned_skills = self.assign_monster_skills(&def, is_elite, is_mini_split, trait_opt);
        let init_skill_cd = if def.is_boss {
            rng.gen_range(2600..=3800)
        } else if is_elite {
            rng.gen_range(3400..=5000)
        } else {
            rng.gen_range(5200..=8000)
        };

        self.monsters.push(MonsterInstance {
            uid,
            def_id: def.id,
            name,
            sprite_key: def.sprite_key,
            element: def.element,
            behavior: def.behavior,
            tint: def.tint,
            scale,
            y_offset,
            level: def.level,
            x: spawn_x,
            facing,
            hp: hp.max(10),
            max_hp: hp.max(10),
            shield_hp: 0,
            max_shield_hp: 0,
            atk: atk.max(1),
            def: mdef,
            move_speed: speed,
            attack_range: def.attack_range,
            attack_cooldown_ms: cd,
            cooldown_remaining_ms: cd / 2,
            hit_flash_ms: 0,
            state: if def.behavior == MonsterBehavior::Treasure {
                MonsterState::Flee
            } else {
                MonsterState::Chase
            },
            is_boss: def.is_boss,
            boss_phase: 0,
            boss_enraged: false,
            is_elite,
            elite_trait: trait_opt,
            escape_remaining_ms,
            is_mini_split,
            skills: assigned_skills,
            skill_cooldown_ms: init_skill_cd,
            casting_skill_id: None,
            casting_skill_name: None,
            casting_skill_kind: None,
            casting_color: None,
            casting_remaining_ms: 0,
            casting_total_ms: 0,
            casting_target_x: spawn_x,
            slow_ms: 0,
            poison_ms: 0,
            poison_dps: 0,
            poison_accum_ms: 0,
            bleed_ms: 0,
            bleed_stacks: 0,
            bleed_dps: 0,
            bleed_accum_ms: 0,
            armor_break_ms: 0,
        });

        spawn_x
    }

    /// Assigns tiered monster skills from `monster_skills.json`:
    /// - World Boss: 10 random skills (prioritizing biome element + guaranteed `boss_ultimate`)
    /// - Elite: 3-4 skills (biome element + EliteTrait affinity)
    /// - Normal: 1-2 skills (lightweight signature biome skill)
    fn assign_monster_skills(
        &self,
        def: &MonsterDef,
        is_elite: bool,
        is_mini_split: bool,
        trait_opt: Option<EliteTrait>,
    ) -> Vec<String> {
        if def.behavior == MonsterBehavior::Treasure || self.catalog.monster_skills.is_empty() {
            return Vec::new();
        }
        let mut rng = rand::thread_rng();
        let mut chosen: Vec<String> = Vec::new();
        let mut used: HashSet<String> = HashSet::new();

        let push_unique = |id: &str, out: &mut Vec<String>, set: &mut HashSet<String>| {
            if set.insert(id.to_string()) {
                out.push(id.to_string());
            }
        };

        let trait_str = trait_opt.map(|t| match t {
            EliteTrait::Armored => "armored",
            EliteTrait::Enraged => "enraged",
            EliteTrait::Vampiric => "vampiric",
            EliteTrait::Swift => "swift",
        });

        if def.is_boss {
            // 1. Guarantee 1 matching-element Boss Ultimate (or any Boss Ultimate)
            let mut ults: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| s.kind == MonsterSkillKind::BossUltimate && s.element == def.element)
                .collect();
            if ults.is_empty() {
                ults = self
                    .catalog
                    .monster_skills
                    .iter()
                    .filter(|s| s.kind == MonsterSkillKind::BossUltimate)
                    .collect();
            }
            if !ults.is_empty() {
                let pick = ults[rng.gen_range(0..ults.len())];
                push_unique(&pick.id, &mut chosen, &mut used);
            }

            // 2. Prioritize matching biome element skills
            let mut same_elem: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && s.element == def.element)
                .collect();
            while !same_elem.is_empty() && chosen.len() < 10 {
                let idx = rng.gen_range(0..same_elem.len());
                let sk = same_elem.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }

            // 3. Fill remaining slots up to 10 from the wider non-boss_only skill pool
            let mut others: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && !used.contains(&s.id))
                .collect();
            while !others.is_empty() && chosen.len() < 10 {
                let idx = rng.gen_range(0..others.len());
                let sk = others.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }
        } else if is_elite {
            let target_count = rng.gen_range(3..=4);

            // 1 biome-element skill first
            let elem_pool: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && s.element == def.element)
                .collect();
            if !elem_pool.is_empty() {
                let sk = elem_pool[rng.gen_range(0..elem_pool.len())];
                push_unique(&sk.id, &mut chosen, &mut used);
            }

            // 2-3 skills matching Elite trait affinity
            if let Some(t_name) = trait_str {
                let mut trait_pool: Vec<&MonsterSkillDef> = self
                    .catalog
                    .monster_skills
                    .iter()
                    .filter(|s| {
                        !s.boss_only
                            && !used.contains(&s.id)
                            && s.trait_affinity.as_deref() == Some(t_name)
                    })
                    .collect();
                while !trait_pool.is_empty() && chosen.len() < target_count {
                    let idx = rng.gen_range(0..trait_pool.len());
                    let sk = trait_pool.swap_remove(idx);
                    push_unique(&sk.id, &mut chosen, &mut used);
                }
            }

            // Fallback fill from element / general pool
            let mut fallback: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && !used.contains(&s.id))
                .collect();
            while !fallback.is_empty() && chosen.len() < target_count {
                let idx = rng.gen_range(0..fallback.len());
                let sk = fallback.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }
        } else {
            // Normal monster: 1-2 lightweight biome skills (mini-split gets 1)
            let target_count = if is_mini_split { 1 } else { rng.gen_range(1..=2) };
            let mut pool: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| {
                    !s.boss_only
                        && s.element == def.element
                        && !matches!(s.kind, MonsterSkillKind::Summon | MonsterSkillKind::BossUltimate)
                })
                .collect();
            if pool.is_empty() {
                pool = self
                    .catalog
                    .monster_skills
                    .iter()
                    .filter(|s| {
                        !s.boss_only
                            && !matches!(s.kind, MonsterSkillKind::Summon | MonsterSkillKind::BossUltimate)
                    })
                    .collect();
            }
            while !pool.is_empty() && chosen.len() < target_count {
                let idx = rng.gen_range(0..pool.len());
                let sk = pool.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }
        }

        chosen
    }

    fn tick_hero(&mut self, dt_sec: f32) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let stats = self.derived_stats();
        let move_speed = BASE_HERO_MOVE_SPEED * stats.speed;

        // Prioritize Treasure Goblin if nearby so hero actively chases it, otherwise closest monster
        let target_idx = self
            .monsters
            .iter()
            .enumerate()
            .min_by(|(_, a), (_, b)| {
                let da = (a.x - self.player.x).abs()
                    - if a.behavior == MonsterBehavior::Treasure {
                        180.0
                    } else {
                        0.0
                    };
                let db = (b.x - self.player.x).abs()
                    - if b.behavior == MonsterBehavior::Treasure {
                        180.0
                    } else {
                        0.0
                    };
                da.total_cmp(&db)
            })
            .map(|(i, _)| i);

        if let Some(idx) = target_idx {
            let target_uid = self.monsters[idx].uid;
            let target_x = self.monsters[idx].x;
            let dx = target_x - self.player.x;
            self.player.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            if self.player.rage >= 100.0
                && self.player.ultimate_cooldown_ms == 0
                && self.player.auto_ultimate
                && self.skill_gcd_ms == 0
            {
                let _ = self.cast_ultimate();
                return;
            }

            if self.skill_gcd_ms == 0 {
                if let Some(skill_id) = self.pick_ready_active_skill(dx.abs(), stats.attack_range) {
                    self.execute_skill(&skill_id, Some(target_uid), false);
                    return;
                }
            }

            if dx.abs() > stats.attack_range {
                let dir = dx.signum();
                self.player.x = (self.player.x + dir * move_speed * dt_sec).clamp(min_x, max_x);
                self.player.anim_state = if self.hero_attack_anim_ms > 0 {
                    HeroAnimState::Attack
                } else {
                    HeroAnimState::Run
                };
            } else if self.hero_attack_cd_ms == 0 {
                self.perform_hero_attack(target_uid, false);
            } else {
                self.player.anim_state = if self.hero_attack_anim_ms > 0 {
                    HeroAnimState::Attack
                } else {
                    HeroAnimState::Idle
                };
            }
        } else {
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
                    (self.player.x + dx.signum() * (move_speed * 0.65) * dt_sec)
                        .clamp(min_x, max_x);
                self.player.anim_state = HeroAnimState::Run;
            }
        }
    }

    fn pick_ready_active_skill(&mut self, target_dist: f32, class_range: f32) -> Option<String> {
        let loadout = self.active_loadout();
        let count = loadout.active_skills.len();
        if count == 0 {
            return None;
        }
        for step in 0..count {
            let idx = (self.skill_rotation_idx + step) % count;
            let skill_id = &loadout.active_skills[idx];
            let cd = self.skill_cooldowns.get(skill_id).copied().unwrap_or(0);
            if cd > 0 {
                continue;
            }
            let Some(skill_def) = self.skills_map.get(skill_id) else {
                continue;
            };
            let is_summon = skill_def.summon_kind.is_some();
            if is_summon {
                let same_kind_count = self
                    .summons
                    .iter()
                    .filter(|s| Some(s.kind.as_str()) == skill_def.summon_kind.as_deref())
                    .count();
                if self.summons.len() >= MAX_ACTIVE_SUMMONS || same_kind_count >= 2 {
                    continue;
                }
            } else {
                let cast_range = class_range.max(skill_def.aoe_radius) + 32.0;
                if target_dist > cast_range {
                    continue;
                }
            }

            self.skill_rotation_idx = (idx + 1) % count;
            return Some(skill_id.clone());
        }
        None
    }

    fn execute_skill(&mut self, skill_id: &str, target_uid: Option<u64>, is_ultimate_cast: bool) {
        let Some(skill) = self.skills_map.get(skill_id).cloned() else {
            return;
        };

        let stats = self.derived_stats();
        let caster_x = self.player.x;
        self.in_combat_ms = 5000;

        let primary_pos = target_uid
            .and_then(|uid| self.monsters.iter().position(|m| m.uid == uid))
            .or_else(|| {
                self.monsters
                    .iter()
                    .enumerate()
                    .min_by(|(_, a), (_, b)| {
                        (a.x - caster_x).abs().total_cmp(&(b.x - caster_x).abs())
                    })
                    .map(|(i, _)| i)
            });

        let target_x = primary_pos
            .map(|p| self.monsters[p].x)
            .unwrap_or_else(|| {
                let offset = if self.player.facing == Facing::Right {
                    60.0
                } else {
                    -60.0
                };
                (caster_x + offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0))
            });

        self.player.facing = if target_x >= caster_x {
            Facing::Right
        } else {
            Facing::Left
        };
        self.player.anim_state = HeroAnimState::Attack;
        self.hero_attack_anim_ms = HERO_ATTACK_ANIM_MS + if is_ultimate_cast { 140 } else { 0 };
        self.skill_gcd_ms = 680;

        if skill.id == "assassin_shadow_strike" && primary_pos.is_some() {
            let dash_offset = if target_x >= caster_x { -28.0 } else { 28.0 };
            self.player.x =
                (target_x + dash_offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0));
        }

        // v3.4 Skill Level (Lv.1..=5: +15% DMG, -5% CD per level) & Weapon-Skill Synergy (-40% if mismatched)
        let skill_lv = self
            .player
            .skill_levels
            .get(&skill.id)
            .copied()
            .unwrap_or(1)
            .clamp(1, MAX_SKILL_LEVEL);
        let lv_dmg_mult = 1.0 + 0.15 * ((skill_lv - 1) as f32);
        let lv_cd_mult = (1.0 - 0.05 * ((skill_lv - 1) as f32)).max(0.70);

        let skill_weapon_matched = if skill.preferred_weapons.is_empty() {
            true
        } else {
            stats
                .equipped_weapon_type
                .map(|wt| skill.preferred_weapons.contains(&wt))
                .unwrap_or(false)
        };
        let weapon_synergy_mult = if !stats.weapon_compatible {
            0.75 // Wrong class already took -65% ATK; also disables skill resonance
        } else if skill_weapon_matched {
            1.0
        } else {
            0.60 // -40% skill effectiveness when weapon doesn't match skill's preferred_weapons
        };
        let ult_mult = if is_ultimate_cast || skill.is_ultimate {
            stats.ult_damage_mult
        } else {
            1.0
        };
        let eff_damage_mult = skill.damage_mult * lv_dmg_mult * weapon_synergy_mult * ult_mult;
        let eff_heal_pct = skill.heal_percent * if skill_weapon_matched { 1.0 } else { 0.60 };

        // Apply cooldown scaled by SPD, Cooldown Reduction affix, and Skill Level
        if !is_ultimate_cast && skill.cooldown_ms > 0 {
            let cdr_mult = 1.0 - stats.cdr;
            let scaled_cd = ((skill.cooldown_ms as f32) * cdr_mult * lv_cd_mult / stats.speed)
                .round()
                .max(750.0) as u32;
            self.skill_cooldowns.insert(skill.id.clone(), scaled_cd);
            self.player.rage = (self.player.rage + skill.rage_gain * RAGE_GAIN_MULT).min(100.0);
        }

        if eff_heal_pct > 0.0 {
            let heal = ((stats.max_hp as f32) * eff_heal_pct).round().max(5.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(stats.max_hp);
            for s in &mut self.summons {
                let s_heal = ((s.max_hp as f32) * eff_heal_pct).round().max(4.0) as i32;
                s.hp = (s.hp + s_heal).min(s.max_hp);
            }
        }

        if let Some(ref kind) = skill.summon_kind {
            if kind == "all" {
                self.spawn_summon("wolf", true);
                self.spawn_summon("spirit", true);
                self.spawn_summon("golem", true);
            } else {
                self.spawn_summon(kind, false);
            }
        }

        self.pending_events.push(CombatEvent::SkillCast {
            skill_id: skill.id.clone(),
            vfx_type: skill.vfx_type.clone(),
            caster_x,
            target_x,
            is_ultimate: is_ultimate_cast || skill.is_ultimate,
            label: skill.name.clone(),
        });

        if eff_damage_mult > 0.0 && !self.monsters.is_empty() {
            let center_x = if skill.vfx_type == "whirlwind" || skill.vfx_type == "holy_aura" {
                self.player.x
            } else {
                target_x
            };

            let target_uids: Vec<u64> = if skill.aoe_radius >= 5000.0 {
                self.monsters.iter().map(|m| m.uid).collect()
            } else {
                let mut list: Vec<u64> = self
                    .monsters
                    .iter()
                    .filter(|m| (m.x - center_x).abs() <= skill.aoe_radius)
                    .map(|m| m.uid)
                    .collect();
                if list.is_empty() {
                    if let Some(p) = primary_pos {
                        list.push(self.monsters[p].uid);
                    }
                }
                list
            };

            let knockback = skill.vfx_type == "shield_bash" || skill.vfx_type == "ice_arrow";

            for _ in 0..skill.hits.max(1) {
                for uid in &target_uids {
                    self.deal_damage_to_monster(
                        *uid,
                        stats.atk as f32 * eff_damage_mult,
                        stats.crit_rate,
                        stats.crit_damage,
                        stats.lifesteal,
                        skill.guaranteed_crit,
                        false,
                        knockback,
                    );
                }
            }
        }
    }

    fn spawn_summon(&mut self, kind: &str, empowered: bool) {
        let stats = self.derived_stats();
        let mult = if empowered { 1.35 } else { 1.0 };

        while self.summons.len() >= MAX_ACTIVE_SUMMONS {
            self.summons.remove(0);
        }

        let (name, hp_mult, atk_mult, speed, range, cd_ms, life_ms) = match kind {
            "wolf" => ("Sói Bóng Đêm", 0.75, 0.78, 108.0, 34.0, 760, 16000),
            "spirit" => ("Tinh Linh Lửa", 0.65, 0.88, 70.0, 136.0, 960, 16000),
            "golem" => ("Cổ Thần Golem", 1.5, 1.15, 54.0, 44.0, 1320, 18000),
            _ => ("Sói Bóng Đêm", 0.75, 0.78, 108.0, 34.0, 760, 16000),
        };

        let mut rng = rand::thread_rng();
        let offset = rng.gen_range(-34.0..=34.0);
        let spawn_x =
            (self.player.x + offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0));
        let uid = self.alloc_uid();
        let max_hp = ((stats.max_hp as f32) * hp_mult * mult * stats.summon_hp_mult)
            .round()
            .max(35.0) as i32;
        let atk = ((stats.atk as f32) * atk_mult * mult * stats.summon_atk_mult)
            .round()
            .max(5.0) as i32;
        let eff_cd = ((cd_ms as f32) / stats.summon_speed_mult)
            .round()
            .max(380.0) as u32;
        let eff_speed = speed * (1.0 + (stats.summon_speed_mult - 1.0) * 0.5);

        self.summons.push(SummonInstance {
            uid,
            kind: kind.to_string(),
            name: name.to_string(),
            x: spawn_x,
            facing: self.player.facing,
            hp: max_hp,
            max_hp,
            atk,
            move_speed: eff_speed,
            attack_range: range,
            attack_cooldown_ms: eff_cd,
            cooldown_remaining_ms: 280,
            remaining_life_ms: life_ms,
            max_life_ms: life_ms,
            anim_state: HeroAnimState::Idle,
        });
    }

    fn tick_summons(&mut self, dt_ms: u32, dt_sec: f32) {
        if self.summons.is_empty() {
            return;
        }
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_x = self.player.x;
        let stats = self.derived_stats();

        struct SummonAttack {
            kind: String,
            caster_x: f32,
            target_uid: u64,
            target_x: f32,
            atk: i32,
        }
        let mut pending_attacks: Vec<SummonAttack> = Vec::new();

        for (i, s) in self.summons.iter_mut().enumerate() {
            s.remaining_life_ms = s.remaining_life_ms.saturating_sub(dt_ms);
            s.cooldown_remaining_ms = s.cooldown_remaining_ms.saturating_sub(dt_ms);

            let target_opt = if self.monsters.is_empty() {
                None
            } else {
                self.monsters
                    .iter()
                    .min_by(|a, b| (a.x - s.x).abs().total_cmp(&(b.x - s.x).abs()))
                    .map(|m| (m.uid, m.x))
            };

            if let Some((target_uid, target_x)) = target_opt {
                let dx = target_x - s.x;
                s.facing = if dx >= 0.0 {
                    Facing::Right
                } else {
                    Facing::Left
                };

                if dx.abs() > s.attack_range {
                    s.x = (s.x + dx.signum() * s.move_speed * dt_sec).clamp(min_x, max_x);
                    s.anim_state = HeroAnimState::Run;
                } else if s.cooldown_remaining_ms == 0 {
                    s.cooldown_remaining_ms = s.attack_cooldown_ms;
                    s.anim_state = HeroAnimState::Attack;
                    pending_attacks.push(SummonAttack {
                        kind: s.kind.clone(),
                        caster_x: s.x,
                        target_uid,
                        target_x,
                        atk: s.atk,
                    });
                } else {
                    s.anim_state = HeroAnimState::Idle;
                }
            } else {
                let slot_offset = ((i as f32) - 1.0) * 28.0 - 24.0;
                let follow_x = (hero_x + slot_offset).clamp(min_x, max_x);
                let dx = follow_x - s.x;
                if dx.abs() > 8.0 {
                    s.facing = if dx >= 0.0 {
                        Facing::Right
                    } else {
                        Facing::Left
                    };
                    s.x = (s.x + dx.signum() * s.move_speed * 0.85 * dt_sec).clamp(min_x, max_x);
                    s.anim_state = HeroAnimState::Run;
                } else {
                    s.anim_state = HeroAnimState::Idle;
                }
            }
        }

        self.summons.retain(|s| s.remaining_life_ms > 0 && s.hp > 0);

        for atk in pending_attacks {
            if atk.kind == "spirit" {
                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "spirit_bolt".to_string(),
                    vfx_type: "fireball".to_string(),
                    caster_x: atk.caster_x,
                    target_x: atk.target_x,
                    is_ultimate: false,
                    label: String::new(),
                });
            } else if atk.kind == "golem" {
                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "golem_slam".to_string(),
                    vfx_type: "shield_bash".to_string(),
                    caster_x: atk.caster_x,
                    target_x: atk.target_x,
                    is_ultimate: false,
                    label: String::new(),
                });
                let nearby: Vec<u64> = self
                    .monsters
                    .iter()
                    .filter(|m| (m.x - atk.target_x).abs() <= 72.0)
                    .map(|m| m.uid)
                    .collect();
                for uid in nearby {
                    self.deal_damage_to_monster(
                        uid,
                        atk.atk as f32,
                        stats.crit_rate * 0.7,
                        stats.crit_damage,
                        stats.lifesteal * 0.5,
                        false,
                        false,
                        false,
                    );
                }
                continue;
            }

            self.deal_damage_to_monster(
                atk.target_uid,
                atk.atk as f32,
                stats.crit_rate * 0.8,
                stats.crit_damage,
                stats.lifesteal * 0.5,
                false,
                false,
                false,
            );
        }
    }

    fn perform_hero_attack(&mut self, target_uid: u64, force_click_crit: bool) {
        let Some(pos) = self.monsters.iter().position(|m| m.uid == target_uid) else {
            return;
        };

        let stats = self.derived_stats();
        let mx = self.monsters[pos].x;
        let caster_x = self.player.x;
        self.in_combat_ms = 5000;

        self.player.facing = if mx >= caster_x {
            Facing::Right
        } else {
            Facing::Left
        };
        self.player.anim_state = HeroAnimState::Attack;
        self.hero_attack_anim_ms = HERO_ATTACK_ANIM_MS;

        if force_click_crit {
            self.player.total_clicks += 1;
            self.player.rage = (self.player.rage + 10.0 * RAGE_GAIN_MULT).min(100.0);
        } else {
            let scaled_cd = ((BASE_HERO_ATTACK_COOLDOWN_MS as f32) / stats.speed)
                .round()
                .max(320.0) as u32;
            self.hero_attack_cd_ms = scaled_cd;
            self.player.rage = (self.player.rage + 8.0 * RAGE_GAIN_MULT).min(100.0);

            let basic_vfx = match self.player.class_id.as_str() {
                "archer" => Some("arrow_pierce"),
                "mage" => Some("arcane_bolt"),
                "summoner" => Some("soul_bolt"),
                _ => None,
            };
            if let Some(vfx) = basic_vfx {
                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "basic_attack".to_string(),
                    vfx_type: vfx.to_string(),
                    caster_x,
                    target_x: mx,
                    is_ultimate: false,
                    label: String::new(),
                });
            }
        }

        let mult = if force_click_crit { 1.15 } else { 1.0 };
        self.deal_damage_to_monster(
            target_uid,
            stats.atk as f32 * mult,
            stats.crit_rate,
            stats.crit_damage,
            stats.lifesteal,
            force_click_crit,
            force_click_crit,
            false,
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn deal_damage_to_monster(
        &mut self,
        target_uid: u64,
        raw_atk: f32,
        crit_rate: f32,
        crit_damage: f32,
        lifesteal: f32,
        force_crit: bool,
        from_click: bool,
        knockback: bool,
    ) {
        let Some(pos) = self.monsters.iter().position(|m| m.uid == target_uid) else {
            return;
        };

        let stats = self.derived_stats();
        let mut rng = rand::thread_rng();
        let is_crit = force_crit || rng.gen::<f32>() < crit_rate;
        let mut eff_def = self.monsters[pos].def as f32;
        if self.monsters[pos].armor_break_ms > 0 {
            eff_def *= 0.75; // -25% DEF from Armor Break passive
        }
        eff_def *= 1.0 - stats.armor_pen;
        let base_dmg = (raw_atk - eff_def * 0.45).max(raw_atk * 0.25);
        let variance = rng.gen_range(0.92..=1.08);
        let crit_mult = if is_crit { crit_damage } else { 1.0 };
        let damage = (base_dmg * variance * crit_mult).round().max(1.0) as i32;

        if is_crit {
            self.record_bounty_progress(BountyKind::DealCrits, 1);
        }

        // Apply Lifesteal affix healing
        if lifesteal > 0.0 && self.player.respawn_remaining_ms == 0 {
            let heal = ((damage as f32) * lifesteal).round() as i32;
            if heal > 0 {
                self.player.current_hp = (self.player.current_hp + heal).min(stats.max_hp);
            }
        }

        let mx = self.monsters[pos].x;
        let mut remaining_dmg = damage;
        if self.monsters[pos].shield_hp > 0 {
            let absorbed = remaining_dmg.min(self.monsters[pos].shield_hp);
            self.monsters[pos].shield_hp -= absorbed;
            remaining_dmg -= absorbed;
            if self.monsters[pos].shield_hp == 0 {
                self.monsters[pos].max_shield_hp = 0;
            }
        }
        self.monsters[pos].hp -= remaining_dmg;
        self.monsters[pos].hit_flash_ms = 80;

        // Trigger Weapon Passive (Rare+ weapons when compatible with Class!)
        let mut chain_lightning_arc: Option<(u64, f32, i32)> = None;
        if stats.weapon_compatible {
            if let Some(passive) = stats.equipped_weapon_passive {
                match passive {
                    WeaponPassive::BloodCrit => {
                        if is_crit && self.player.respawn_remaining_ms == 0 {
                            let heal = ((stats.max_hp as f32) * 0.04).round().max(4.0) as i32;
                            self.player.current_hp =
                                (self.player.current_hp + heal).min(stats.max_hp);
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: mx,
                                target_x: self.player.x,
                                label: format!("+{heal} HP"),
                            });
                        }
                    }
                    WeaponPassive::FrostStrike => {
                        if rng.gen::<f32>() < 0.36 {
                            self.monsters[pos].slow_ms = 3200;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: "❄ Làm chậm".to_string(),
                            });
                        }
                    }
                    WeaponPassive::VenomEdge => {
                        if rng.gen::<f32>() < 0.36 {
                            self.monsters[pos].poison_ms = 3500;
                            self.monsters[pos].poison_dps =
                                ((stats.atk as f32) * 0.28).round().max(3.0) as i32;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: "☠ Trúng độc".to_string(),
                            });
                        }
                    }
                    WeaponPassive::ArmorBreak => {
                        if rng.gen::<f32>() < 0.36 {
                            self.monsters[pos].armor_break_ms = 4000;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: "🛡 Phá giáp".to_string(),
                            });
                        }
                    }
                    WeaponPassive::BleedSlash => {
                        if rng.gen::<f32>() < 0.40 {
                            let next_stacks = (self.monsters[pos].bleed_stacks + 1).min(5);
                            self.monsters[pos].bleed_stacks = next_stacks;
                            self.monsters[pos].bleed_ms = 4000;
                            self.monsters[pos].bleed_dps =
                                ((stats.atk as f32) * 0.16 * (next_stacks as f32))
                                    .round()
                                    .max(3.0) as i32;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: format!("🩸 Chảy máu x{next_stacks}"),
                            });
                        }
                    }
                    WeaponPassive::ChainLightning => {
                        if rng.gen::<f32>() < 0.34 {
                            if let Some(other) = self
                                .monsters
                                .iter()
                                .filter(|m| m.uid != target_uid && (m.x - mx).abs() <= 170.0)
                                .min_by(|a, b| (a.x - mx).abs().total_cmp(&(b.x - mx).abs()))
                            {
                                let arc_dmg = ((damage as f32) * 0.45).round().max(2.0) as i32;
                                chain_lightning_arc = Some((other.uid, other.x, arc_dmg));
                            }
                        }
                    }
                }
            }
        }

        // World bosses resist knockback
        if !self.monsters[pos].is_boss {
            let push_dist = if knockback {
                28.0
            } else if is_crit {
                9.0
            } else {
                4.5
            };
            let push = if mx >= self.player.x {
                push_dist
            } else {
                -push_dist
            };
            let max_x = (self.playfield_width - 48.0).max(160.0);
            self.monsters[pos].x = (mx + push).clamp(48.0, max_x);
        }

        self.pending_events.push(CombatEvent::Damage {
            target_uid: Some(target_uid),
            x: mx,
            amount: damage,
            is_crit,
            is_player_hit: false,
            from_click,
        });

        // Check World Boss 2-Phase Combat Transitions if Boss is still alive!
        let mut boss_phase1_summon: Option<f32> = None;
        if self.monsters[pos].hp > 0 && self.monsters[pos].is_boss {
            let max_hp = self.monsters[pos].max_hp.max(1);
            let cur_hp = self.monsters[pos].hp;
            let bname = self.monsters[pos].name.clone();
            let bx = self.monsters[pos].x;

            // Phase 1 (<50% HP): Energy Shield (15% Max HP) + Summon 2 support monsters
            if self.monsters[pos].boss_phase < 1 && cur_hp * 100 <= max_hp * 50 {
                let shield_amt = ((max_hp as f32) * 0.15).round().max(40.0) as i32;
                self.monsters[pos].boss_phase = 1;
                self.monsters[pos].shield_hp = self.monsters[pos].shield_hp.max(shield_amt);
                self.monsters[pos].max_shield_hp = self.monsters[pos].max_shield_hp.max(shield_amt);
                boss_phase1_summon = Some(bx);
                self.pending_events.push(CombatEvent::BossPhase {
                    name: bname.clone(),
                    phase: 1,
                    x: bx,
                    label: "🛡 PHASE 2 (<50%): KHIÊN 15% HP & TRIỆU HỒI!".to_string(),
                });
            }

            // Phase 2 (<25% HP): Enraged (+40% attack speed, +25% ATK, fiery red aura)
            if self.monsters[pos].boss_phase < 2 && cur_hp * 100 <= max_hp * 25 {
                self.monsters[pos].boss_phase = 2;
                self.monsters[pos].boss_enraged = true;
                self.monsters[pos].atk =
                    ((self.monsters[pos].atk as f32) * 1.25).round().max(5.0) as i32;
                self.monsters[pos].attack_cooldown_ms =
                    ((self.monsters[pos].attack_cooldown_ms as f32) / 1.40)
                        .round()
                        .max(460.0) as u32;
                self.pending_events.push(CombatEvent::BossPhase {
                    name: bname,
                    phase: 2,
                    x: bx,
                    label: "🔥 CUỒNG NỘ (<25%): +40% TỐC ĐÁNH +25% ATK!".to_string(),
                });
            }
        }

        if self.monsters[pos].hp <= 0 {
            let dead = self.monsters.remove(pos);
            self.handle_monster_killed(dead);
        }

        // Summon 2 support minions on Boss Phase 1 transition
        if let Some(bx) = boss_phase1_summon {
            let zone_mon_id = self
                .zones_map
                .get(&self.active_zone_id)
                .and_then(|z| z.monster_ids.first().cloned());
            if let Some(mid) = zone_mon_id {
                if let Some(mdef) = self.monsters_map.get(&mid).cloned() {
                    let min_x = 48.0_f32;
                    let max_x = (self.playfield_width - 48.0).max(160.0);
                    for offset in [-34.0_f32, 34.0_f32] {
                        if self.monsters.len() < 10 {
                            self.spawn_monster_from_def(
                                mdef.clone(),
                                false,
                                true,
                                Some((bx + offset).clamp(min_x, max_x)),
                            );
                        }
                    }
                }
            }
        }

        // Resolve Chain Lightning secondary arc hit safely
        if let Some((arc_uid, arc_x, arc_dmg)) = chain_lightning_arc {
            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                passive: WeaponPassive::ChainLightning,
                from_x: mx,
                target_x: arc_x,
                label: "⚡ Sét lan".to_string(),
            });
            if let Some(apos) = self.monsters.iter().position(|m| m.uid == arc_uid) {
                self.monsters[apos].hp -= arc_dmg;
                self.monsters[apos].hit_flash_ms = 80;
                self.pending_events.push(CombatEvent::Damage {
                    target_uid: Some(arc_uid),
                    x: arc_x,
                    amount: arc_dmg,
                    is_crit: false,
                    is_player_hit: false,
                    from_click: false,
                });
                if self.monsters[apos].hp <= 0 {
                    let dead = self.monsters.remove(apos);
                    self.handle_monster_killed(dead);
                }
            }
        }
    }

    /// Strict v3.0 Drop Rate & Rarity Rebalance:
    /// - Normal: 12% drop -> 65% Common, 25% Uncommon, 8.5% Rare, 1.4% Epic, 0.1% Legendary
    /// - Elite: 45% drop -> 20% Common, 40% Uncommon, 28% Rare, 10.5% Epic, 1.5% Legendary
    /// - World Boss: 100% drop -> 10% Uncommon, 45% Rare, 35% Epic, 10% Legendary
    /// Magic Find & Blood Moon gently boost Rare/Epic/Legendary weights without flooding Legendary.
    fn roll_drop_rarity(
        &self,
        is_boss: bool,
        is_elite: bool,
        magic_find: f32,
        blood_moon: bool,
    ) -> ItemRarity {
        let mf_capped = magic_find.clamp(0.0, 1.5);
        let rare_boost = 1.0 + mf_capped * 0.35;
        let epic_boost = 1.0 + mf_capped * 0.30;
        let leg_boost = 1.0 + mf_capped * 0.18 + if blood_moon { 0.35 } else { 0.0 };

        let (w_com, w_unc, w_rar, w_epi, w_leg) = if is_boss {
            (0.0, 10.0, 45.0 * rare_boost, 35.0 * epic_boost, 10.0 * leg_boost)
        } else if is_elite {
            (
                20.0,
                40.0,
                28.0 * rare_boost,
                10.5 * epic_boost,
                1.5 * leg_boost,
            )
        } else {
            (
                65.0,
                25.0,
                8.5 * rare_boost,
                1.4 * epic_boost,
                0.1 * leg_boost,
            )
        };

        let total = w_com + w_unc + w_rar + w_epi + w_leg;
        let mut roll = rand::thread_rng().gen_range(0.0..total);
        if roll < w_leg {
            return ItemRarity::Legendary;
        }
        roll -= w_leg;
        if roll < w_epi {
            return ItemRarity::Epic;
        }
        roll -= w_epi;
        if roll < w_rar {
            return ItemRarity::Rare;
        }
        roll -= w_rar;
        if roll < w_unc {
            return ItemRarity::Uncommon;
        }
        ItemRarity::Common
    }

    fn handle_monster_killed(&mut self, monster: MonsterInstance) {
        self.player.total_kills += 1;
        self.record_bounty_progress(BountyKind::KillMonsters, 1);
        if monster.is_elite {
            self.record_bounty_progress(BountyKind::KillElites, 1);
        }
        if monster.is_boss {
            self.record_bounty_progress(BountyKind::KillBoss, 1);
        }

        let kill_rage = if monster.is_boss { 40.0 } else { 12.0 } * RAGE_GAIN_MULT;
        self.player.rage = (self.player.rage + kill_rage).min(100.0);

        // Splitter behavior: spawns 2 mini monsters on death!
        if monster.behavior == MonsterBehavior::Splitter && !monster.is_mini_split {
            if let Some(def) = self.monsters_map.get(&monster.def_id).cloned() {
                let max_x = (self.playfield_width - 56.0).max(180.0);
                let left_x = (monster.x - 24.0).clamp(56.0, max_x);
                let right_x = (monster.x + 24.0).clamp(56.0, max_x);
                self.spawn_monster_from_def(def.clone(), false, true, Some(left_x));
                self.spawn_monster_from_def(def, false, true, Some(right_x));
            }
        }

        let stats = self.derived_stats();
        let phase = Self::current_time_phase();
        let zone = self.zones_map.get(&self.active_zone_id).cloned();
        let (gold_mult, exp_mult) = zone
            .map(|z| (z.gold_multiplier, z.exp_multiplier))
            .unwrap_or((1.0, 1.0));

        let threat_exp = 1.0 + 0.15 * (self.threat_level as f32);
        let dawn_exp = if phase.id == "dawn" { 1.20 } else { 1.0 };
        let buff_exp = if self.player.consumables.atk_buff_remaining_ms > 0
            || self.player.buff_remaining_ms > 0
        {
            1.15
        } else {
            1.0
        };
        let tier_mult = if monster.is_boss {
            1.0
        } else if monster.is_elite {
            2.2
        } else if monster.is_mini_split {
            0.35
        } else {
            1.0
        };

        // v3.4 Economy & Progression Tightening: -55% EXP & -50% Gold from Normal and Elite monsters
        let v34_exp_scale = if monster.is_boss { 1.0 } else { 0.45 };
        let v34_gold_scale = if monster.is_boss || monster.behavior == MonsterBehavior::Treasure {
            1.0
        } else {
            0.50
        };

        let def = self.monsters_map.get(&monster.def_id).cloned();
        let mut rng = rand::thread_rng();

        let (exp_gain, gold_gain) = match def {
            Some(d) => {
                let raw_gold = if d.gold_max > d.gold_min {
                    rng.gen_range(d.gold_min..=d.gold_max)
                } else {
                    d.gold_min
                };
                (
                    ((d.exp_reward as f32)
                        * exp_mult
                        * threat_exp
                        * dawn_exp
                        * buff_exp
                        * tier_mult
                        * v34_exp_scale)
                        .round()
                        .max(1.0) as u64,
                    ((raw_gold as f32)
                        * gold_mult
                        * (1.0 + stats.gold_find)
                        * tier_mult
                        * v34_gold_scale)
                        .round()
                        .max(1.0) as u64,
                )
            }
            None => (7, 4),
        };

        self.pending_events.push(CombatEvent::MonsterDied {
            uid: monster.uid,
            x: monster.x,
            exp: exp_gain,
            gold: gold_gain,
        });

        self.grant_exp(exp_gain);

        // Treasure Goblin explodes into multiple gold coin piles!
        let max_x = (self.playfield_width - 48.0).max(160.0);
        if monster.behavior == MonsterBehavior::Treasure {
            let piles = 4;
            let each = (gold_gain / piles).max(25);
            for i in 0..piles {
                let coin_uid = self.alloc_uid();
                let ox = (i as f32 - 1.5) * 18.0;
                self.loots.push(DroppedLoot {
                    uid: coin_uid,
                    x: (monster.x + ox).clamp(48.0, max_x),
                    loot: LootKind::Gold { amount: each },
                    sprite_key: "coin".to_string(),
                    tint: "#facc15".to_string(),
                    rarity: ItemRarity::Legendary,
                    label: format!("+{each} Vàng"),
                    age_ms: 0,
                    auto_pickup_ms: AUTO_PICKUP_MS,
                });
            }
        } else {
            let coin_uid = self.alloc_uid();
            self.loots.push(DroppedLoot {
                uid: coin_uid,
                x: (monster.x - 10.0).clamp(48.0, max_x),
                loot: LootKind::Gold { amount: gold_gain },
                sprite_key: "coin".to_string(),
                tint: "#ffffff".to_string(),
                rarity: ItemRarity::Common,
                label: format!("+{gold_gain} Vàng"),
                age_ms: 0,
                auto_pickup_ms: AUTO_PICKUP_MS,
            });
        }

        // Strict v3.0 Equipment Drop Chances: Normal 12%, Elite 45%, Boss 100%, Treasure Goblin 60%
        let drop_chance = if monster.is_boss {
            1.0
        } else if monster.behavior == MonsterBehavior::Treasure {
            0.60
        } else if monster.is_elite {
            0.45
        } else if monster.is_mini_split {
            0.04
        } else {
            0.12
        };

        if rng.gen::<f32>() < drop_chance {
            let is_blood_moon = phase.id == "blood_moon";
            let rarity = self.roll_drop_rarity(
                monster.is_boss,
                monster.is_elite || monster.behavior == MonsterBehavior::Treasure,
                stats.magic_find,
                is_blood_moon,
            );
            self.spawn_dropped_item(monster.x + 14.0, rarity, monster.is_boss, gold_gain);
        }
    }

    fn spawn_dropped_item(
        &mut self,
        raw_x: f32,
        rarity: ItemRarity,
        is_boss_drop: bool,
        base_gold: u64,
    ) {
        let Some(item_id) = self.pick_item_id_for_rarity(rarity) else {
            return;
        };
        let Some(item_def) = self.items_map.get(&item_id).cloned() else {
            return;
        };
        let rolled_item = self.create_inventory_item(&item_id);
        let loot_uid = self.alloc_uid();
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let drop_x = raw_x.clamp(48.0, max_x);
        let is_chest = is_boss_drop
            || matches!(
                item_def.rarity,
                ItemRarity::Rare | ItemRarity::Epic | ItemRarity::Legendary
            );

        if is_chest {
            let bonus_gold = (base_gold / 2).max(10);
            self.loots.push(DroppedLoot {
                uid: loot_uid,
                x: drop_x,
                loot: LootKind::Chest {
                    item: rolled_item,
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
                loot: LootKind::Item { item: rolled_item },
                sprite_key: item_def.sprite_key,
                tint: item_def.tint,
                rarity: item_def.rarity,
                label: item_def.name,
                age_ms: 0,
                auto_pickup_ms: AUTO_PICKUP_MS,
            });
        }
    }

    fn grant_exp(&mut self, amount: u64) {
        self.player.exp += amount;
        while self.player.exp >= self.player.exp_to_next {
            self.player.exp -= self.player.exp_to_next;
            self.player.level += 1;
            self.player.skill_points += 1;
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

    /// v3.4 Exponential EXP curve: required_exp = (150.0 * 1.28_f64.powi(level - 1)) as u64
    pub fn exp_curve(level: u32) -> u64 {
        let exp = level.saturating_sub(1).min(80) as i32;
        (150.0 * 1.28_f64.powi(exp)) as u64
    }

    fn tick_monsters(&mut self, dt_ms: u32, dt_sec: f32) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_x = self.player.x;
        let hero_stats = self.derived_stats();
        let total_monsters = self.monsters.len();

        struct IncomingHit {
            dmg: i32,
            attacker_uid: u64,
            attacker_x: f32,
            is_ranged: bool,
            vampiric: bool,
            color: String,
        }
        struct CompletedCast {
            caster_uid: u64,
            skill_id: String,
            from_x: f32,
            target_x: f32,
            caster_atk: i32,
            caster_max_hp: i32,
            is_boss: bool,
            def_id: String,
        }

        let mut incoming_hits: Vec<IncomingHit> = Vec::new();
        let mut completed_casts: Vec<CompletedCast> = Vec::new();
        let mut escaped_uids: Vec<(u64, f32)> = Vec::new();
        let mut dot_killed_uids: Vec<u64> = Vec::new();
        let mut dot_damage_events: Vec<(u64, f32, i32)> = Vec::new();
        let mut rng = rand::thread_rng();

        for m in &mut self.monsters {
            m.hit_flash_ms = m.hit_flash_ms.saturating_sub(dt_ms);
            m.slow_ms = m.slow_ms.saturating_sub(dt_ms);
            m.armor_break_ms = m.armor_break_ms.saturating_sub(dt_ms);

            // Frost Strike slows monster attack & movement by 30%
            let slow_mult = if m.slow_ms > 0 { 0.70_f32 } else { 1.0_f32 };
            let eff_cd_tick = ((dt_ms as f32) * slow_mult).round().max(1.0) as u32;
            m.cooldown_remaining_ms = m.cooldown_remaining_ms.saturating_sub(eff_cd_tick);
            m.skill_cooldown_ms = m.skill_cooldown_ms.saturating_sub(eff_cd_tick);

            // Venom Edge Poison DoT
            if m.poison_ms > 0 {
                m.poison_ms = m.poison_ms.saturating_sub(dt_ms);
                m.poison_accum_ms = m.poison_accum_ms.saturating_add(dt_ms);
                if m.poison_accum_ms >= 900 {
                    m.poison_accum_ms = 0;
                    let dmg = m.poison_dps.max(2);
                    m.hp -= dmg;
                    dot_damage_events.push((m.uid, m.x, dmg));
                }
            } else {
                m.poison_accum_ms = 0;
            }

            // Bleed Slash Stacking Bleed DoT
            if m.bleed_ms > 0 {
                m.bleed_ms = m.bleed_ms.saturating_sub(dt_ms);
                m.bleed_accum_ms = m.bleed_accum_ms.saturating_add(dt_ms);
                if m.bleed_accum_ms >= 850 {
                    m.bleed_accum_ms = 0;
                    let dmg = m.bleed_dps.max(2);
                    m.hp -= dmg;
                    dot_damage_events.push((m.uid, m.x, dmg));
                }
            } else {
                m.bleed_stacks = 0;
                m.bleed_accum_ms = 0;
            }

            if m.hp <= 0 {
                dot_killed_uids.push(m.uid);
                continue;
            }

            // Treasure Goblin flees from hero and escapes after 15s!
            if m.behavior == MonsterBehavior::Treasure {
                if let Some(ref mut rem) = m.escape_remaining_ms {
                    *rem = rem.saturating_sub(dt_ms);
                    if *rem == 0 {
                        escaped_uids.push((m.uid, m.x));
                        continue;
                    }
                }
                let away_dir = if m.x >= hero_x { 1.0 } else { -1.0 };
                let mut next_x = m.x + away_dir * m.move_speed * slow_mult * dt_sec;
                if next_x <= min_x + 4.0 {
                    next_x = min_x + 4.0;
                    m.facing = Facing::Right;
                } else if next_x >= max_x - 4.0 {
                    next_x = max_x - 4.0;
                    m.facing = Facing::Left;
                } else {
                    m.facing = if away_dir > 0.0 {
                        Facing::Right
                    } else {
                        Facing::Left
                    };
                }
                m.x = next_x;
                m.state = MonsterState::Flee;
                continue;
            }

            let dx = hero_x - m.x;
            m.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            // 1. Handle active Telegraph / Casting phase (0.6s-0.8s warning before release)
            if m.state == MonsterState::Casting {
                m.casting_remaining_ms = m.casting_remaining_ms.saturating_sub(dt_ms);
                if m.casting_remaining_ms == 0 {
                    if let Some(skill_id) = m.casting_skill_id.take() {
                        completed_casts.push(CompletedCast {
                            caster_uid: m.uid,
                            skill_id,
                            from_x: m.x,
                            target_x: m.casting_target_x,
                            caster_atk: m.atk,
                            caster_max_hp: m.max_hp,
                            is_boss: m.is_boss,
                            def_id: m.def_id.clone(),
                        });
                    }
                    m.casting_skill_name = None;
                    m.casting_skill_kind = None;
                    m.casting_color = None;
                    m.casting_total_ms = 0;
                    m.state = MonsterState::Chase;
                    m.skill_cooldown_ms = if m.is_boss {
                        if m.boss_enraged {
                            rng.gen_range(1600..=2600)
                        } else if m.hp * 2 <= m.max_hp {
                            rng.gen_range(2100..=3400)
                        } else {
                            rng.gen_range(3000..=5000)
                        }
                    } else if m.is_elite {
                        rng.gen_range(3800..=5600)
                    } else {
                        rng.gen_range(6500..=9500)
                    };
                }
                continue;
            }

            // 2. Check if ready to start telegraphing a tiered Monster Skill
            if m.skill_cooldown_ms == 0 && !m.skills.is_empty() {
                let boss_phase_ult_ready = m.is_boss && m.hp * 2 <= m.max_hp;
                let mut eligible: Vec<&MonsterSkillDef> = Vec::new();
                for sid in &m.skills {
                    let Some(sk) = self.monster_skills_map.get(sid) else {
                        continue;
                    };
                    if sk.kind == MonsterSkillKind::BossUltimate && !boss_phase_ult_ready {
                        continue;
                    }
                    if sk.kind == MonsterSkillKind::Shield && m.shield_hp > 0 {
                        continue;
                    }
                    if sk.kind == MonsterSkillKind::Summon && total_monsters >= 8 {
                        continue;
                    }
                    let req_range = sk.range.max(m.attack_range + 40.0);
                    if dx.abs() <= req_range {
                        eligible.push(sk);
                        // Boost Boss Ultimate weight when below 50% HP
                        if sk.kind == MonsterSkillKind::BossUltimate {
                            eligible.push(sk);
                            eligible.push(sk);
                        }
                    }
                }

                if !eligible.is_empty() {
                    let chosen = eligible[rng.gen_range(0..eligible.len())];
                    let tele_ms = if m.is_boss || m.is_elite {
                        chosen.telegraph_ms.clamp(600, 800)
                    } else {
                        chosen.telegraph_ms.clamp(520, 680)
                    };
                    m.state = MonsterState::Casting;
                    m.casting_skill_id = Some(chosen.id.clone());
                    m.casting_skill_name = Some(chosen.name.clone());
                    m.casting_skill_kind = Some(chosen.kind);
                    m.casting_color = Some(chosen.color.clone());
                    m.casting_remaining_ms = tele_ms;
                    m.casting_total_ms = tele_ms;
                    m.casting_target_x = hero_x;
                    continue;
                }
            }

            // 3. Standard Chase & Basic Attack
            if dx.abs() > m.attack_range {
                m.state = MonsterState::Chase;
                m.x = (m.x + dx.signum() * m.move_speed * slow_mult * dt_sec).clamp(min_x, max_x);
            } else {
                m.state = MonsterState::Attack;
                if m.cooldown_remaining_ms == 0 {
                    m.cooldown_remaining_ms = m.attack_cooldown_ms;
                    let raw = (m.atk as f32 - hero_stats.def as f32 * 0.48)
                        .max(m.atk as f32 * 0.22)
                        .max(1.0);
                    let dmg = (raw * rng.gen_range(0.9..=1.12)).round().max(1.0) as i32;
                    let is_ranged = matches!(
                        m.behavior,
                        MonsterBehavior::Ranged | MonsterBehavior::Flying
                    );
                    incoming_hits.push(IncomingHit {
                        dmg,
                        attacker_uid: m.uid,
                        attacker_x: m.x,
                        is_ranged,
                        vampiric: m.elite_trait == Some(EliteTrait::Vampiric),
                        color: m.tint.clone(),
                    });
                }
            }
        }

        for (uid, mx, dmg) in dot_damage_events {
            self.pending_events.push(CombatEvent::Damage {
                target_uid: Some(uid),
                x: mx,
                amount: dmg,
                is_crit: false,
                is_player_hit: false,
                from_click: false,
            });
        }
        for uid in dot_killed_uids {
            if let Some(pos) = self.monsters.iter().position(|m| m.uid == uid) {
                let dead = self.monsters.remove(pos);
                self.handle_monster_killed(dead);
            }
        }

        if !escaped_uids.is_empty() {
            for (uid, ex) in escaped_uids {
                self.monsters.retain(|m| m.uid != uid);
                self.pending_events
                    .push(CombatEvent::GoblinEscaped { x: ex });
            }
        }

        for hit in incoming_hits {
            if hit.is_ranged {
                self.pending_events.push(CombatEvent::MonsterAttackVfx {
                    from_x: hit.attacker_x,
                    to_x: self.player.x,
                    color: hit.color,
                });
            }
            if hit.vampiric {
                if let Some(attacker) = self.monsters.iter_mut().find(|m| m.uid == hit.attacker_uid)
                {
                    let heal = ((hit.dmg as f32) * 0.35).round().max(2.0) as i32;
                    attacker.hp = (attacker.hp + heal).min(attacker.max_hp);
                }
            }
            if self.apply_damage_to_hero(hit.dmg) {
                break;
            }
        }

        // Execute completed telegraphed Monster Skills
        for cast in completed_casts {
            let Some(sk) = self.monster_skills_map.get(&cast.skill_id).cloned() else {
                continue;
            };
            self.execute_monster_skill(
                cast.caster_uid,
                &sk,
                cast.from_x,
                cast.target_x,
                cast.caster_atk,
                cast.caster_max_hp,
                cast.is_boss,
                &cast.def_id,
            );
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn execute_monster_skill(
        &mut self,
        caster_uid: u64,
        sk: &MonsterSkillDef,
        from_x: f32,
        target_x: f32,
        caster_atk: i32,
        caster_max_hp: i32,
        is_boss: bool,
        def_id: &str,
    ) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_stats = self.derived_stats();

        self.pending_events.push(CombatEvent::MonsterSkillCast {
            kind: sk.kind,
            skill_name: sk.name.clone(),
            element: sk.element.clone(),
            color: sk.color.clone(),
            from_x,
            target_x,
            aoe_radius: sk.aoe_radius,
            is_boss_ult: sk.kind == MonsterSkillKind::BossUltimate,
        });

        let calc_dmg = |mult: f32| -> i32 {
            let raw_atk = (caster_atk as f32) * mult;
            let raw = (raw_atk - hero_stats.def as f32 * 0.45)
                .max(raw_atk * 0.25)
                .max(1.0);
            raw.round() as i32
        };

        match sk.kind {
            MonsterSkillKind::Shield => {
                let shield_amt = ((caster_max_hp as f32) * if is_boss { 0.16 } else { 0.28 })
                    .round()
                    .max(20.0) as i32;
                if let Some(m) = self.monsters.iter_mut().find(|m| m.uid == caster_uid) {
                    m.shield_hp = shield_amt;
                    m.max_shield_hp = shield_amt;
                }
            }
            MonsterSkillKind::Summon => {
                if self.monsters.len() < 8 {
                    let zone_mon_id = self
                        .zones_map
                        .get(&self.active_zone_id)
                        .and_then(|z| z.monster_ids.first().cloned())
                        .unwrap_or_else(|| def_id.to_string());
                    if let Some(mdef) = self.monsters_map.get(&zone_mon_id).cloned() {
                        let count = if is_boss { 2 } else { 1 };
                        for i in 0..count {
                            if self.monsters.len() >= 8 {
                                break;
                            }
                            let offset = if i == 0 { -28.0 } else { 28.0 };
                            let sx = (from_x + offset).clamp(min_x, max_x);
                            self.spawn_monster_from_def(mdef.clone(), false, true, Some(sx));
                        }
                    }
                }
            }
            MonsterSkillKind::GroundTrap => {
                while self.ground_traps.len() >= 6 {
                    self.ground_traps.remove(0);
                }
                let trap_uid = self.alloc_uid();
                let dmg_tick = calc_dmg(sk.damage_mult.max(0.35));
                self.ground_traps.push(GroundTrap {
                    uid: trap_uid,
                    x: target_x.clamp(min_x, max_x),
                    radius: sk.aoe_radius.clamp(30.0, 64.0),
                    element: sk.element.clone(),
                    color: sk.color.clone(),
                    damage_per_tick: dmg_tick,
                    tick_accum_ms: 400,
                    remaining_ms: 4500,
                    max_ms: 4500,
                });
            }
            MonsterSkillKind::DashKnockback => {
                let dir = if target_x >= from_x { 1.0 } else { -1.0 };
                if let Some(m) = self.monsters.iter_mut().find(|m| m.uid == caster_uid) {
                    m.x = (target_x - dir * 18.0).clamp(min_x, max_x);
                }
                if (self.player.x - target_x).abs() <= sk.aoe_radius + 48.0 {
                    self.player.x = (self.player.x + dir * 36.0).clamp(min_x, max_x);
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                }
            }
            MonsterSkillKind::LifeDrain => {
                if (self.player.x - from_x).abs() <= sk.range + 45.0 {
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                    if let Some(m) = self.monsters.iter_mut().find(|m| m.uid == caster_uid) {
                        let heal = ((dmg as f32) * 1.5).round().max(8.0) as i32;
                        m.hp = (m.hp + heal).min(m.max_hp);
                    }
                }
            }
            MonsterSkillKind::Beam => {
                let dir = if target_x >= from_x { 1.0 } else { -1.0 };
                let hero_rel = (self.player.x - from_x) * dir;
                if hero_rel >= -18.0 && hero_rel <= sk.range + 20.0 {
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                }
            }
            MonsterSkillKind::MeleeSlam
            | MonsterSkillKind::Projectile
            | MonsterSkillKind::RainAoe
            | MonsterSkillKind::BossUltimate => {
                let center = if sk.kind == MonsterSkillKind::MeleeSlam {
                    from_x
                } else {
                    target_x
                };
                let hit_radius = if sk.kind == MonsterSkillKind::Projectile {
                    sk.aoe_radius + 40.0
                } else {
                    sk.aoe_radius + 24.0
                };
                if (self.player.x - center).abs() <= hit_radius {
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                }
            }
        }
    }

    fn tick_ground_traps(&mut self, dt_ms: u32) {
        if self.ground_traps.is_empty() {
            return;
        }
        let hero_x = self.player.x;
        let hero_alive = self.player.respawn_remaining_ms == 0;
        let mut trap_hits: Vec<i32> = Vec::new();

        for trap in &mut self.ground_traps {
            trap.remaining_ms = trap.remaining_ms.saturating_sub(dt_ms);
            trap.tick_accum_ms = trap.tick_accum_ms.saturating_add(dt_ms);
            if trap.tick_accum_ms >= 750 {
                trap.tick_accum_ms = 0;
                if hero_alive && (hero_x - trap.x).abs() <= trap.radius {
                    trap_hits.push(trap.damage_per_tick);
                }
            }
        }
        self.ground_traps.retain(|t| t.remaining_ms > 0);

        for dmg in trap_hits {
            if self.apply_damage_to_hero(dmg) {
                break;
            }
        }
    }

    /// Applies incoming damage to Hero, triggers rage gain, flash, and death penalty if HP <= 0.
    /// Returns `true` if Hero died from this hit.
    fn apply_damage_to_hero(&mut self, dmg: i32) -> bool {
        if self.player.respawn_remaining_ms > 0 || dmg <= 0 {
            return false;
        }
        self.in_combat_ms = 5500;
        self.player.current_hp -= dmg;
        self.player.rage = (self.player.rage + 6.0 * RAGE_GAIN_MULT).min(100.0);
        self.hero_hit_flash_ms = 90;

        self.pending_events.push(CombatEvent::Damage {
            target_uid: None,
            x: self.player.x,
            amount: dmg,
            is_crit: false,
            is_player_hit: true,
            from_click: false,
        });

        if self.player.current_hp <= 0 {
            self.player.current_hp = 0;
            self.player.respawn_remaining_ms = HERO_RESPAWN_DURATION_MS;
            self.threat_level = self.threat_level.saturating_sub(2);
            self.threat_timer_ms = THREAT_STEP_INTERVAL_MS;
            let gold_lost = ((self.player.gold as f64) * 0.05).round() as u64;
            self.player.gold = self.player.gold.saturating_sub(gold_lost);
            self.pending_events.push(CombatEvent::HeroDied {
                x: self.player.x,
                gold_lost,
                respawn_ms: HERO_RESPAWN_DURATION_MS,
            });
            return true;
        }
        false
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

    // ========================================================================
    // Interactive Actions & Economy Commands
    // ========================================================================

    pub fn click_monster(&mut self, monster_uid: u64) -> bool {
        if self.player.respawn_remaining_ms > 0 {
            return false;
        }
        if !self.monsters.iter().any(|m| m.uid == monster_uid) {
            return false;
        }
        self.perform_hero_attack(monster_uid, true);
        true
    }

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
            LootKind::Item { item } => {
                self.add_item_or_salvage(item, &mut final_label);
            }
            LootKind::Chest { item, bonus_gold } => {
                self.player.gold += bonus_gold;
                self.add_item_or_salvage(item, &mut final_label);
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

    fn add_item_or_salvage(&mut self, item: InventoryItem, label_out: &mut String) {
        if self.player.inventory.len() < self.player.inventory_capacity {
            self.player.inventory.push(item);
        } else {
            let salvage = (self.item_sell_price(&item) / 3).max(4);
            self.player.gold += salvage;
            *label_out = format!("Kho đầy (+{}🪙)", salvage);
        }
    }

    pub fn select_class(&mut self, class_id: &str) -> Result<(), String> {
        if !self.classes_map.contains_key(class_id) {
            return Err("Hệ phái không tồn tại".to_string());
        }
        if self.player.class_id != class_id {
            self.player.class_id = class_id.to_string();
            self.skill_cooldowns.clear();
            self.skill_rotation_idx = 0;
            if class_id != "summoner" {
                self.summons.clear();
            }
            self.ensure_all_class_loadouts();
            let max_hp = self.derived_stats().max_hp;
            if self.player.respawn_remaining_ms == 0 {
                self.player.current_hp = self.player.current_hp.min(max_hp).max(1);
            }
        }
        Ok(())
    }

    pub fn set_skill_loadout(
        &mut self,
        class_id: &str,
        active_skills: Vec<String>,
        ultimate_skill: String,
    ) -> Result<(), String> {
        if !self.classes_map.contains_key(class_id) {
            return Err("Hệ phái không tồn tại".to_string());
        }
        if active_skills.is_empty() || active_skills.len() > 3 {
            return Err("Cần chọn từ 1 đến 3 chiêu thường".to_string());
        }
        let mut seen = HashSet::new();
        for sid in &active_skills {
            if !seen.insert(sid) {
                return Err("Không được lắp trùng kỹ năng".to_string());
            }
            let Some(def) = self.skills_map.get(sid) else {
                return Err(format!("Kỹ năng không tồn tại: {sid}"));
            };
            if def.class_id != class_id || def.is_ultimate {
                return Err("Chiêu thường không thuộc hệ phái đang chọn".to_string());
            }
        }
        let Some(ult_def) = self.skills_map.get(&ultimate_skill) else {
            return Err("Chiêu cuối không tồn tại".to_string());
        };
        if ult_def.class_id != class_id || !ult_def.is_ultimate {
            return Err("Chiêu cuối không hợp lệ cho hệ phái này".to_string());
        }

        self.player.class_loadouts.insert(
            class_id.to_string(),
            SkillLoadout {
                active_skills,
                ultimate_skill,
            },
        );
        self.skill_rotation_idx = 0;
        Ok(())
    }

    pub fn cast_ultimate(&mut self) -> Result<(), String> {
        if self.player.respawn_remaining_ms > 0 {
            return Err("Nhân vật đang chờ hồi sinh".to_string());
        }
        if self.player.ultimate_cooldown_ms > 0 {
            let secs = self.player.ultimate_cooldown_ms.div_ceil(1000);
            return Err(format!("Chiêu cuối đang hồi ({secs}s)"));
        }
        if self.player.rage < 100.0 {
            return Err("Thanh Nộ chưa đầy 100%".to_string());
        }
        let loadout = self.active_loadout();
        let ult_id = loadout.ultimate_skill;
        self.player.rage = 0.0;
        self.player.ultimate_cooldown_ms = ULTIMATE_HARD_COOLDOWN_MS;
        self.execute_skill(&ult_id, None, true);
        Ok(())
    }

    pub fn set_environment_settings(&mut self, visible: bool, opacity: f32, brightness: f32) {
        self.environment.visible = visible;
        self.environment.opacity = opacity.clamp(0.0, 1.0);
        self.environment.brightness = brightness.clamp(0.50, 1.50);
    }

    pub fn set_vfx_settings(&mut self, fullscreen_enabled: bool, vfx_opacity: f32) {
        self.vfx_settings.fullscreen_enabled = fullscreen_enabled;
        self.vfx_settings.vfx_opacity = vfx_opacity.clamp(0.10, 0.80);
    }

    pub fn toggle_environment(&mut self) -> bool {
        self.environment.visible = !self.environment.visible;
        self.environment.visible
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

        let previous = self.player.equipment.get_mut(def.slot).replace(inv_item);
        if let Some(prev_item) = previous {
            self.player.inventory.push(prev_item);
        }

        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = self.player.current_hp.min(max_hp);
        Ok(())
    }

    pub fn unequip_slot(&mut self, slot: EquipSlot) -> Result<(), String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let taken = self.player.equipment.get_mut(slot).take();
        if let Some(item) = taken {
            self.player.inventory.push(item);
            let max_hp = self.derived_stats().max_hp;
            self.player.current_hp = self.player.current_hp.min(max_hp);
            Ok(())
        } else {
            Err("Ô trang bị đang trống".to_string())
        }
    }

    pub fn enhance_item(&mut self, instance_id: &str) -> Result<(u8, bool), String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        let Some(cost) = self.enhance_cost(&self.player.inventory[idx]) else {
            return Err(format!("Trang bị đã đạt cường hóa tối đa (+{MAX_ENHANCE_LEVEL})"));
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để cường hóa", cost - self.player.gold));
        }
        let next_lv = self.player.inventory[idx].enhance_level + 1;
        let rate = Self::enhance_success_rate(next_lv);
        self.player.gold -= cost;
        self.record_bounty_progress(BountyKind::EnhanceGear, 1);

        let success = rate >= 0.999 || rand::thread_rng().gen::<f32>() < rate;
        if success {
            self.player.inventory[idx].enhance_level = next_lv;
        }
        Ok((self.player.inventory[idx].enhance_level, success))
    }

    pub fn enhance_equipped(&mut self, slot: EquipSlot) -> Result<(u8, bool), String> {
        let Some(item_clone) = self.player.equipment.get(slot).clone() else {
            return Err("Ô trang bị đang trống".to_string());
        };
        let Some(cost) = self.enhance_cost(&item_clone) else {
            return Err(format!("Trang bị đã đạt cường hóa tối đa (+{MAX_ENHANCE_LEVEL})"));
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để cường hóa", cost - self.player.gold));
        }
        let next_lv = item_clone.enhance_level + 1;
        let rate = Self::enhance_success_rate(next_lv);
        self.player.gold -= cost;
        self.record_bounty_progress(BountyKind::EnhanceGear, 1);

        let success = rate >= 0.999 || rand::thread_rng().gen::<f32>() < rate;
        if let Some(eq) = self.player.equipment.get_mut(slot) {
            if success {
                eq.enhance_level = next_lv;
            }
            return Ok((eq.enhance_level, success));
        }
        Err("Không thể cường hóa".to_string())
    }

    pub fn reforge_item(&mut self, instance_id: &str) -> Result<(), String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        let Some(cost) = self.reforge_cost(&self.player.inventory[idx]) else {
            return Err("Chỉ có thể Tẩy dòng trang bị bậc Xanh dương (Rare) trở lên".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để Tẩy dòng", cost - self.player.gold));
        }
        let item_id = self.player.inventory[idx].item_id.clone();
        let (rarity, is_weapon, wtype) = self
            .items_map
            .get(&item_id)
            .map(|d| (d.rarity, d.slot == EquipSlot::Weapon, d.weapon_type))
            .ok_or_else(|| "Dữ liệu vật phẩm không hợp lệ".to_string())?;
        self.player.gold -= cost;
        self.player.inventory[idx].affixes = Self::roll_affixes(rarity);
        if is_weapon {
            self.player.inventory[idx].weapon_passive = Some(Self::roll_weapon_passive(wtype));
        }
        Ok(())
    }

    pub fn reforge_equipped(&mut self, slot: EquipSlot) -> Result<(), String> {
        let Some(item_clone) = self.player.equipment.get(slot).clone() else {
            return Err("Ô trang bị đang trống".to_string());
        };
        let Some(cost) = self.reforge_cost(&item_clone) else {
            return Err("Chỉ có thể Tẩy dòng trang bị bậc Xanh dương (Rare) trở lên".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để Tẩy dòng", cost - self.player.gold));
        }
        let (rarity, is_weapon, wtype) = self
            .items_map
            .get(&item_clone.item_id)
            .map(|d| (d.rarity, d.slot == EquipSlot::Weapon, d.weapon_type))
            .ok_or_else(|| "Dữ liệu vật phẩm không hợp lệ".to_string())?;
        self.player.gold -= cost;
        if let Some(eq) = self.player.equipment.get_mut(slot) {
            eq.affixes = Self::roll_affixes(rarity);
            if is_weapon {
                eq.weapon_passive = Some(Self::roll_weapon_passive(wtype));
            }
            return Ok(());
        }
        Err("Không thể tẩy dòng".to_string())
    }

    pub fn skill_upgrade_gold_cost(current_level: u8) -> u64 {
        let lv = current_level.max(1) as f64;
        (160.0 * 1.9_f64.powf(lv - 1.0)).round() as u64
    }

    pub fn upgrade_skill(&mut self, skill_id: &str, use_gold: bool) -> Result<u8, String> {
        if !self.skills_map.contains_key(skill_id) {
            return Err("Kỹ năng không tồn tại".to_string());
        }
        let cur_lv = self
            .player
            .skill_levels
            .get(skill_id)
            .copied()
            .unwrap_or(1)
            .clamp(1, MAX_SKILL_LEVEL);
        if cur_lv >= MAX_SKILL_LEVEL {
            return Err(format!("Kỹ năng đã đạt cấp tối đa (Lv.{MAX_SKILL_LEVEL})"));
        }

        if use_gold {
            let cost = Self::skill_upgrade_gold_cost(cur_lv);
            if self.player.gold < cost {
                return Err(format!("Cần {} Vàng để nâng cấp kỹ năng", cost));
            }
            self.player.gold -= cost;
        } else {
            if self.player.skill_points == 0 {
                return Err("Không đủ Điểm Kỹ Năng (SP)! Hãy lên cấp hoặc dùng Vàng.".to_string());
            }
            self.player.skill_points -= 1;
        }

        let next_lv = cur_lv + 1;
        self.player.skill_levels.insert(skill_id.to_string(), next_lv);
        Ok(next_lv)
    }

    pub fn talent_upgrade_gold_cost(current_rank: u8) -> u64 {
        (110.0 * 1.38_f64.powi(current_rank as i32)).round() as u64
    }

    pub fn upgrade_talent(&mut self, branch: TalentBranch, use_gold: bool) -> Result<u8, String> {
        let cur = match branch {
            TalentBranch::Might => self.player.talents.might,
            TalentBranch::Vitality => self.player.talents.vitality,
            TalentBranch::Fortune => self.player.talents.fortune,
            TalentBranch::Agility => self.player.talents.agility,
        };
        if cur >= MAX_TALENT_LEVEL {
            return Err(format!("Thiên phú đã đạt tối đa ({MAX_TALENT_LEVEL}/{MAX_TALENT_LEVEL})"));
        }

        if use_gold {
            let cost = Self::talent_upgrade_gold_cost(cur);
            if self.player.gold < cost {
                return Err(format!("Cần {} Vàng để nâng Thiên phú", cost));
            }
            self.player.gold -= cost;
        } else {
            if self.player.skill_points == 0 {
                return Err("Không đủ Điểm Kỹ Năng (SP)!".to_string());
            }
            self.player.skill_points -= 1;
        }

        let next = cur + 1;
        match branch {
            TalentBranch::Might => self.player.talents.might = next,
            TalentBranch::Vitality => self.player.talents.vitality = next,
            TalentBranch::Fortune => self.player.talents.fortune = next,
            TalentBranch::Agility => self.player.talents.agility = next,
        }
        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = self.player.current_hp.min(max_hp);
        Ok(next)
    }

    pub fn toggle_lock_item(&mut self, instance_id: &str) -> Result<bool, String> {
        let Some(item) = self
            .player
            .inventory
            .iter_mut()
            .find(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        item.locked = !item.locked;
        Ok(item.locked)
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
        if self.player.inventory[idx].locked {
            return Err("Vật phẩm đang khóa! Hãy mở khóa trước khi bán.".to_string());
        }
        let item = self.player.inventory.remove(idx);
        let value = self.item_sell_price(&item);
        self.player.gold += value;
        Ok(value)
    }

    pub fn sell_by_rarity(&mut self, rarity: ItemRarity) -> (usize, u64) {
        let mut count = 0usize;
        let mut gained = 0u64;
        let mut remaining = Vec::with_capacity(self.player.inventory.len());

        let old_inv = std::mem::take(&mut self.player.inventory);
        for item in old_inv {
            let item_rarity = self
                .items_map
                .get(&item.item_id)
                .map(|d| d.rarity)
                .unwrap_or(ItemRarity::Common);
            if !item.locked && item_rarity == rarity {
                gained += self.item_sell_price(&item);
                count += 1;
            } else {
                remaining.push(item);
            }
        }
        self.player.inventory = remaining;
        self.player.gold += gained;
        (count, gained)
    }

    pub fn sell_selected_items(&mut self, instance_ids: &[String]) -> (usize, u64) {
        let id_set: HashSet<&str> = instance_ids.iter().map(|s| s.as_str()).collect();
        let mut count = 0usize;
        let mut gained = 0u64;
        let mut remaining = Vec::with_capacity(self.player.inventory.len());

        let old_inv = std::mem::take(&mut self.player.inventory);
        for item in old_inv {
            if !item.locked && id_set.contains(item.instance_id.as_str()) {
                gained += self.item_sell_price(&item);
                count += 1;
            } else {
                remaining.push(item);
            }
        }
        self.player.inventory = remaining;
        self.player.gold += gained;
        (count, gained)
    }

    pub fn expand_inventory(&mut self) -> Result<usize, String> {
        let Some(cost) = self.inventory_expand_cost() else {
            return Err("Kho đã đạt sức chứa tối đa (100 ô)".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mở rộng kho", cost));
        }
        self.player.gold -= cost;
        self.player.inventory_capacity =
            (self.player.inventory_capacity + INV_EXPAND_STEP).min(MAX_INV_CAPACITY);
        Ok(self.player.inventory_capacity)
    }

    pub fn buy_shop_offer(&mut self, offer_id: &str) -> Result<(), String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let Some(idx) = self.shop_offers.iter().position(|o| o.offer_id == offer_id) else {
            return Err("Món hàng không tồn tại".to_string());
        };
        if self.shop_offers[idx].sold {
            return Err("Món hàng đã được mua".to_string());
        }
        let price = self.shop_offers[idx].price;
        if self.player.gold < price {
            return Err(format!("Thiếu {} Vàng", price - self.player.gold));
        }
        self.player.gold -= price;
        self.shop_offers[idx].sold = true;
        let bought = self.shop_offers[idx].item.clone();
        self.player.inventory.push(bought);
        Ok(())
    }

    pub fn refresh_shop(&mut self) -> Result<(), String> {
        let cost = self.shop_refresh_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để làm mới Cửa Hàng", cost));
        }
        self.player.gold -= cost;
        self.roll_shop_offers();
        Ok(())
    }

    pub fn upgrade_shop(&mut self) -> Result<u32, String> {
        let Some(cost) = self.shop_upgrade_cost() else {
            return Err("Cửa Hàng đã đạt cấp tối đa (Lv.10)".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để nâng cấp Cửa Hàng", cost));
        }
        self.player.gold -= cost;
        self.shop_level += 1;
        self.roll_shop_offers();
        Ok(self.shop_level)
    }

    pub fn buy_small_potion(&mut self) -> Result<u32, String> {
        let cost = self.shop_small_potion_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Bình Máu Nhỏ", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.small_potions =
            self.player.consumables.small_potions.saturating_add(1);
        Ok(self.player.consumables.small_potions)
    }

    pub fn buy_large_potion(&mut self) -> Result<u32, String> {
        let cost = self.shop_large_potion_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Bình Máu Lớn", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.large_potions =
            self.player.consumables.large_potions.saturating_add(1);
        Ok(self.player.consumables.large_potions)
    }

    pub fn buy_potion(&mut self) -> Result<(), String> {
        self.buy_small_potion()?;
        Ok(())
    }

    pub fn buy_buff(&mut self) -> Result<(), String> {
        let cost = self.shop_buff_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Thuốc Cuồng Lực", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.atk_buff_remaining_ms = ELIXIR_DURATION_MS; // 5 minutes (+25% ATK)
        self.player.buff_remaining_ms = ELIXIR_DURATION_MS;
        Ok(())
    }

    pub fn buy_luck_buff(&mut self) -> Result<(), String> {
        let cost = self.shop_luck_buff_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Thuốc May Mắn", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.luck_buff_remaining_ms = ELIXIR_DURATION_MS; // 5 minutes (+30% MF)
        Ok(())
    }

    pub fn buy_mystery_box(&mut self, class_focused: bool) -> Result<String, String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let cost = self.shop_mystery_box_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mở Rương Bí Ẩn", cost));
        }
        self.player.gold -= cost;
        self.grant_mystery_box_item(class_focused)
    }

    fn grant_mystery_box_item(&mut self, class_focused: bool) -> Result<String, String> {
        // Mystery Box guarantees at least Uncommon and scales Rare/Epic/Legendary odds with Shop Level!
        let lv = (self.shop_level.saturating_sub(1)) as f32;
        let w_leg = (1.5 + lv * 1.45).min(15.0);
        let w_epi = (8.0 + lv * 3.0).min(34.0);
        let w_rar = (32.0 + lv * 2.5).min(52.0);
        let w_unc = (100.0 - w_leg - w_epi - w_rar).max(12.0);
        let total = w_leg + w_epi + w_rar + w_unc;
        let mut roll = rand::thread_rng().gen_range(0.0..total);
        let rarity = if roll < w_leg {
            ItemRarity::Legendary
        } else {
            roll -= w_leg;
            if roll < w_epi {
                ItemRarity::Epic
            } else {
                roll -= w_epi;
                if roll < w_rar {
                    ItemRarity::Rare
                } else {
                    ItemRarity::Uncommon
                }
            }
        };

        let prefer = if class_focused {
            Some(self.player.class_id.as_str())
        } else {
            None
        };
        let item_id = self
            .pick_item_id_for_rarity_filtered(rarity, prefer)
            .ok_or_else(|| "Không tìm thấy trang bị phù hợp".to_string())?;
        let item_name = self
            .items_map
            .get(&item_id)
            .map(|d| d.name.clone())
            .unwrap_or_else(|| item_id.clone());
        let rolled = self.create_inventory_item(&item_id);
        let mut label = item_name.clone();
        self.add_item_or_salvage(rolled, &mut label);
        Ok(label)
    }

    // ========================================================================
    // Bounty Board (Always maintains 3 active random bounties)
    // ========================================================================

    pub fn ensure_bounties(&mut self) {
        self.player.bounties.retain(|b| !b.claimed);
        while self.player.bounties.len() < 3 {
            let b = self.generate_random_bounty();
            self.player.bounties.push(b);
        }
    }

    fn generate_random_bounty(&mut self) -> BountyQuest {
        let mut rng = rand::thread_rng();
        let existing_kinds: HashSet<u8> = self
            .player
            .bounties
            .iter()
            .map(|b| match b.kind {
                BountyKind::KillMonsters => 0,
                BountyKind::KillElites => 1,
                BountyKind::KillBoss => 2,
                BountyKind::EnhanceGear => 3,
                BountyKind::DealCrits => 4,
            })
            .collect();

        let candidates = [
            (0u8, BountyKind::KillMonsters),
            (1u8, BountyKind::KillElites),
            (2u8, BountyKind::KillBoss),
            (3u8, BountyKind::EnhanceGear),
            (4u8, BountyKind::DealCrits),
        ];
        let available: Vec<BountyKind> = candidates
            .iter()
            .filter(|(code, _)| !existing_kinds.contains(code))
            .map(|(_, k)| *k)
            .collect();
        let kind = if available.is_empty() {
            BountyKind::KillMonsters
        } else {
            available[rng.gen_range(0..available.len())]
        };

        let lv = self.player.level.max(1) as u64;
        let seq = self.next_bounty_seq;
        self.next_bounty_seq += 1;

        match kind {
            BountyKind::KillMonsters => {
                let gold = 140 + lv * 35;
                BountyQuest {
                    id: format!("bty_{seq}"),
                    kind,
                    title: "Hạ gục 25 quái vật".to_string(),
                    progress: 0,
                    target: 25,
                    reward_kind: BountyRewardKind::Gold,
                    reward_amount: gold,
                    reward_label: format!("+{gold} Vàng"),
                    claimed: false,
                }
            }
            BountyKind::KillElites => BountyQuest {
                id: format!("bty_{seq}"),
                kind,
                title: "Hạ 3 Quái Tinh Anh".to_string(),
                progress: 0,
                target: 3,
                reward_kind: BountyRewardKind::Potions,
                reward_amount: 3,
                reward_label: "+3 Bình Máu Lớn".to_string(),
                claimed: false,
            },
            BountyKind::KillBoss => BountyQuest {
                id: format!("bty_{seq}"),
                kind,
                title: "Đánh bại 1 Boss Thế Giới".to_string(),
                progress: 0,
                target: 1,
                reward_kind: BountyRewardKind::MysteryBox,
                reward_amount: 1,
                reward_label: "1 Rương Bí Ẩn (Theo Class)".to_string(),
                claimed: false,
            },
            BountyKind::EnhanceGear => {
                let gold = 180 + lv * 40;
                BountyQuest {
                    id: format!("bty_{seq}"),
                    kind,
                    title: "Cường hóa trang bị 2 lần".to_string(),
                    progress: 0,
                    target: 2,
                    reward_kind: BountyRewardKind::Gold,
                    reward_amount: gold,
                    reward_label: format!("+{gold} Vàng"),
                    claimed: false,
                }
            }
            BountyKind::DealCrits => BountyQuest {
                id: format!("bty_{seq}"),
                kind,
                title: "Gây 30 đòn Chí mạng".to_string(),
                progress: 0,
                target: 30,
                reward_kind: BountyRewardKind::Potions,
                reward_amount: 4,
                reward_label: "+4 Bình Máu Nhỏ".to_string(),
                claimed: false,
            },
        }
    }

    fn record_bounty_progress(&mut self, kind: BountyKind, delta: u32) {
        for b in &mut self.player.bounties {
            if !b.claimed && b.kind == kind && b.progress < b.target {
                b.progress = (b.progress + delta).min(b.target);
            }
        }
    }

    pub fn claim_bounty(&mut self, bounty_id: &str) -> Result<String, String> {
        let Some(idx) = self.player.bounties.iter().position(|b| b.id == bounty_id) else {
            return Err("Nhiệm vụ không tồn tại".to_string());
        };
        if self.player.bounties[idx].progress < self.player.bounties[idx].target {
            return Err("Nhiệm vụ chưa hoàn thành!".to_string());
        }
        let b = self.player.bounties.remove(idx);
        let msg = match b.reward_kind {
            BountyRewardKind::Gold => {
                self.player.gold += b.reward_amount;
                format!("Nhận thưởng +{} Vàng!", b.reward_amount)
            }
            BountyRewardKind::Potions => {
                if b.kind == BountyKind::KillElites {
                    self.player.consumables.large_potions += b.reward_amount as u32;
                    format!("Nhận +{} Bình Máu Lớn!", b.reward_amount)
                } else {
                    self.player.consumables.small_potions += b.reward_amount as u32;
                    format!("Nhận +{} Bình Máu Nhỏ!", b.reward_amount)
                }
            }
            BountyRewardKind::MysteryBox => {
                let item_label = self.grant_mystery_box_item(true)?;
                format!("Mở Rương Truy Nã: {item_label}!")
            }
        };
        self.ensure_bounties();
        Ok(msg)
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
            self.ground_traps.clear();
            self.spawn_timer_ms = 500;
            self.spawn_monster();
            self.spawn_monster();
        }
        Ok(())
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

        rects
    }

    pub fn take_snapshot(&mut self) -> GameSnapshot {
        let events = std::mem::take(&mut self.pending_events);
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
        }
    }

    pub fn peek_snapshot(&self) -> GameSnapshot {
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
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_v34_catalog_with_40_skills_and_multi_tier_weapons() {
        let engine = GameEngine::new();
        assert_eq!(engine.catalog.zones.len(), 6);
        assert_eq!(engine.catalog.classes.len(), 5);
        assert_eq!(engine.catalog.skills.len(), 40);
        assert!(engine.catalog.monsters.len() >= 31);
        assert!(engine.catalog.items.len() >= 100);
        assert!(engine.catalog.monster_skills.len() >= 30);
        assert_eq!(engine.player.bounties.len(), 3);
    }

    #[test]
    fn wrong_class_weapon_applies_65_percent_damage_penalty() {
        let mut engine = GameEngine::new();
        engine.select_class("mage").expect("switch to mage");
        // Mage holding Knight's wooden_sword -> incompatible!
        let bad_stats = engine.derived_stats();
        assert!(!bad_stats.weapon_compatible);
        assert!(bad_stats.weapon_warning.is_some());

        let staff = engine.create_inventory_item("mage_t1_staff");
        let staff_id = staff.instance_id.clone();
        engine.player.inventory.push(staff);
        engine.equip_item(&staff_id).expect("equip staff");
        let good_stats = engine.derived_stats();
        assert!(good_stats.weapon_compatible);
        assert!(good_stats.atk > bad_stats.atk * 2);
    }

    #[test]
    fn exponential_exp_curve_and_boss_2_phase_combat() {
        assert_eq!(GameEngine::exp_curve(1), 150);
        assert_eq!(GameEngine::exp_curve(2), (150.0 * 1.28_f64) as u64);

        let mut engine = GameEngine::new();
        engine.summon_world_boss().expect("summon world boss");
        let boss_uid = engine.monsters.iter().find(|m| m.is_boss).unwrap().uid;
        let max_hp = engine.monsters.iter().find(|m| m.uid == boss_uid).unwrap().max_hp;
        // Deal >50% HP -> triggers Phase 1 shield
        engine.deal_damage_to_monster(boss_uid, (max_hp as f32) * 0.60, 0.0, 1.5, 0.0, false, false, false);
        let boss = engine.monsters.iter().find(|m| m.uid == boss_uid).unwrap();
        assert_eq!(boss.boss_phase, 1);
        assert!(boss.shield_hp > 0);
    }

    #[test]
    fn boss_spawns_with_10_tiered_skills_and_elite_gets_3_to_4() {
        let mut engine = GameEngine::new();
        engine.summon_world_boss().expect("summon world boss");
        let boss = engine.monsters.iter().find(|m| m.is_boss).expect("boss exists");
        assert_eq!(boss.skills.len(), 10);

        let def = engine.catalog.monsters[0].clone();
        let elite_skills = engine.assign_monster_skills(&def, true, false, Some(EliteTrait::Armored));
        assert!((3..=4).contains(&elite_skills.len()));

        let normal_skills = engine.assign_monster_skills(&def, false, false, None);
        assert!((1..=2).contains(&normal_skills.len()));
    }

    #[test]
    fn rare_plus_items_roll_affixes_passives_and_reforge() {
        let mut engine = GameEngine::new();
        engine.player.gold = 5000;
        let rare = engine.create_inventory_item("steel_longsword");
        assert_eq!(rare.affixes.len(), 1);
        assert!(rare.weapon_passive.is_some());
        let leg = engine.create_inventory_item("dragon_slayer_blade");
        assert_eq!(leg.affixes.len(), 3);
        assert!(leg.weapon_passive.is_some());

        let id = rare.instance_id.clone();
        engine.player.inventory.push(rare);
        engine.equip_item(&id).expect("equip rare");
        let atk_before = engine.derived_stats().atk;
        let (lv, ok) = engine
            .enhance_equipped(EquipSlot::Weapon)
            .expect("enhance +1");
        assert!(ok && lv == 1);
        assert!(engine.derived_stats().atk > atk_before);

        engine.reforge_equipped(EquipSlot::Weapon).expect("reforge weapon");
    }

    #[test]
    fn bulk_sell_respects_locked_items_and_shop_level_bonus() {
        let mut engine = GameEngine::new();
        engine.player.inventory.clear();
        let mut a = engine.create_inventory_item("wooden_sword");
        a.locked = true;
        let b = engine.create_inventory_item("cloth_tunic");
        let id_a = a.instance_id.clone();
        engine.player.inventory.push(a);
        engine.player.inventory.push(b);

        let (sold_count, gained) = engine.sell_by_rarity(ItemRarity::Common);
        assert_eq!(sold_count, 1);
        assert!(gained > 0);
        assert_eq!(engine.player.inventory.len(), 1);
        assert_eq!(engine.player.inventory[0].instance_id, id_a);
    }

    #[test]
    fn inventory_expansion_shop_upgrade_and_world_boss() {
        let mut engine = GameEngine::new();
        engine.player.gold = 10_000;
        assert_eq!(engine.player.inventory_capacity, 20);
        engine.expand_inventory().expect("expand +8");
        assert_eq!(engine.player.inventory_capacity, 28);

        assert_eq!(engine.shop_level, 1);
        engine.upgrade_shop().expect("shop lv2");
        assert_eq!(engine.shop_level, 2);

        engine.summon_world_boss().expect("summon world boss");
        assert!(engine.monsters.iter().any(|m| m.is_boss));
    }

    #[test]
    fn ultimate_hard_cooldown_blocks_spam_for_60_seconds() {
        let mut engine = GameEngine::new();
        engine.player.rage = 100.0;
        engine.cast_ultimate().expect("first ultimate succeeds");
        assert_eq!(engine.player.ultimate_cooldown_ms, ULTIMATE_HARD_COOLDOWN_MS);
        assert_eq!(engine.player.rage, 0.0);

        engine.player.rage = 100.0;
        assert!(engine.cast_ultimate().is_err());

        engine.tick(ULTIMATE_HARD_COOLDOWN_MS);
        assert_eq!(engine.player.ultimate_cooldown_ms, 0);
        engine.player.rage = 100.0;
        engine.cast_ultimate().expect("second ultimate after 60s succeeds");
    }
}
