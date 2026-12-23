export type EquipSlot = "weapon" | "armor" | "helmet" | "boots" | "ring" | "amulet";
export type ItemRarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type AffixKind =
  | "lifesteal"
  | "attack_speed"
  | "gold_find"
  | "crit_rate"
  | "cooldown_reduction"
  | "magic_find";
export type Facing = "left" | "right";
export type HeroAnimState = "idle" | "run" | "attack";
export type MonsterState = "idle" | "patrol" | "chase" | "attack" | "casting" | "flee";
export type MonsterSkillKind =
  | "melee_slam"
  | "projectile"
  | "beam"
  | "dash_knockback"
  | "rain_aoe"
  | "ground_trap"
  | "summon"
  | "shield"
  | "life_drain"
  | "boss_ultimate";
export type MonsterBehavior = "melee" | "ranged" | "flying" | "splitter" | "treasure";
export type EliteTrait = "armored" | "enraged" | "vampiric" | "swift";
export type ClassId = "knight" | "archer" | "mage" | "assassin" | "summoner";
export type EnvironmentTheme = "forest" | "cave" | "river" | "sakura" | "desert" | "frost";

export interface MonsterSkillDef {
  id: string;
  name: string;
  kind: MonsterSkillKind;
  element: string;
  damage_mult: number;
  range: number;
  aoe_radius: number;
  telegraph_ms: number;
  color: string;
  boss_only: boolean;
  trait_affinity: string | null;
}

export interface ItemAffix {
  kind: AffixKind;
  value: number;
}

export interface MonsterDef {
  id: string;
  name: string;
  sprite_key: string;
  element: string;
  behavior: MonsterBehavior;
  tint: string;
  scale: number;
  level: number;
  max_hp: number;
  atk: number;
  def: number;
  move_speed: number;
  attack_range: number;
  attack_cooldown_ms: number;
  exp_reward: number;
  gold_min: number;
  gold_max: number;
  spawn_weight: number;
  is_boss: boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  sprite_key: string;
  tint: string;
  slot: EquipSlot;
  rarity: ItemRarity;
  atk_bonus: number;
  def_bonus: number;
  hp_bonus: number;
  crit_rate_bonus: number;
  sell_value: number;
  buy_value: number;
  in_shop: boolean;
  description: string;
}

export interface ZoneDef {
  id: string;
  name: string;
  environment: EnvironmentTheme;
  description: string;
  min_level: number;
  recommended_level: number;
  monster_ids: string[];
  boss_id: string;
  max_monsters: number;
  spawn_interval_ms: number;
  gold_multiplier: number;
  exp_multiplier: number;
  accent_color: string;
}

export interface ClassDef {
  id: ClassId;
  name: string;
  title: string;
  description: string;
  color: string;
  hp_mult: number;
  atk_mult: number;
  def_mult: number;
  crit_rate_bonus: number;
  speed_mult: number;
  attack_range: number;
  default_active_skills: string[];
  default_ultimate_skill: string;
}

export interface SkillDef {
  id: string;
  class_id: ClassId;
  name: string;
  description: string;
  is_ultimate: boolean;
  cooldown_ms: number;
  damage_mult: number;
  aoe_radius: number;
  hits: number;
  guaranteed_crit: boolean;
  heal_percent: number;
  rage_gain: number;
  vfx_type: string;
  summon_kind: string | null;
}

export interface SkillLoadout {
  active_skills: string[];
  ultimate_skill: string;
}

export interface GameCatalog {
  zones: ZoneDef[];
  monsters: MonsterDef[];
  items: ItemDef[];
  classes: ClassDef[];
  skills: SkillDef[];
  monster_skills?: MonsterSkillDef[];
}

export interface InventoryItem {
  instance_id: string;
  item_id: string;
  enhance_level: number;
  affixes: ItemAffix[];
  locked: boolean;
}

export interface EquipmentSlots {
  weapon: InventoryItem | null;
  armor: InventoryItem | null;
  helmet: InventoryItem | null;
  boots: InventoryItem | null;
  ring: InventoryItem | null;
  amulet: InventoryItem | null;
}

export interface DerivedStats {
  max_hp: number;
  atk: number;
  def: number;
  crit_rate: number;
  crit_damage: number;
  speed: number;
  attack_range: number;
  lifesteal: number;
  gold_find: number;
  magic_find: number;
  cdr: number;
}

export interface PlayerState {
  name: string;
  class_id: ClassId;
  level: number;
  exp: number;
  exp_to_next: number;
  gold: number;
  current_hp: number;
  rage: number;
  ultimate_cooldown_ms: number;
  auto_ultimate: boolean;
  base_max_hp: number;
  base_atk: number;
  base_def: number;
  base_crit_rate: number;
  base_crit_damage: number;
  x: number;
  facing: Facing;
  anim_state: HeroAnimState;
  equipment: EquipmentSlots;
  inventory: InventoryItem[];
  inventory_capacity: number;
  class_loadouts: Record<string, SkillLoadout>;
  buff_remaining_ms: number;
  respawn_remaining_ms: number;
  total_kills: number;
  total_clicks: number;
}

