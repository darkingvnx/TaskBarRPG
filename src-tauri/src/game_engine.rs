use rand::Rng;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

use crate::models::{
    ClassDef, CombatEvent, DerivedStats, DroppedLoot, EnvironmentSettings, EquipSlot, Facing,
    GameCatalog, GameSnapshot, HeroAnimState, HitRect, InventoryItem, ItemDef, ItemRarity,
    LootKind, MonsterDef, MonsterInstance, MonsterState, PlayerState, SaveData, SkillDef,
    SkillLoadout, SummonInstance, VfxSettings, ZoneDef,
};

const EMBEDDED_ZONES_JSON: &str = include_str!("../../assets/data/zones.json");
const EMBEDDED_MONSTERS_JSON: &str = include_str!("../../assets/data/monsters.json");
const EMBEDDED_ITEMS_JSON: &str = include_str!("../../assets/data/items.json");
const EMBEDDED_CLASSES_JSON: &str = include_str!("../../assets/data/classes.json");
const EMBEDDED_SKILLS_JSON: &str = include_str!("../../assets/data/skills.json");

const SAVE_VERSION: u32 = 3;
const BASE_HERO_MOVE_SPEED: f32 = 74.0;
const BASE_HERO_ATTACK_COOLDOWN_MS: u32 = 820;
const HERO_ATTACK_ANIM_MS: u32 = 340;
const AUTO_PICKUP_MS: u32 = 5000;
const MAX_INVENTORY_SIZE: usize = 48;
const MAX_ACTIVE_SUMMONS: usize = 4;

pub struct GameEngine {
    pub catalog: GameCatalog,
    zones_map: HashMap<String, ZoneDef>,
    monsters_map: HashMap<String, MonsterDef>,
    items_map: HashMap<String, ItemDef>,
    classes_map: HashMap<String, ClassDef>,
    skills_map: HashMap<String, SkillDef>,

    pub active_zone_id: String,
    pub player: PlayerState,
    pub monsters: Vec<MonsterInstance>,
    pub summons: Vec<SummonInstance>,
    pub loots: Vec<DroppedLoot>,
    pub skill_cooldowns: HashMap<String, u32>,
    pub environment: EnvironmentSettings,
    pub vfx_settings: VfxSettings,
    pub pending_events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,

