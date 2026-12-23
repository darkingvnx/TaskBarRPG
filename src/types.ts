export type EquipSlot = "weapon" | "armor" | "ring";
export type ItemRarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type Facing = "left" | "right";
export type HeroAnimState = "idle" | "run" | "attack";
export type MonsterState = "idle" | "patrol" | "chase" | "attack";
export type ClassId = "knight" | "archer" | "mage" | "assassin" | "summoner";
export type EnvironmentTheme = "forest" | "cave" | "river";

export interface DropEntry {
  item_id: string;
  weight: number;
}

export interface MonsterDef {
  id: string;
  name: string;
  sprite_key: string;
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
  drop_chance: number;
  spawn_weight: number;
  is_boss: boolean;
  drop_table: DropEntry[];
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
}

export interface InventoryItem {
  instance_id: string;
  item_id: string;
}

export interface EquipmentSlots {
  weapon: InventoryItem | null;
  armor: InventoryItem | null;
  ring: InventoryItem | null;
}

export interface DerivedStats {
  max_hp: number;
  atk: number;
  def: number;
  crit_rate: number;
  crit_damage: number;
  speed: number;
  attack_range: number;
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
  class_loadouts: Record<string, SkillLoadout>;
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
  tint: string;
  scale: number;
  level: number;
  x: number;
  facing: Facing;
  hp: number;
  max_hp: number;
  atk: number;
  def: number;
  move_speed: number;
  attack_range: number;
  attack_cooldown_ms: number;
  cooldown_remaining_ms: number;
  hit_flash_ms: number;
  state: MonsterState;
  is_boss: boolean;
}

export type LootKind =
  | { kind: "gold"; amount: number }
  | { kind: "item"; item_id: string }
  | { kind: "chest"; item_id: string; bonus_gold: number };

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
      type: "hero_respawned";
      x: number;
    };

export interface EnvironmentSettings {
  visible: boolean;
  opacity: number;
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
  skill_cooldowns: Record<string, number>;
  environment: EnvironmentSettings;
  vfx_settings: VfxSettings;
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
