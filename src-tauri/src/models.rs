use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EquipSlot {
    Weapon,
    Armor,
    Helmet,
    Boots,
    Ring,
    Amulet,
    Relic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemRarity {
    Common,
    Uncommon,
    Rare,
    Epic,
    Legendary,
    Mythic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WeaponType {
    // Knight
    Sword,
    Greatsword,
    Spear,
    // Archer
    Longbow,
    Crossbow,
    TwinBow,
    // Mage
    Staff,
    Wand,
    Grimoire,
    // Assassin
    Dagger,
    TwinBlades,
    Katana,
    // Summoner
    Scepter,
    SpiritBell,
    AncientTome,
}

impl WeaponType {
    pub fn owner_class(self) -> &'static str {
        match self {
            WeaponType::Sword | WeaponType::Greatsword | WeaponType::Spear => "knight",
            WeaponType::Longbow | WeaponType::Crossbow | WeaponType::TwinBow => "archer",
            WeaponType::Staff | WeaponType::Wand | WeaponType::Grimoire => "mage",
            WeaponType::Dagger | WeaponType::TwinBlades | WeaponType::Katana => "assassin",
            WeaponType::Scepter | WeaponType::SpiritBell | WeaponType::AncientTome => "summoner",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            WeaponType::Sword => "Kiếm",
            WeaponType::Greatsword => "Trọng Kiếm",
            WeaponType::Spear => "Thương",
            WeaponType::Longbow => "Trường Cung",
            WeaponType::Crossbow => "Nỏ",
            WeaponType::TwinBow => "Song Cung",
            WeaponType::Staff => "Trượng",
            WeaponType::Wand => "Đũa Phép",
            WeaponType::Grimoire => "Sách Phép",
            WeaponType::Dagger => "Dao Găm",
            WeaponType::TwinBlades => "Song Đao",
            WeaponType::Katana => "Kiếm Nhật",
            WeaponType::Scepter => "Quyền Trượng",
            WeaponType::SpiritBell => "Chuông Linh Hồn",
            WeaponType::AncientTome => "Cổ Thư",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WeaponPassive {
    FrostStrike,
    VenomEdge,
    ChainLightning,
    BloodCrit,
    ArmorBreak,
    BleedSlash,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MythicPassive {
    /// When HP drops to 0, survive immortal for 2.5s at 1 HP (60s CD)
    UndyingWill,
    /// Each Critical Hit reduces Ultimate hard cooldown by 1s
    CritUltCdr,
    /// Reflect 30% of incoming damage in PvP (15% in PvE)
    PvpThorns,
    /// Deal +35% bonus damage to targets below 35% HP
    Executioner,
    /// 25% chance to echo an active skill cast for 50% damage
    AstralEcho,
    /// Heal 8% HP & gain +15 Rage on kill or heavy crit
    SoulHarvest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AffixKind {
    Lifesteal,
    AttackSpeed,
    GoldFind,
    CritRate,
    CooldownReduction,
    MagicFind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemAffix {
    pub kind: AffixKind,
    pub value: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GemKind {
    Ruby,
    Sapphire,
    Topaz,
    Emerald,
    Amethyst,
}

impl GemKind {
    pub fn label(self) -> &'static str {
        match self {
            GemKind::Ruby => "Hồng Ngọc (Ruby)",
            GemKind::Sapphire => "Lam Ngọc (Sapphire)",
            GemKind::Topaz => "Hoàng Ngọc (Topaz)",
            GemKind::Emerald => "Lục Ngọc (Emerald)",
            GemKind::Amethyst => "Tử Ngọc (Amethyst)",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SocketedGem {
    pub kind: GemKind,
    pub grade: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GemStack {
    pub kind: GemKind,
    pub grade: u8,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TitleDef {
    pub id: String,
    pub name: String,
    pub color: String,
    pub description: String,
    pub condition_kind: String,
    pub condition_target: u64,
    pub bonus_kind: String,
    pub bonus_value: f32,
    pub bonus_label: String,
}

fn default_pet_sheet() -> String {
    "pets_mythic".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PetDef {
    pub id: String,
    pub name: String,
    #[serde(default = "default_pet_sheet")]
    pub sheet: String,
    #[serde(default)]
    pub row: u8,
    pub element: Element,
    pub color: String,
    pub accent_color: String,
    pub unlock_gold: u64,
    pub bonus_kind: String,
    pub base_bonus: f32,
    pub per_level_bonus: f32,
    pub skill_name: String,
    pub skill_mult: f32,
    pub skill_vfx: String,
    pub stage_names: Vec<String>,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PetProgress {
    pub id: String,
    #[serde(default)]
    pub unlocked: bool,
    #[serde(default = "default_req_level")]
    pub level: u32,
    #[serde(default)]
    pub exp: u64,
    #[serde(default = "default_pet_exp_next")]
    pub exp_to_next: u64,
}

fn default_pet_exp_next() -> u64 {
    80
}

impl PetProgress {
    /// 8 Evolution Stages (1..=8) mapped to sprite columns 0..=7:
    /// Lv.1 (Egg), Lv.5, Lv.10, Lv.18, Lv.28, Lv.40, Lv.55, Lv.70 (Ultimate)
    pub fn stage(&self) -> u8 {
        if self.level >= 70 {
            8
        } else if self.level >= 55 {
            7
        } else if self.level >= 40 {
            6
        } else if self.level >= 28 {
            5
        } else if self.level >= 18 {
            4
        } else if self.level >= 10 {
            3
        } else if self.level >= 5 {
            2
        } else {
            1
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PomodoroState {
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub duration_ms: u32,
    #[serde(default)]
    pub remaining_ms: u32,
    #[serde(default)]
    pub completed_sessions: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OfflineRewardSummary {
    pub elapsed_seconds: u64,
    pub gold: u64,
    pub exp: u64,
    pub kills_estimated: u32,
    pub zone_name: String,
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
    Casting,
    Flee,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MonsterSkillKind {
    MeleeSlam,
    Projectile,
    Beam,
    DashKnockback,
    RainAoe,
    GroundTrap,
    Summon,
    Shield,
    LifeDrain,
    BossUltimate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonsterSkillDef {
    pub id: String,
    pub name: String,
    pub kind: MonsterSkillKind,
    pub element: String,
    pub damage_mult: f32,
    pub range: f32,
    pub aoe_radius: f32,
    pub telegraph_ms: u32,
    pub color: String,
    #[serde(default)]
    pub boss_only: bool,
    #[serde(default)]
    pub trait_affinity: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MonsterBehavior {
    Melee,
    Ranged,
    Flying,
    Splitter,
    Treasure,
}

fn default_behavior() -> MonsterBehavior {
    MonsterBehavior::Melee
}

fn default_element() -> String {
    "nature".to_string()
}

fn default_tier() -> u8 {
    1
}

fn default_req_level() -> u32 {
    1
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EliteTrait {
    Armored,
    Enraged,
    Vampiric,
    Swift,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonsterDef {
    pub id: String,
    pub name: String,
    pub sprite_key: String,
    #[serde(default = "default_element")]
    pub element: String,
    #[serde(default = "default_behavior")]
    pub behavior: MonsterBehavior,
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
    pub spawn_weight: u32,
    pub is_boss: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Element {
    Physical,
    Fire,
    Ice,
    Lightning,
    Poison,
    Shadow,
}

impl Default for Element {
    fn default() -> Self {
        Element::Physical
    }
}

impl Element {
    /// Lossy parser that maps legacy biome element strings (`nature`, `water`, `crystal`, `sakura`)
    /// cleanly onto the canonical 6-element RPG system.
    pub fn from_str_lossy(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "fire" | "flame" | "magma" | "volcano" | "sun" => Element::Fire,
            "ice" | "frost" | "water" | "river" => Element::Ice,
            "lightning" | "thunder" | "crystal" | "storm" => Element::Lightning,
            "poison" | "venom" | "nature" | "forest" => Element::Poison,
            "shadow" | "dark" | "void" | "soul" => Element::Shadow,
            _ => Element::Physical,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Element::Physical => "physical",
            Element::Fire => "fire",
            Element::Ice => "ice",
            Element::Lightning => "lightning",
            Element::Poison => "poison",
            Element::Shadow => "shadow",
        }
    }

    #[allow(dead_code)]
    pub fn label(self) -> &'static str {
        match self {
            Element::Physical => "Vật Lý",
            Element::Fire => "Lửa",
            Element::Ice => "Băng",
            Element::Lightning => "Sét",
            Element::Poison => "Độc",
            Element::Shadow => "Bóng Tối",
        }
    }

    /// 6-Element Counter Cycle:
    /// Fire > Ice > Lightning > Poison > Physical > Shadow > Fire
    /// Strong match deals +25% (1.25x); weak match deals -15% (0.85x); neutral is 1.0x.
    pub fn counter_multiplier(atk: Element, def: Element) -> f32 {
        let strong = matches!(
            (atk, def),
            (Element::Fire, Element::Ice)
                | (Element::Ice, Element::Lightning)
                | (Element::Lightning, Element::Poison)
                | (Element::Poison, Element::Physical)
                | (Element::Physical, Element::Shadow)
                | (Element::Shadow, Element::Fire)
        );
        if strong {
            return 1.25;
        }
        let weak = matches!(
            (def, atk),
            (Element::Fire, Element::Ice)
                | (Element::Ice, Element::Lightning)
                | (Element::Lightning, Element::Poison)
                | (Element::Poison, Element::Physical)
                | (Element::Physical, Element::Shadow)
                | (Element::Shadow, Element::Fire)
        );
        if weak {
            0.85
        } else {
            1.0
        }
    }
}

fn default_element_enum() -> Element {
    Element::Physical
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemDef {
    pub id: String,
    pub name: String,
    pub sprite_key: String,
    pub tint: String,
    pub slot: EquipSlot,
    pub rarity: ItemRarity,
    #[serde(default = "default_tier")]
    pub tier: u8,
    #[serde(default = "default_req_level")]
    pub req_level: u32,
    #[serde(default)]
    pub weapon_type: Option<WeaponType>,
    #[serde(default)]
    pub class_req: Option<String>,
    #[serde(default)]
    pub advanced_class_req: Option<String>,
    #[serde(default)]
    pub set_id: Option<String>,
    #[serde(default = "default_element_enum")]
    pub element: Element,
    #[serde(default)]
    pub element_resist: Option<Element>,
    #[serde(default)]
    pub resist_value: f32,
    #[serde(default)]
    pub mythic_passive: Option<MythicPassive>,
    #[serde(default)]
    pub pvp_crit_resist: f32,
    #[serde(default)]
    pub pvp_armor_pen: f32,
    #[serde(default)]
    pub pvp_heal_cut: f32,
    #[serde(default)]
    pub craft_shards: u32,
    #[serde(default)]
    pub craft_honor: u32,
    #[serde(default)]
    pub craft_gold: u64,
    pub atk_bonus: i32,
    pub def_bonus: i32,
    pub hp_bonus: i32,
    pub crit_rate_bonus: f32,
    pub sell_value: u64,
    pub buy_value: u64,
    pub in_shop: bool,
    pub description: String,
}

fn default_environment_theme() -> String {
    "forest".to_string()
}

fn default_boss_id() -> String {
    "slime_king".to_string()
}

fn default_zone_order() -> u32 {
    1
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BiomeEffect {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub monster_def_bonus: f32,
    #[serde(default)]
    pub monster_atk_bonus: f32,
    #[serde(default)]
    pub player_speed_penalty: f32,
    #[serde(default)]
    pub burn_hp_pct: f32,
    #[serde(default)]
    pub magic_find_bonus: f32,
    #[serde(default)]
    pub resist_element: Option<Element>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoneDef {
    pub id: String,
    #[serde(default = "default_zone_order")]
    pub order: u32,
    pub name: String,
    #[serde(default = "default_environment_theme")]
    pub environment: String,
    #[serde(default = "default_element_enum")]
    pub element: Element,
    pub description: String,
    pub min_level: u32,
    pub recommended_level: u32,
    pub monster_ids: Vec<String>,
    #[serde(default = "default_boss_id")]
    pub boss_id: String,
    #[serde(default)]
    pub next_zone_id: Option<String>,
    pub max_monsters: usize,
    pub spawn_interval_ms: u32,
    pub gold_multiplier: f32,
    pub exp_multiplier: f32,
    pub accent_color: String,
    #[serde(default)]
    pub biome_effect: BiomeEffect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StoryQuestKind {
    KillZoneMonsters,
    CollectQuestRelic,
    DefeatZoneBoss,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoryQuestDef {
    pub id: String,
    pub zone_id: String,
    pub stage: u32,
    pub title: String,
    pub description: String,
    pub kind: StoryQuestKind,
    pub target: u32,
    #[serde(default)]
    pub relic_name: Option<String>,
    pub reward_gold: u64,
    pub reward_exp: u64,
    #[serde(default)]
    pub reward_keys: u32,
    #[serde(default)]
    pub unlocks_zone_id: Option<String>,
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
pub struct AdvancedClassDef {
    pub id: String,
    pub base_class: String,
    pub name: String,
    pub title: String,
    pub description: String,
    pub passive_id: String,
    pub passive_name: String,
    pub passive_desc: String,
    pub aura_color: String,
    pub hp_mult: f32,
    pub atk_mult: f32,
    pub def_mult: f32,
    pub crit_rate_bonus: f32,
    pub speed_mult: f32,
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
    #[serde(default)]
    pub preferred_weapons: Vec<WeaponType>,
    #[serde(default = "default_element_enum")]
    pub element: Element,
    #[serde(default)]
    pub advanced_class_req: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillLoadout {
    pub active_skills: Vec<String>,
    pub ultimate_skill: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExpCurveConfig {
    pub base_exp: f64,
    pub early_growth: f64,
    pub pivot_level: u32,
    pub late_growth: f64,
    pub max_exponent_level: u32,
}

fn default_mythic_enhance_cost() -> f64 {
    920.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RarityBaseCost {
    pub common: f64,
    pub uncommon: f64,
    pub rare: f64,
    pub epic: f64,
    pub legendary: f64,
    #[serde(default = "default_mythic_enhance_cost")]
    pub mythic: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceBalanceConfig {
    pub max_level: u8,
    pub stat_per_level: f32,
    pub pity_bonus_per_fail: f32,
    pub rates_above_10: Vec<f32>,
    pub rarity_base_cost: RarityBaseCost,
    pub cost_exponent: f64,
    pub high_tier_cost_step: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpgradeBalanceConfig {
    pub max_skill_level: u8,
    pub skill_base_gold: f64,
    pub skill_gold_growth: f64,
    pub max_talent_level: u8,
    pub talent_base_gold: f64,
    pub talent_gold_growth: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DropGatingConfig {
    pub normal_level_buffer: u32,
    pub boss_level_buffer: u32,
    pub class_bias_chance: f32,
    pub normal_drop_chance: f32,
    pub elite_drop_chance: f32,
    pub boss_drop_chance: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CombatBalanceConfig {
    pub normal_exp_scale: f32,
    pub normal_gold_scale: f32,
    pub common_uncommon_sell_mult: f32,
    pub melee_trap_damage_mult: f32,
    pub melee_aoe_damage_mult: f32,
    pub summon_lifesteal_ratio: f32,
    pub summon_passive_proc_chance: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SummonBalanceDef {
    pub name: String,
    pub hp_mult: f32,
    pub atk_mult: f32,
    pub move_speed: f32,
    pub attack_range: f32,
    pub attack_cooldown_ms: u32,
    pub life_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BalanceConfig {
    pub exp_curve: ExpCurveConfig,
    pub enhance: EnhanceBalanceConfig,
    pub upgrades: UpgradeBalanceConfig,
    pub drop_gating: DropGatingConfig,
    pub combat_balance: CombatBalanceConfig,
    pub summons: HashMap<String, SummonBalanceDef>,
}

impl Default for BalanceConfig {
    fn default() -> Self {
        let mut summons = HashMap::new();
        summons.insert(
            "wolf".to_string(),
            SummonBalanceDef {
                name: "Sói Bóng Đêm".to_string(),
                hp_mult: 0.75,
                atk_mult: 0.82,
                move_speed: 108.0,
                attack_range: 34.0,
                attack_cooldown_ms: 760,
                life_ms: 16000,
            },
        );
        summons.insert(
            "spirit".to_string(),
            SummonBalanceDef {
                name: "Tinh Linh Lửa".to_string(),
                hp_mult: 0.65,
                atk_mult: 0.90,
                move_speed: 70.0,
                attack_range: 136.0,
                attack_cooldown_ms: 960,
                life_ms: 16000,
            },
        );
        summons.insert(
            "golem".to_string(),
            SummonBalanceDef {
                name: "Cổ Thần Golem".to_string(),
                hp_mult: 1.55,
                atk_mult: 1.18,
                move_speed: 54.0,
                attack_range: 44.0,
                attack_cooldown_ms: 1320,
                life_ms: 18000,
            },
        );
        Self {
            exp_curve: ExpCurveConfig {
                base_exp: 150.0,
                early_growth: 1.24,
                pivot_level: 25,
                late_growth: 1.11,
                max_exponent_level: 80,
            },
            enhance: EnhanceBalanceConfig {
                max_level: 15,
                stat_per_level: 0.10,
                pity_bonus_per_fail: 0.12,
                rates_above_10: vec![0.80, 0.65, 0.50, 0.38, 0.28],
                rarity_base_cost: RarityBaseCost {
                    common: 32.0,
                    uncommon: 65.0,
                    rare: 130.0,
                    epic: 260.0,
                    legendary: 480.0,
                    mythic: 920.0,
                },
                cost_exponent: 1.55,
                high_tier_cost_step: 0.35,
            },
            upgrades: UpgradeBalanceConfig {
                max_skill_level: 5,
                skill_base_gold: 160.0,
                skill_gold_growth: 1.9,
                max_talent_level: 20,
                talent_base_gold: 110.0,
                talent_gold_growth: 1.38,
            },
            drop_gating: DropGatingConfig {
                normal_level_buffer: 4,
                boss_level_buffer: 10,
                class_bias_chance: 0.55,
                normal_drop_chance: 0.12,
                elite_drop_chance: 0.45,
                boss_drop_chance: 1.0,
            },
            combat_balance: CombatBalanceConfig {
                normal_exp_scale: 0.45,
                normal_gold_scale: 0.50,
                common_uncommon_sell_mult: 0.70,
                melee_trap_damage_mult: 0.72,
                melee_aoe_damage_mult: 0.78,
                summon_lifesteal_ratio: 0.50,
                summon_passive_proc_chance: 0.35,
            },
            summons,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameCatalog {
    pub zones: Vec<ZoneDef>,
    pub monsters: Vec<MonsterDef>,
    pub items: Vec<ItemDef>,
    pub classes: Vec<ClassDef>,
    #[serde(default)]
    pub advanced_classes: Vec<AdvancedClassDef>,
    pub skills: Vec<SkillDef>,
    #[serde(default)]
    pub monster_skills: Vec<MonsterSkillDef>,
    #[serde(default)]
    pub quests: Vec<StoryQuestDef>,
    #[serde(default)]
    pub titles: Vec<TitleDef>,
    #[serde(default)]
    pub pets: Vec<PetDef>,
    #[serde(default)]
    pub balance: BalanceConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InventoryItem {
    pub instance_id: String,
    pub item_id: String,
    #[serde(default)]
    pub enhance_level: u8,
    #[serde(default)]
    pub enhance_pity: u8,
    #[serde(default)]
    pub affixes: Vec<ItemAffix>,
    #[serde(default)]
    pub weapon_passive: Option<WeaponPassive>,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub max_sockets: u8,
    #[serde(default)]
    pub socketed_gems: Vec<SocketedGem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EquipmentSlots {
    #[serde(default)]
    pub weapon: Option<InventoryItem>,
    #[serde(default)]
    pub armor: Option<InventoryItem>,
    #[serde(default)]
    pub helmet: Option<InventoryItem>,
    #[serde(default)]
    pub boots: Option<InventoryItem>,
    #[serde(default)]
    pub ring: Option<InventoryItem>,
    #[serde(default)]
    pub amulet: Option<InventoryItem>,
    #[serde(default)]
    pub relic: Option<InventoryItem>,
}

impl EquipmentSlots {
    pub fn get(&self, slot: EquipSlot) -> &Option<InventoryItem> {
        match slot {
            EquipSlot::Weapon => &self.weapon,
            EquipSlot::Armor => &self.armor,
            EquipSlot::Helmet => &self.helmet,
            EquipSlot::Boots => &self.boots,
            EquipSlot::Ring => &self.ring,
            EquipSlot::Amulet => &self.amulet,
            EquipSlot::Relic => &self.relic,
        }
    }

    pub fn get_mut(&mut self, slot: EquipSlot) -> &mut Option<InventoryItem> {
        match slot {
            EquipSlot::Weapon => &mut self.weapon,
            EquipSlot::Armor => &mut self.armor,
            EquipSlot::Helmet => &mut self.helmet,
            EquipSlot::Boots => &mut self.boots,
            EquipSlot::Ring => &mut self.ring,
            EquipSlot::Amulet => &mut self.amulet,
            EquipSlot::Relic => &mut self.relic,
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = &InventoryItem> {
        [
            &self.weapon,
            &self.armor,
            &self.helmet,
            &self.boots,
            &self.ring,
            &self.amulet,
            &self.relic,
        ]
        .into_iter()
        .flatten()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetBonusStatus {
    pub set_id: String,
    pub name: String,
    pub count: u8,
    pub bonus_2_active: bool,
    pub bonus_4_active: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TalentLevels {
    #[serde(default)]
    pub might: u8,
    #[serde(default)]
    pub vitality: u8,
    #[serde(default)]
    pub fortune: u8,
    #[serde(default)]
    pub agility: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TalentBranch {
    Might,
    Vitality,
    Fortune,
    Agility,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ConsumableBag {
    #[serde(default)]
    pub small_potions: u32,
    #[serde(default)]
    pub large_potions: u32,
    #[serde(default)]
    pub potion_cooldown_ms: u32,
    #[serde(default)]
    pub atk_buff_remaining_ms: u32,
    #[serde(default)]
    pub luck_buff_remaining_ms: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BountyKind {
    KillMonsters,
    KillElites,
    KillBoss,
    EnhanceGear,
    DealCrits,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BountyRewardKind {
    Gold,
    Potions,
    MysteryBox,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BountyQuest {
    pub id: String,
    pub kind: BountyKind,
    pub title: String,
    pub progress: u32,
    pub target: u32,
    pub reward_kind: BountyRewardKind,
    pub reward_amount: u64,
    pub reward_label: String,
    #[serde(default)]
    pub claimed: bool,
}

// ============================================================================
// V5.0 Campaign, Player Dungeons & LAN PvP Persistent Models
// ============================================================================

fn default_unlocked_zones() -> Vec<String> {
    vec!["slime_forest".to_string()]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CampaignProgress {
    #[serde(default = "default_unlocked_zones")]
    pub unlocked_zones: Vec<String>,
    #[serde(default)]
    pub completed_quest_ids: Vec<String>,
    #[serde(default)]
    pub quest_progress: HashMap<String, u32>,
    #[serde(default)]
    pub active_quest_id: Option<String>,
}

impl Default for CampaignProgress {
    fn default() -> Self {
        Self {
            unlocked_zones: default_unlocked_zones(),
            completed_quest_ids: Vec::new(),
            quest_progress: HashMap::new(),
            active_quest_id: Some("q_forest_1".to_string()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DungeonKind {
    EndlessTower,
    GoldVault,
    BossRush,
}

fn default_dungeon_keys() -> u32 {
    3
}

fn default_max_dungeon_keys() -> u32 {
    10
}

fn default_key_regen_ms() -> u32 {
    900_000
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DungeonProgress {
    #[serde(default = "default_dungeon_keys")]
    pub dungeon_keys: u32,
    #[serde(default = "default_max_dungeon_keys")]
    pub max_dungeon_keys: u32,
    #[serde(default = "default_key_regen_ms")]
    pub key_regen_remaining_ms: u32,
    #[serde(default)]
    pub highest_tower_floor: u32,
    #[serde(default)]
    pub total_clears: u32,
}

impl Default for DungeonProgress {
    fn default() -> Self {
        Self {
            dungeon_keys: default_dungeon_keys(),
            max_dungeon_keys: default_max_dungeon_keys(),
            key_regen_remaining_ms: default_key_regen_ms(),
            highest_tower_floor: 0,
            total_clears: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveDungeonState {
    pub kind: DungeonKind,
    #[serde(default = "default_tier")]
    pub tier: u8,
    pub name: String,
    pub floor: u32,
    pub wave: u32,
    pub total_waves: u32,
    pub time_remaining_ms: Option<u32>,
    pub enemies_killed: u32,
    pub gold_earned: u64,
    pub return_zone_id: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PvpRecord {
    #[serde(default)]
    pub wins: u32,
    #[serde(default)]
    pub losses: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LanRoomMode {
    Pvp,
    Coop,
}

impl Default for LanRoomMode {
    fn default() -> Self {
        LanRoomMode::Pvp
    }
}

fn default_max_players() -> u8 {
    2
}

fn default_player_count() -> u8 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanRoomInfo {
    pub room_name: String,
    pub host_name: String,
    pub class_id: String,
    pub level: u32,
    pub ip: String,
    pub port: u16,
    #[serde(default)]
    pub mode: LanRoomMode,
    #[serde(default)]
    pub coop_kind: Option<DungeonKind>,
    #[serde(default = "default_tier")]
    pub coop_tier: u8,
    #[serde(default = "default_player_count")]
    pub player_count: u8,
    #[serde(default = "default_max_players")]
    pub max_players: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LanPvpPhase {
    Idle,
    Hosting,
    Connected,
    InMatch,
    Finished,
}

impl Default for LanPvpPhase {
    fn default() -> Self {
        LanPvpPhase::Idle
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PvpFighterSnapshot {
    pub name: String,
    pub class_id: String,
    #[serde(default)]
    pub advanced_class: Option<String>,
    #[serde(default)]
    pub rebirth_count: u32,
    pub level: u32,
    pub x: f32,
    pub facing: Facing,
    pub anim_state: HeroAnimState,
    pub hp: i32,
    pub max_hp: i32,
    pub rage: f32,
    pub weapon_type: Option<WeaponType>,
    pub weapon_rarity: Option<ItemRarity>,
    pub weapon_enhance: u8,
    #[serde(default)]
    pub has_legendary: bool,
    #[serde(default)]
    pub has_mythic: bool,
    #[serde(default)]
    pub has_relic: bool,
    #[serde(default)]
    pub has_set4: bool,
    #[serde(default)]
    pub equipped_title: Option<String>,
    #[serde(default)]
    pub equipped_title_color: Option<String>,
    #[serde(default)]
    pub equipped_wing_id: Option<u8>,
    pub element: Element,
    pub ready: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LanTradeState {
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub peer_id: Option<u64>,
    #[serde(default)]
    pub peer_name: String,
    #[serde(default)]
    pub local_items: Vec<InventoryItem>,
    #[serde(default)]
    pub local_gold: u64,
    #[serde(default)]
    pub local_locked: bool,
    #[serde(default)]
    pub local_confirmed: bool,
    #[serde(default)]
    pub peer_items: Vec<InventoryItem>,
    #[serde(default)]
    pub peer_gold: u64,
    #[serde(default)]
    pub peer_locked: bool,
    #[serde(default)]
    pub peer_confirmed: bool,
    #[serde(default)]
    pub status: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LanPvpState {
    pub phase: LanPvpPhase,
    #[serde(default)]
    pub mode: LanRoomMode,
    pub is_host: bool,
    pub local_ip: String,
    pub port: u16,
    pub local_ready: bool,
    pub peer_ready: bool,
    pub local_fighter: Option<PvpFighterSnapshot>,
    pub opponent: Option<PvpFighterSnapshot>,
    #[serde(default)]
    pub coop_peers: Vec<PvpFighterSnapshot>,
    #[serde(default)]
    pub coop_kind: Option<DungeonKind>,
    #[serde(default = "default_tier")]
    pub coop_tier: u8,
    #[serde(default)]
    pub coop_boss_hp_scale: f32,
    #[serde(default)]
    pub trade: LanTradeState,
    #[serde(default)]
    pub is_ghost_match: bool,
    pub discovered_rooms: Vec<LanRoomInfo>,
    pub winner_is_local: Option<bool>,
    pub status_message: String,
    pub match_elapsed_ms: u32,
    pub return_countdown_ms: u32,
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
    pub lifesteal: f32,
    pub gold_find: f32,
    pub magic_find: f32,
    pub cdr: f32,
    pub weapon_compatible: bool,
    pub weapon_warning: Option<String>,
    pub weapon_resonance: Option<String>,
    pub equipped_weapon_type: Option<WeaponType>,
    pub equipped_weapon_passive: Option<WeaponPassive>,
    pub equipped_weapon_enhance: u8,
    pub active_sets: Vec<SetBonusStatus>,
    pub ult_damage_mult: f32,
    pub summon_hp_mult: f32,
    pub summon_speed_mult: f32,
    pub summon_atk_mult: f32,
    pub armor_pen: f32,
    #[serde(default)]
    pub attack_element: Element,
    #[serde(default)]
    pub element_resists: HashMap<String, f32>,
    #[serde(default)]
    pub dodge_rate: f32,
    #[serde(default)]
    pub skill_damage_mult: f32,
    #[serde(default)]
    pub pvp_crit_resist: f32,
    #[serde(default)]
    pub pvp_armor_pen: f32,
    #[serde(default)]
    pub pvp_heal_cut: f32,
    #[serde(default)]
    pub active_mythic_passives: Vec<MythicPassive>,
    #[serde(default)]
    pub has_legendary_gear: bool,
    #[serde(default)]
    pub has_mythic_gear: bool,
    #[serde(default)]
    pub has_relic: bool,
    #[serde(default)]
    pub has_set4_bonus: bool,
    #[serde(default)]
    pub set4_id: Option<String>,
    #[serde(default)]
    pub advanced_class_aura: Option<String>,
    #[serde(default)]
    pub equipped_title_name: Option<String>,
    #[serde(default)]
    pub equipped_title_color: Option<String>,
    #[serde(default)]
    pub exp_bonus: f32,
    #[serde(default)]
    pub gem_fire_bonus: f32,
    #[serde(default)]
    pub gem_ice_slow: f32,
    #[serde(default)]
    pub gem_lightning_chain: f32,
    #[serde(default)]
    pub gem_poison_dot: f32,
    #[serde(default)]
    pub rebirth_required_level: u32,
    #[serde(default)]
    pub max_level_cap: u32,
    #[serde(default)]
    pub undying_ready: bool,
}

fn default_class_id() -> String {
    "knight".to_string()
}

fn default_true() -> bool {
    true
}

fn default_inventory_capacity() -> usize {
    20
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerState {
    pub name: String,
    #[serde(default = "default_class_id")]
    pub class_id: String,
    #[serde(default)]
    pub class_locked: bool,
    #[serde(default)]
    pub rebirth_count: u32,
    #[serde(default)]
    pub breakthrough_points: u32,
    #[serde(default)]
    pub advanced_class: Option<String>,
    #[serde(default)]
    pub relic_shards: u32,
    #[serde(default)]
    pub pvp_honor: u32,
    #[serde(default)]
    pub forge_essence: u64,
    #[serde(default)]
    pub gems: Vec<GemStack>,
    #[serde(default)]
    pub bestiary: HashMap<String, u32>,
    #[serde(default)]
    pub bestiary_claimed_tiers: HashMap<String, u8>,
    #[serde(default)]
    pub unlocked_titles: Vec<String>,
    #[serde(default)]
    pub equipped_title: Option<String>,
    #[serde(default)]
    pub pets: Vec<PetProgress>,
    #[serde(default)]
    pub active_pet_id: Option<String>,
    #[serde(default)]
    pub pomodoro: PomodoroState,
    #[serde(default)]
    pub boss_kills: u32,
    #[serde(default)]
    pub tier5_clears: u32,
    #[serde(default)]
    pub ghost_wins: u32,
    #[serde(default)]
    pub highest_gem_grade: u8,
    #[serde(default)]
    pub undying_cooldown_ms: u32,
    #[serde(default)]
    pub undying_active_ms: u32,
    #[serde(default)]
    pub unlocked_wings: Vec<u8>,
    #[serde(default)]
    pub equipped_wing_id: Option<u8>,
    pub level: u32,
    pub exp: u64,
    pub exp_to_next: u64,
    pub gold: u64,
    pub current_hp: i32,
    #[serde(default)]
    pub rage: f32,
    #[serde(default)]
    pub ultimate_cooldown_ms: u32,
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
    #[serde(default = "default_inventory_capacity")]
    pub inventory_capacity: usize,
    #[serde(default)]
    pub class_loadouts: HashMap<String, SkillLoadout>,
    #[serde(default)]
    pub skill_points: u32,
    #[serde(default)]
    pub skill_levels: HashMap<String, u8>,
    #[serde(default)]
    pub talents: TalentLevels,
    #[serde(default)]
    pub consumables: ConsumableBag,
    #[serde(default)]
    pub bounties: Vec<BountyQuest>,
    #[serde(default)]
    pub campaign: CampaignProgress,
    #[serde(default)]
    pub dungeon: DungeonProgress,
    #[serde(default)]
    pub pvp_record: PvpRecord,
    #[serde(default)]
    pub buff_remaining_ms: u32,
    #[serde(default)]
    pub respawn_remaining_ms: u32,
    pub total_kills: u64,
    pub total_clicks: u64,
}

impl Default for PlayerState {
    fn default() -> Self {
        Self {
            name: "Chiến Binh Taskbar".to_string(),
            class_id: default_class_id(),
            class_locked: false,
            rebirth_count: 0,
            breakthrough_points: 0,
            advanced_class: None,
            relic_shards: 0,
            pvp_honor: 0,
            forge_essence: 0,
            gems: Vec::new(),
            bestiary: HashMap::new(),
            bestiary_claimed_tiers: HashMap::new(),
            unlocked_titles: Vec::new(),
            equipped_title: None,
            pets: Vec::new(),
            active_pet_id: None,
            pomodoro: PomodoroState::default(),
            boss_kills: 0,
            tier5_clears: 0,
            ghost_wins: 0,
            highest_gem_grade: 0,
            undying_cooldown_ms: 0,
            undying_active_ms: 0,
            unlocked_wings: Vec::new(),
            equipped_wing_id: None,
            level: 1,
            exp: 0,
            exp_to_next: 150,
            gold: 80,
            current_hp: 150,
            rage: 0.0,
            ultimate_cooldown_ms: 0,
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
            inventory_capacity: default_inventory_capacity(),
            class_loadouts: HashMap::new(),
            skill_points: 0,
            skill_levels: HashMap::new(),
            talents: TalentLevels::default(),
            consumables: ConsumableBag {
                small_potions: 2,
                large_potions: 0,
                potion_cooldown_ms: 0,
                atk_buff_remaining_ms: 0,
                luck_buff_remaining_ms: 0,
            },
            bounties: Vec::new(),
            campaign: CampaignProgress::default(),
            dungeon: DungeonProgress::default(),
            pvp_record: PvpRecord::default(),
            buff_remaining_ms: 0,
            respawn_remaining_ms: 0,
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
    pub element: String,
    pub behavior: MonsterBehavior,
    pub tint: String,
    pub scale: f32,
    pub y_offset: f32,
    pub level: u32,
    pub x: f32,
    pub facing: Facing,
    pub hp: i32,
    pub max_hp: i32,
    pub shield_hp: i32,
    pub max_shield_hp: i32,
    pub atk: i32,
    pub def: i32,
    pub move_speed: f32,
    pub attack_range: f32,
    pub attack_cooldown_ms: u32,
    pub cooldown_remaining_ms: u32,
    pub hit_flash_ms: u32,
    pub state: MonsterState,
    pub is_boss: bool,
    pub boss_phase: u8,
    pub boss_enraged: bool,
    pub is_elite: bool,
    pub elite_trait: Option<EliteTrait>,
    #[serde(default)]
    pub secondary_trait: Option<EliteTrait>,
    #[serde(default)]
    pub is_tier5_boss: bool,
    pub escape_remaining_ms: Option<u32>,
    pub is_mini_split: bool,
    pub skills: Vec<String>,
    pub skill_cooldown_ms: u32,
    pub casting_skill_id: Option<String>,
    pub casting_skill_name: Option<String>,
    pub casting_skill_kind: Option<MonsterSkillKind>,
    pub casting_color: Option<String>,
    pub casting_remaining_ms: u32,
    pub casting_total_ms: u32,
    pub casting_target_x: f32,
    pub slow_ms: u32,
    pub poison_ms: u32,
    pub poison_dps: i32,
    pub poison_accum_ms: u32,
    pub bleed_ms: u32,
    pub bleed_stacks: u8,
    pub bleed_dps: i32,
    pub bleed_accum_ms: u32,
    pub armor_break_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroundTrap {
    pub uid: u64,
    pub x: f32,
    pub radius: f32,
    pub element: String,
    pub color: String,
    pub damage_per_tick: i32,
    pub tick_accum_ms: u32,
    pub remaining_ms: u32,
    pub max_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LootKind {
    Gold { amount: u64 },
    Item { item: InventoryItem },
    Chest { item: InventoryItem, bonus_gold: u64 },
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
pub struct ShopOffer {
    pub offer_id: String,
    pub item: InventoryItem,
    pub price: u64,
    pub sold: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShopState {
    pub level: u32,
    pub max_level: u32,
    pub offers: Vec<ShopOffer>,
    pub refresh_remaining_ms: u32,
    pub refresh_cost: u64,
    pub upgrade_cost: Option<u64>,
    pub sell_bonus_pct: f32,
    pub potion_cost: u64,
    pub small_potion_cost: u64,
    pub large_potion_cost: u64,
    pub buff_cost: u64,
    pub luck_buff_cost: u64,
    pub mystery_box_cost: u64,
    #[serde(default)]
    pub dungeon_key_cost: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimePhase {
    pub id: String,
    pub name: String,
    pub bonus_desc: String,
    pub hour: u32,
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
    WeaponPassiveProc {
        passive: WeaponPassive,
        from_x: f32,
        target_x: f32,
        label: String,
    },
    MonsterAttackVfx {
        from_x: f32,
        to_x: f32,
        color: String,
    },
    MonsterSkillCast {
        kind: MonsterSkillKind,
        skill_name: String,
        element: String,
        color: String,
        from_x: f32,
        target_x: f32,
        aoe_radius: f32,
        is_boss_ult: bool,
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
    HeroDied {
        x: f32,
        gold_lost: u64,
        respawn_ms: u32,
    },
    HeroRespawned {
        x: f32,
    },
    BossSpawned {
        name: String,
        x: f32,
    },
    BossPhase {
        name: String,
        phase: u8,
        x: f32,
        label: String,
    },
    AutoPotion {
        heal: i32,
        x: f32,
        label: String,
    },
    GoblinEscaped {
        x: f32,
    },
    QuestBanner {
        x: f32,
        label: String,
        color: String,
    },
    PortalOpened {
        x: f32,
        target_zone_name: String,
    },
}

fn default_env_brightness() -> f32 {
    1.0
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvironmentSettings {
    pub visible: bool,
    pub opacity: f32,
    #[serde(default = "default_env_brightness")]
    pub brightness: f32,
}

impl Default for EnvironmentSettings {
    fn default() -> Self {
        Self {
            visible: true,
            opacity: 0.65,
            brightness: 1.0,
        }
    }
}

fn default_boss_key() -> String {
    "Ctrl+Alt+H".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VfxSettings {
    pub fullscreen_enabled: bool,
    pub vfx_opacity: f32,
    #[serde(default)]
    pub focus_mode: bool,
    #[serde(default = "default_true")]
    pub show_wings_aura: bool,
    #[serde(default = "default_boss_key")]
    pub boss_key_hotkey: String,
}

impl Default for VfxSettings {
    fn default() -> Self {
        Self {
            fullscreen_enabled: true,
            vfx_opacity: 0.30,
            focus_mode: false,
            show_wings_aura: true,
            boss_key_hotkey: default_boss_key(),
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
    pub ground_traps: Vec<GroundTrap>,
    pub skill_cooldowns: HashMap<String, u32>,
    pub environment: EnvironmentSettings,
    pub vfx_settings: VfxSettings,
    pub shop: ShopState,
    pub threat_level: u32,
    pub threat_next_ms: u32,
    pub time_phase: TimePhase,
    pub boss_spawn_remaining_ms: u32,
    pub inventory_expand_cost: Option<u64>,
    pub events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,
    pub hero_hit_flash_ms: u32,
    #[serde(default)]
    pub state_revision: u64,
    #[serde(default)]
    pub active_dungeon: Option<ActiveDungeonState>,
    #[serde(default)]
    pub portal_active: bool,
    #[serde(default)]
    pub portal_target_zone_name: Option<String>,
    #[serde(default)]
    pub lan_pvp: LanPvpState,
    #[serde(default)]
    pub pet_x: f32,
    #[serde(default = "default_facing_right")]
    pub pet_facing: Facing,
    #[serde(default)]
    pub pending_offline_reward: Option<OfflineRewardSummary>,
}

fn default_facing_right() -> Facing {
    Facing::Right
}

/// Lightweight 30Hz dynamic delta packet (excludes heavy inventory/shop/loadouts/bounties
/// unless `state_revision` has bumped and `full_snapshot` is attached).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameTickDelta {
    pub state_revision: u64,
    pub player_x: f32,
    pub player_facing: Facing,
    pub player_anim_state: HeroAnimState,
    pub current_hp: i32,
    pub exp: u64,
    pub gold: u64,
    pub rage: f32,
    pub ultimate_cooldown_ms: u32,
    pub respawn_remaining_ms: u32,
    pub atk_buff_remaining_ms: u32,
    pub luck_buff_remaining_ms: u32,
    pub potion_cooldown_ms: u32,
    pub total_kills: u64,
    pub total_clicks: u64,
    pub monsters: Vec<MonsterInstance>,
    pub summons: Vec<SummonInstance>,
    pub loots: Vec<DroppedLoot>,
    pub ground_traps: Vec<GroundTrap>,
    pub skill_cooldowns: HashMap<String, u32>,
    pub threat_level: u32,
    pub threat_next_ms: u32,
    pub boss_spawn_remaining_ms: u32,
    pub shop_refresh_remaining_ms: u32,
    pub events: Vec<CombatEvent>,
    pub paused: bool,
    pub playfield_width: f32,
    pub hero_hit_flash_ms: u32,
    #[serde(default)]
    pub active_dungeon: Option<ActiveDungeonState>,
    #[serde(default)]
    pub portal_active: bool,
    #[serde(default)]
    pub portal_target_zone_name: Option<String>,
    #[serde(default)]
    pub lan_pvp: LanPvpState,
    #[serde(default)]
    pub pet_x: f32,
    #[serde(default = "default_facing_right")]
    pub pet_facing: Facing,
    #[serde(default)]
    pub pomodoro_active: bool,
    #[serde(default)]
    pub pomodoro_remaining_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameTickPacket {
    pub delta: GameTickDelta,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full_snapshot: Option<GameSnapshot>,
}

fn default_shop_level() -> u32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveData {
    pub version: u32,
    pub active_zone_id: String,
    pub player: PlayerState,
    pub next_item_seq: u64,
    #[serde(default)]
    pub next_bounty_seq: u64,
    #[serde(default)]
    pub environment: EnvironmentSettings,
    #[serde(default)]
    pub vfx_settings: VfxSettings,
    #[serde(default = "default_shop_level")]
    pub shop_level: u32,
    #[serde(default)]
    pub last_saved_unix_ms: u64,
    #[serde(default)]
    pub last_active_timestamp: u64,
}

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