    hero_attack_cd_ms: u32,
    hero_attack_anim_ms: u32,
    hero_hit_flash_ms: u32,
    hero_regen_accum_ms: u32,
    skill_gcd_ms: u32,
    skill_rotation_idx: usize,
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
            active_zone_id: default_zone,
            player: PlayerState::default(),
            monsters: Vec::new(),
            summons: Vec::new(),
            loots: Vec::new(),
            skill_cooldowns: HashMap::new(),
            environment: EnvironmentSettings::default(),
            vfx_settings: VfxSettings::default(),
            pending_events: Vec::new(),
            paused: false,
            playfield_width: 1280.0,
            hero_attack_cd_ms: 0,
            hero_attack_anim_ms: 0,
            hero_hit_flash_ms: 0,
            hero_regen_accum_ms: 0,
            skill_gcd_ms: 400,
            skill_rotation_idx: 0,
            patrol_target_x: 520.0,
            spawn_timer_ms: 800,
            next_entity_uid: 1,
            next_item_seq: 1,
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
            let stats = engine.derived_stats();
            engine.player.current_hp = stats.max_hp;
        } else {
            engine.ensure_all_class_loadouts();
        }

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

        GameCatalog {
            zones,
            monsters,
            items,
            classes,
            skills,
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
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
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
        self.environment = save.environment;
        self.environment.opacity = self.environment.opacity.clamp(0.0, 1.0);
        self.vfx_settings = save.vfx_settings;
        self.vfx_settings.vfx_opacity = self.vfx_settings.vfx_opacity.clamp(0.10, 0.80);
        self.ensure_all_class_loadouts();
        let stats = self.derived_stats();
        self.player.current_hp = self.player.current_hp.clamp(1, stats.max_hp);
        self.player.rage = self.player.rage.clamp(0.0, 100.0);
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

    pub fn derived_stats(&self) -> DerivedStats {
        let class_def = self.active_class();

        let mut raw_max_hp = self.player.base_max_hp;
        let mut raw_atk = self.player.base_atk;
        let mut raw_def = self.player.base_def;
        let mut crit_rate = self.player.base_crit_rate + class_def.crit_rate_bonus;

        for slot_item in [
            &self.player.equipment.weapon,
            &self.player.equipment.armor,
            &self.player.equipment.ring,
        ]
        .into_iter()
        .flatten()
        {
            if let Some(item_def) = self.items_map.get(&slot_item.item_id) {
                raw_max_hp += item_def.hp_bonus;
                raw_atk += item_def.atk_bonus;
                raw_def += item_def.def_bonus;
                crit_rate += item_def.crit_rate_bonus;
            }
        }

        let max_hp = ((raw_max_hp as f32) * class_def.hp_mult).round() as i32;
        let atk = ((raw_atk as f32) * class_def.atk_mult).round() as i32;
        let def = ((raw_def as f32) * class_def.def_mult).round() as i32;

        DerivedStats {
            max_hp: max_hp.max(20),
            atk: atk.max(1),
            def: def.max(0),
            crit_rate: crit_rate.clamp(0.05, 0.92),
            crit_damage: self.player.base_crit_damage,
            speed: class_def.speed_mult,
            attack_range: class_def.attack_range,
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
        self.skill_gcd_ms = self.skill_gcd_ms.saturating_sub(dt_ms);

        for cd in self.skill_cooldowns.values_mut() {
            *cd = cd.saturating_sub(dt_ms);
        }

        // 1. Spawn monsters in active zone
        self.tick_spawner(dt_ms);

        // 2. Hero AI: move, rotate active skills, auto-ultimate, basic auto-attack
        self.tick_hero(dt_sec);

        // 3. Autonomous Summoner minions (Wolf, Spirit, Golem)
        self.tick_summons(dt_ms, dt_sec);

        // 4. Monster AI
        self.tick_monsters(dt_ms, dt_sec);

        // 5. Dropped loot auto-pickup timer (5 seconds)
        self.tick_loot_auto_pickup(dt_ms);

        // 6. Gentle passive HP regeneration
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

        let min_x = 56.0_f32;
        let max_x = (self.playfield_width - 56.0).max(200.0);
        let mut spawn_x = rng.gen_range(min_x..=max_x);
        if (spawn_x - self.player.x).abs() < 150.0 {
            if self.player.x < self.playfield_width * 0.5 {
                spawn_x = (self.player.x + rng.gen_range(170.0..300.0)).min(max_x);
            } else {
                spawn_x = (self.player.x - rng.gen_range(170.0..300.0)).max(min_x);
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
        let stats = self.derived_stats();
        let move_speed = BASE_HERO_MOVE_SPEED * stats.speed;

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
            let target_uid = self.monsters[idx].uid;
            let target_x = self.monsters[idx].x;
            let dx = target_x - self.player.x;
            self.player.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            // 1. Auto-cast Ultimate when Rage reaches 100%
            if self.player.rage >= 100.0 && self.player.auto_ultimate && self.skill_gcd_ms == 0 {
                let _ = self.cast_ultimate();
                return;
            }

            // 2. Try rotating equipped normal skills when in range (or summon skills)
            if self.skill_gcd_ms == 0 {
                if let Some(skill_id) = self.pick_ready_active_skill(dx.abs(), stats.attack_range) {
                    self.execute_skill(&skill_id, Some(target_uid), false);
                    return;
                }
            }

            // 3. Move into class attack range or perform basic auto-attack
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
            // Summon skills can be cast even while walking toward monsters if summon cap isn't reached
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

        // Assassin shadow strike dashes smoothly toward target
        if skill.id == "assassin_shadow_strike" && primary_pos.is_some() {
            let dash_offset = if target_x >= caster_x { -28.0 } else { 28.0 };
            self.player.x =
                (target_x + dash_offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0));
        }

        // Apply cooldown scaled by SPD
        if !is_ultimate_cast && skill.cooldown_ms > 0 {
            let scaled_cd = ((skill.cooldown_ms as f32) / stats.speed).round().max(900.0) as u32;
            self.skill_cooldowns.insert(skill.id.clone(), scaled_cd);
            self.player.rage = (self.player.rage + skill.rage_gain).min(100.0);
        }

        // Heal hero (and active summons for Summoner's Soul Bolt)
        if skill.heal_percent > 0.0 {
            let heal = ((stats.max_hp as f32) * skill.heal_percent).round().max(5.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(stats.max_hp);
            for s in &mut self.summons {
                let s_heal = ((s.max_hp as f32) * skill.heal_percent).round().max(4.0) as i32;
                s.hp = (s.hp + s_heal).min(s.max_hp);
            }
        }

        // Spawn Summoner minions if applicable
        if let Some(ref kind) = skill.summon_kind {
            if kind == "all" {
                self.spawn_summon("wolf", true);
                self.spawn_summon("spirit", true);
                self.spawn_summon("golem", true);
            } else {
                self.spawn_summon(kind, false);
            }
        }

        // Emit rich VFX event to PixiJS renderer
        self.pending_events.push(CombatEvent::SkillCast {
            skill_id: skill.id.clone(),
            vfx_type: skill.vfx_type.clone(),
            caster_x,
            target_x,
            is_ultimate: is_ultimate_cast || skill.is_ultimate,
            label: skill.name.clone(),
        });

        // Apply skill damage to monsters in AoE radius
        if skill.damage_mult > 0.0 && !self.monsters.is_empty() {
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

            let knockback =
                skill.vfx_type == "shield_bash" || skill.vfx_type == "ice_arrow";

            for _ in 0..skill.hits.max(1) {
                for uid in &target_uids {
                    self.deal_damage_to_monster(
                        *uid,
                        stats.atk as f32 * skill.damage_mult,
                        stats.crit_rate,
                        stats.crit_damage,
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

        // Enforce active summon cap cleanly by replacing oldest summon
        while self.summons.len() >= MAX_ACTIVE_SUMMONS {
            self.summons.remove(0);
        }

        let (name, hp_mult, atk_mult, speed, range, cd_ms, life_ms) = match kind {
            "wolf" => ("Sói Bóng Đêm", 0.75, 0.78, 108.0, 34.0, 760, 16000),
            "spirit" => ("Tinh Linh Lửa", 0.65, 0.88, 70.0, 136.0, 960, 16000),
            "golem" => ("Golem Đá", 1.45, 1.12, 54.0, 44.0, 1320, 18000),
            _ => ("Sói Bóng Đêm", 0.75, 0.78, 108.0, 34.0, 760, 16000),
        };

        let mut rng = rand::thread_rng();
        let offset = rng.gen_range(-34.0..=34.0);
        let spawn_x =
            (self.player.x + offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0));
        let uid = self.alloc_uid();
        let max_hp = ((stats.max_hp as f32) * hp_mult * mult).round().max(35.0) as i32;
        let atk = ((stats.atk as f32) * atk_mult * mult).round().max(5.0) as i32;

        self.summons.push(SummonInstance {
            uid,
            kind: kind.to_string(),
            name: name.to_string(),
            x: spawn_x,
            facing: self.player.facing,
            hp: max_hp,
            max_hp,
            atk,
            move_speed: speed,
            attack_range: range,
            attack_cooldown_ms: cd_ms,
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

            // Pick target monster (spread across monsters if multiple exist)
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
                // Follow hero cleanly in formation when no monsters are alive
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

        self.player.facing = if mx >= caster_x {
            Facing::Right
        } else {
            Facing::Left
        };
        self.player.anim_state = HeroAnimState::Attack;
        self.hero_attack_anim_ms = HERO_ATTACK_ANIM_MS;

        if force_click_crit {
            self.player.total_clicks += 1;
            self.player.rage = (self.player.rage + 10.0).min(100.0);
        } else {
            let scaled_cd = ((BASE_HERO_ATTACK_COOLDOWN_MS as f32) / stats.speed)
                .round()
                .max(360.0) as u32;
            self.hero_attack_cd_ms = scaled_cd;
            self.player.rage = (self.player.rage + 8.0).min(100.0);

            // Emit subtle ranged projectile VFX for ranged classes on basic attack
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
        force_crit: bool,
        from_click: bool,
        knockback: bool,
    ) {
        let Some(pos) = self.monsters.iter().position(|m| m.uid == target_uid) else {
            return;
        };

        let mut rng = rand::thread_rng();
        let is_crit = force_crit || rng.gen::<f32>() < crit_rate;
        let monster_def = self.monsters[pos].def;
        let base_dmg = (raw_atk - monster_def as f32 * 0.45).max(raw_atk * 0.25);
        let variance = rng.gen_range(0.92..=1.08);
        let crit_mult = if is_crit { crit_damage } else { 1.0 };
        let damage = (base_dmg * variance * crit_mult).round().max(1.0) as i32;

        let mx = self.monsters[pos].x;
        self.monsters[pos].hp -= damage;
        self.monsters[pos].hit_flash_ms = 80;

        let push_dist = if knockback {
            28.0
        } else if is_crit {
            9.0
        } else {
            4.5
        };
        let push = if mx >= self.player.x { push_dist } else { -push_dist };
        let max_x = (self.playfield_width - 48.0).max(160.0);
        self.monsters[pos].x = (mx + push).clamp(48.0, max_x);

        self.pending_events.push(CombatEvent::Damage {
            target_uid: Some(target_uid),
            x: mx,
            amount: damage,
            is_crit,
            is_player_hit: false,
            from_click,
        });

        if self.monsters[pos].hp <= 0 {
            let dead = self.monsters.remove(pos);
            self.handle_monster_killed(dead);
        }
    }

    fn handle_monster_killed(&mut self, monster: MonsterInstance) {
        self.player.total_kills += 1;
        self.player.rage = (self.player.rage + 12.0).min(100.0);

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

        self.grant_exp(exp_gain);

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
            self.player.rage = (self.player.rage + 5.0).min(100.0);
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

    pub fn click_monster(&mut self, monster_uid: u64) -> bool {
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
            self.player.current_hp = self.player.current_hp.min(max_hp).max(1);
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
        if self.player.rage < 100.0 {
            return Err("Thanh Nộ chưa đầy 100%".to_string());
        }
        let loadout = self.active_loadout();
        let ult_id = loadout.ultimate_skill;
        self.player.rage = 0.0;
        self.execute_skill(&ult_id, None, true);
        Ok(())
    }

    pub fn set_environment_settings(&mut self, visible: bool, opacity: f32) {
        self.environment.visible = visible;
        self.environment.opacity = opacity.clamp(0.0, 1.0);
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

    pub fn compute_entity_hitboxes(&self, window_height: f64, taskbar_height: f64) -> Vec<HitRect> {
        let hero_h = taskbar_height.max(58.0);
        let hero_top = (window_height - hero_h).max(0.0);
        let mut rects = Vec::with_capacity(1 + self.monsters.len() + self.loots.len());

        rects.push(HitRect {
            x: (self.player.x as f64 - 26.0).max(0.0),
            y: hero_top,
            width: 52.0,
            height: hero_h,
        });

        for m in &self.monsters {
            let half_w = 26.0 * (m.scale as f64);
            let mon_h = (54.0 * (m.scale as f64)).max(taskbar_height);
            rects.push(HitRect {
                x: (m.x as f64 - half_w).max(0.0),
                y: (window_height - mon_h).max(0.0),
                width: half_w * 2.0,
                height: mon_h,
            });
        }

        for l in &self.loots {
            rects.push(HitRect {
                x: (l.x as f64 - 16.0).max(0.0),
                y: (window_height - 36.0).max(0.0),
                width: 32.0,
                height: 36.0,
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
            skill_cooldowns: self.skill_cooldowns.clone(),
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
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
            skill_cooldowns: self.skill_cooldowns.clone(),
            environment: self.environment.clone(),
            vfx_settings: self.vfx_settings.clone(),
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
    fn loads_v2_catalog_with_5_classes_and_25_skills() {
        let engine = GameEngine::new();
        assert_eq!(engine.catalog.zones.len(), 3);
        assert_eq!(engine.catalog.classes.len(), 5);
        assert_eq!(engine.catalog.skills.len(), 25);
        assert!(!engine.monsters.is_empty());
    }

    #[test]
    fn class_switching_and_custom_loadout() {
        let mut engine = GameEngine::new();
        engine.select_class("mage").expect("switch to mage");
        assert_eq!(engine.player.class_id, "mage");
        engine
            .set_skill_loadout(
                "mage",
                vec![
                    "mage_fireball".to_string(),
                    "mage_lightning".to_string(),
                    "mage_arcane_missiles".to_string(),
                ],
                "mage_ult_meteor".to_string(),
            )
            .expect("valid custom mage loadout");
        let loadout = engine.player.class_loadouts.get("mage").unwrap();
        assert_eq!(loadout.active_skills.len(), 3);
    }

    #[test]
    fn summoner_ultimate_spawns_three_independent_minions() {
        let mut engine = GameEngine::new();
        engine.select_class("summoner").expect("switch to summoner");
        engine.player.rage = 100.0;
        engine.cast_ultimate().expect("cast summoner ult");
        assert_eq!(engine.summons.len(), 3);
        assert_eq!(engine.player.rage, 0.0);
        // Tick summons to verify AI updates without panic
        engine.tick(33);
    }

    #[test]
    fn click_monster_deals_guaranteed_crit() {
        let mut engine = GameEngine::new();
        let target_uid = engine.monsters[0].uid;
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
        assert!(is_crit && from_click && amount > 0);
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
}
