use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EquipSlot {
    Weapon,
    Armor,
    Ring,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemRarity {
    Common,
    Uncommon,
    Rare,
    Epic,
    Legendary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Facing {
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HeroAnimState {
    Idle,
    Run,
    Attack,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MonsterState {
    Idle,
    Patrol,
    Chase,
    Attack,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DropEntry {
    pub item_id: String,
    pub weight: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonsterDef {
    pub id: String,
    pub name: String,
    pub sprite_key: String,
    pub tint: String,
    pub scale: f32,
    pub level: u32,
    pub max_hp: i32,
    pub atk: i32,
    pub def: i32,
    pub move_speed: f32,
    pub attack_range: f32,
    pub attack_cooldown_ms: u32,
    pub exp_reward: u64,
    pub gold_min: u64,
    pub gold_max: u64,
    pub drop_chance: f32,
    pub spawn_weight: u32,
    pub is_boss: bool,
    pub drop_table: Vec<DropEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemDef {
    pub id: String,
    pub name: String,
    pub sprite_key: String,
    pub tint: String,
    pub slot: EquipSlot,
    pub rarity: ItemRarity,
    pub atk_bonus: i32,
    pub def_bonus: i32,
    pub hp_bonus: i32,
    pub crit_rate_bonus: f32,
    pub sell_value: u64,
    pub buy_value: u64,
    pub in_shop: bool,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoneDef {
    pub id: String,
    pub name: String,
    #[serde(default = "default_environment_theme")]
    pub environment: String,
    pub description: String,
    pub min_level: u32,
    pub recommended_level: u32,
    pub monster_ids: Vec<String>,
    pub max_monsters: usize,
    pub spawn_interval_ms: u32,
    pub gold_multiplier: f32,
    pub exp_multiplier: f32,
    pub accent_color: String,
}

fn default_environment_theme() -> String {
    "forest".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassDef {
    pub id: String,
    pub name: String,
    pub title: String,
    pub description: String,
    pub color: String,
    pub hp_mult: f32,
    pub atk_mult: f32,
    pub def_mult: f32,
    pub crit_rate_bonus: f32,
    pub speed_mult: f32,
    pub attack_range: f32,
    pub default_active_skills: Vec<String>,
    pub default_ultimate_skill: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillDef {
    pub id: String,
    pub class_id: String,
    pub name: String,
    pub description: String,
    pub is_ultimate: bool,
    pub cooldown_ms: u32,
    pub damage_mult: f32,
    pub aoe_radius: f32,
    pub hits: u32,
    pub guaranteed_crit: bool,
    pub heal_percent: f32,
    pub rage_gain: f32,
    pub vfx_type: String,
    pub summon_kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillLoadout {
    pub active_skills: Vec<String>,
    pub ultimate_skill: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameCatalog {
    pub zones: Vec<ZoneDef>,
    pub monsters: Vec<MonsterDef>,
    pub items: Vec<ItemDef>,
    pub classes: Vec<ClassDef>,
    pub skills: Vec<SkillDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InventoryItem {
    pub instance_id: String,
    pub item_id: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EquipmentSlots {
    pub weapon: Option<InventoryItem>,
    pub armor: Option<InventoryItem>,
    pub ring: Option<InventoryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DerivedStats {
    pub max_hp: i32,
    pub atk: i32,
    pub def: i32,
    pub crit_rate: f32,
    pub crit_damage: f32,
    pub speed: f32,
    pub attack_range: f32,
}

fn default_class_id() -> String {
    "knight".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerState {
    pub name: String,
    #[serde(default = "default_class_id")]
    pub class_id: String,
    pub level: u32,
    pub exp: u64,
    pub exp_to_next: u64,
    pub gold: u64,
    pub current_hp: i32,
    #[serde(default)]
    pub rage: f32,
    #[serde(default = "default_true")]
    pub auto_ultimate: bool,
    pub base_max_hp: i32,
    pub base_atk: i32,
    pub base_def: i32,
    pub base_crit_rate: f32,
    pub base_crit_damage: f32,
    pub x: f32,
    pub facing: Facing,
    pub anim_state: HeroAnimState,
    pub equipment: EquipmentSlots,
    pub inventory: Vec<InventoryItem>,
    #[serde(default)]
    pub class_loadouts: HashMap<String, SkillLoadout>,
    pub total_kills: u64,
    pub total_clicks: u64,
}

impl Default for PlayerState {
    fn default() -> Self {
        Self {
            name: "Chiến Binh Taskbar".to_string(),
            class_id: default_class_id(),
            level: 1,
            exp: 0,
            exp_to_next: 100,
            gold: 50,
            current_hp: 150,
            rage: 0.0,
            auto_ultimate: true,
            base_max_hp: 120,
            base_atk: 14,
            base_def: 4,
            base_crit_rate: 0.12,
            base_crit_damage: 1.85,
            x: 180.0,
            facing: Facing::Right,
            anim_state: HeroAnimState::Idle,
            equipment: EquipmentSlots::default(),
            inventory: Vec::new(),
            class_loadouts: HashMap::new(),
            total_kills: 0,
            total_clicks: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SummonInstance {
    pub uid: u64,
    pub kind: String,
    pub name: String,
    pub x: f32,
    pub facing: Facing,
    pub hp: i32,
    pub max_hp: i32,
    pub atk: i32,
    pub move_speed: f32,
    pub attack_range: f32,
    pub attack_cooldown_ms: u32,
    pub cooldown_remaining_ms: u32,
    pub remaining_life_ms: u32,
    pub max_life_ms: u32,
    pub anim_state: HeroAnimState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonsterInstance {
    pub uid: u64,
    pub def_id: String,
    pub name: String,
    pub sprite_key: String,
    pub tint: String,
    pub scale: f32,
    pub level: u32,
    pub x: f32,
    pub facing: Facing,
    pub hp: i32,
    pub max_hp: i32,
    pub atk: i32,
    pub def: i32,
    pub move_speed: f32,
    pub attack_range: f32,
    pub attack_cooldown_ms: u32,
    pub cooldown_remaining_ms: u32,
    pub hit_flash_ms: u32,
    pub state: MonsterState,
    pub is_boss: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LootKind {
    Gold { amount: u64 },
    Item { item_id: String },
    Chest { item_id: String, bonus_gold: u64 },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DroppedLoot {
    pub uid: u64,
    pub x: f32,
    pub loot: LootKind,
    pub sprite_key: String,
    pub tint: String,
    pub rarity: ItemRarity,
    pub label: String,
    pub age_ms: u32,
    pub auto_pickup_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CombatEvent {
    Damage {
        target_uid: Option<u64>,
        x: f32,
        amount: i32,
        is_crit: bool,
        is_player_hit: bool,
        from_click: bool,
    },
    SkillCast {
        skill_id: String,
        vfx_type: String,
        caster_x: f32,
        target_x: f32,
        is_ultimate: bool,
        label: String,
    },
    MonsterDied {
        uid: u64,
        x: f32,
        exp: u64,
        gold: u64,
    },
    LootPickedUp {
        uid: u64,
        x: f32,
        label: String,
        rarity: ItemRarity,
    },
    LevelUp {
        new_level: u32,
        x: f32,
    },
    HeroRespawned {
        x: f32,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvironmentSettings {
    pub visible: bool,
    pub opacity: f32,
}

impl Default for EnvironmentSettings {
    fn default() -> Self {
        Self {
            visible: true,
            opacity: 0.55,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VfxSettings {
    pub fullscreen_enabled: bool,
    pub vfx_opacity: f32,
}

impl Default for VfxSettings {
    fn default() -> Self {
        Self {
            fullscreen_enabled: true,
            vfx_opacity: 0.35,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameSnapshot {
    pub player: PlayerState,
    pub derived_stats: DerivedStats,
    pub active_zone_id: String,
    pub monsters: Vec<MonsterInstance>,
    pub summons: Vec<SummonInstance>,
    pub loots: Vec<DroppedLoot>,
    pub skill_cooldowns: HashMap<String, u32>,
    pub environment: EnvironmentSettings,
    pub vfx_settings: VfxSettings,
    pub events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,
    pub hero_hit_flash_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveData {
    pub version: u32,
    pub active_zone_id: String,
    pub player: PlayerState,
    pub next_item_seq: u64,
    #[serde(default)]
    pub environment: EnvironmentSettings,
    #[serde(default)]
    pub vfx_settings: VfxSettings,
}

/// Logical CSS-pixel rectangle in the overlay window coordinate system used
/// by Rust's Win32 dynamic click-through cursor hit-tester.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct HitRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl HitRect {
    pub fn contains(&self, px: f64, py: f64) -> bool {
        px >= self.x
            && px <= self.x + self.width
            && py >= self.y
            && py <= self.y + self.height
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockMetrics {
    pub width: f64,
    pub height: f64,
    pub taskbar_height: f64,
    pub dpi_scale: f64,
    pub popup_open: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisibilityPayload {
    pub visible: bool,
    pub reason: String,
}