export interface SummonInstance {
  uid: number;
  kind: "wolf" | "spirit" | "golem" | string;
  name: string;
  x: number;
  facing: Facing;
  hp: number;
  max_hp: number;
  atk: number;
  move_speed: number;
  attack_range: number;
  attack_cooldown_ms: number;
  cooldown_remaining_ms: number;
  remaining_life_ms: number;
  max_life_ms: number;
  anim_state: HeroAnimState;
}

export interface MonsterInstance {
  uid: number;
  def_id: string;
  name: string;
  sprite_key: string;
  element: string;
  behavior: MonsterBehavior;
  tint: string;
  scale: number;
  y_offset: number;
  level: number;
  x: number;
  facing: Facing;
  hp: number;
  max_hp: number;
  shield_hp: number;
  max_shield_hp: number;
  atk: number;
  def: number;
  move_speed: number;
  attack_range: number;
  attack_cooldown_ms: number;
  cooldown_remaining_ms: number;
  hit_flash_ms: number;
  state: MonsterState;
  is_boss: boolean;
  is_elite: boolean;
  elite_trait: EliteTrait | null;
  escape_remaining_ms: number | null;
  is_mini_split: boolean;
  skills: string[];
  skill_cooldown_ms: number;
  casting_skill_id: string | null;
  casting_skill_name: string | null;
  casting_skill_kind: MonsterSkillKind | null;
  casting_color: string | null;
  casting_remaining_ms: number;
  casting_total_ms: number;
  casting_target_x: number;
}

export interface GroundTrap {
  uid: number;
  x: number;
  radius: number;
  element: string;
  color: string;
  damage_per_tick: number;
  tick_accum_ms: number;
  remaining_ms: number;
  max_ms: number;
}

export type LootKind =
  | { kind: "gold"; amount: number }
  | { kind: "item"; item: InventoryItem }
  | { kind: "chest"; item: InventoryItem; bonus_gold: number };

export interface DroppedLoot {
  uid: number;
  x: number;
  loot: LootKind;
  sprite_key: string;
  tint: string;
  rarity: ItemRarity;
  label: string;
  age_ms: number;
  auto_pickup_ms: number;
}

export interface ShopOffer {
  offer_id: string;
  item: InventoryItem;
  price: number;
  sold: boolean;
}

export interface ShopState {
  level: number;
  max_level: number;
  offers: ShopOffer[];
  refresh_remaining_ms: number;
  refresh_cost: number;
  upgrade_cost: number | null;
  sell_bonus_pct: number;
  potion_cost: number;
  buff_cost: number;
}

export interface TimePhase {
  id: "dawn" | "treasure_hunt" | "elite_wave" | "blood_moon" | string;
  name: string;
  bonus_desc: string;
  hour: number;
}

export type CombatEvent =
  | {
      type: "damage";
      target_uid: number | null;
      x: number;
      amount: number;
      is_crit: boolean;
      is_player_hit: boolean;
      from_click: boolean;
    }
  | {
      type: "skill_cast";
      skill_id: string;
      vfx_type: string;
      caster_x: number;
      target_x: number;
      is_ultimate: boolean;
      label: string;
    }
  | {
      type: "monster_attack_vfx";
      from_x: number;
      to_x: number;
      color: string;
    }
  | {
      type: "monster_skill_cast";
      kind: MonsterSkillKind;
      skill_name: string;
      element: string;
      color: string;
      from_x: number;
      target_x: number;
      aoe_radius: number;
      is_boss_ult: boolean;
    }
  | {
      type: "monster_died";
      uid: number;
      x: number;
      exp: number;
      gold: number;
    }
  | {
      type: "loot_picked_up";
      uid: number;
      x: number;
      label: string;
      rarity: ItemRarity;
    }
  | {
      type: "level_up";
      new_level: number;
      x: number;
    }
  | {
      type: "hero_died";
      x: number;
      gold_lost: number;
      respawn_ms: number;
    }
  | {
      type: "hero_respawned";
      x: number;
    }
  | {
      type: "boss_spawned";
      name: string;
      x: number;
    }
  | {
      type: "goblin_escaped";
      x: number;
    };

export interface EnvironmentSettings {
  visible: boolean;
  opacity: number;
  brightness: number;
}

export interface VfxSettings {
  fullscreen_enabled: boolean;
  vfx_opacity: number;
}

export interface GameSnapshot {
  player: PlayerState;
  derived_stats: DerivedStats;
  active_zone_id: string;
  monsters: MonsterInstance[];
  summons: SummonInstance[];
  loots: DroppedLoot[];
  ground_traps: GroundTrap[];
  skill_cooldowns: Record<string, number>;
  environment: EnvironmentSettings;
  vfx_settings: VfxSettings;
  shop: ShopState;
  threat_level: number;
  threat_next_ms: number;
  time_phase: TimePhase;
  boss_spawn_remaining_ms: number;
  inventory_expand_cost: number | null;
  events: CombatEvent[];
  paused: boolean;
  playfield_width: number;
  hero_hit_flash_ms: number;
}

export interface HitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DockMetrics {
  width: number;
  height: number;
  taskbar_height: number;
  dpi_scale: number;
  popup_open: boolean;
}

export interface VisibilityPayload {
  visible: boolean;
  reason: string;
}
