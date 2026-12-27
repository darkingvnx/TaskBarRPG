export type EquipSlot = "weapon" | "armor" | "helmet" | "boots" | "ring" | "amulet" | "relic";
export type ItemRarity = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";

export type MythicPassive =
  | "undying_will"
  | "crit_ult_cdr"
  | "pvp_thorns"
  | "executioner"
  | "astral_echo"
  | "soul_harvest";

export type WeaponType =
  | "sword"
  | "greatsword"
  | "spear"
  | "longbow"
  | "crossbow"
  | "twin_bow"
  | "staff"
  | "wand"
  | "grimoire"
  | "dagger"
  | "twin_blades"
  | "katana"
  | "scepter"
  | "spirit_bell"
  | "ancient_tome";

export type WeaponPassive =
  | "frost_strike"
  | "venom_edge"
  | "chain_lightning"
  | "blood_crit"
  | "armor_break"
  | "bleed_slash";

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
export type ElementType = "physical" | "fire" | "ice" | "lightning" | "poison" | "shadow";
export type EnvironmentTheme =
  | "forest"
  | "cave"
  | "river"
  | "sakura"
  | "desert"
  | "frost"
  | "volcano"
  | "void"
  | "dungeon";
export type TalentBranch = "might" | "vitality" | "fortune" | "agility";
export type BountyKind =
  | "kill_monsters"
  | "kill_elites"
  | "kill_boss"
  | "enhance_gear"
  | "deal_crits";
export type BountyRewardKind = "gold" | "potions" | "mystery_box";

export type StoryQuestKind =
  | "kill_zone_monsters"
  | "collect_quest_relic"
  | "defeat_zone_boss";

export type DungeonKind = "endless_tower" | "gold_vault" | "boss_rush";
export type LanPvpPhase = "idle" | "hosting" | "connected" | "in_match" | "finished";
export type LanRoomMode = "pvp" | "coop";
export type GemKind = "ruby" | "sapphire" | "topaz" | "emerald" | "amethyst";

export interface SocketedGem {
  kind: GemKind;
  grade: number;
}

export interface GemStack {
  kind: GemKind;
  grade: number;
  count: number;
}

export interface TitleDef {
  id: string;
  name: string;
  color: string;
  description: string;
  condition_kind: string;
  condition_target: number;
  bonus_kind: string;
  bonus_value: number;
  bonus_label: string;
}

export interface PetDef {
  id: string;
  name: string;
  sheet?: "pets_mythic" | "pets_dark" | string;
  row?: number;
  element: ElementType;
  color: string;
  accent_color: string;
  unlock_gold: number;
  bonus_kind: string;
  base_bonus: number;
  per_level_bonus: number;
  skill_name: string;
  skill_mult: number;
  skill_vfx: string;
  stage_names: string[];
  description: string;
}

export interface PetProgress {
  id: string;
  unlocked: boolean;
  level: number;
  exp: number;
  exp_to_next: number;
}

export interface PomodoroState {
  active: boolean;
  duration_ms: number;
  remaining_ms: number;
  completed_sessions: number;
}

export interface OfflineRewardSummary {
  elapsed_seconds: number;
  gold: number;
  exp: number;
  kills_estimated: number;
  zone_name: string;
}

export interface BiomeEffect {
  monster_def_bonus: number;
  monster_atk_bonus: number;
  player_speed_penalty: number;
  burn_dps_pct?: number;
  burn_hp_pct?: number;
  magic_find_bonus: number;
  resist_element: ElementType | null;
  summary: string;
}

export interface StoryQuestDef {
  id: string;
  zone_id: string;
  stage: number;
  title: string;
  description: string;
  kind: StoryQuestKind;
  target: number;
  reward_gold: number;
  reward_exp: number;
  reward_keys: number;
  unlocks_zone_id: string | null;
}

export interface CampaignProgress {
  unlocked_zones: string[];
  completed_quest_ids: string[];
  quest_progress: Record<string, number>;
  active_quest_id: string | null;
}

export interface DungeonProgress {
  dungeon_keys: number;
  max_dungeon_keys: number;
  key_regen_remaining_ms: number;
  highest_tower_floor: number;
  total_clears: number;
}

export interface ActiveDungeonState {
  kind: DungeonKind;
  tier: number;
  name: string;
  floor: number;
  wave: number;
  total_waves: number;
  time_remaining_ms: number | null;
  enemies_killed: number;
  gold_earned: number;
  return_zone_id: string;
}

export interface PvpRecord {
  wins: number;
  losses: number;
}

export interface LanRoomInfo {
  room_name: string;
  host_name: string;
  class_id: ClassId | string;
  level: number;
  ip: string;
  port: number;
  mode?: LanRoomMode;
  coop_kind?: DungeonKind | null;
  coop_tier?: number;
  player_count?: number;
  max_players?: number;
}

export interface PvpFighterSnapshot {
  name: string;
  class_id: ClassId | string;
  advanced_class?: string | null;
  level: number;
  rebirth_count?: number;
  x: number;
  facing: Facing;
  anim_state: HeroAnimState;
  hp: number;
  max_hp: number;
  rage: number;
  weapon_type: WeaponType | null;
  weapon_rarity: ItemRarity | null;
  weapon_enhance: number;
  has_legendary?: boolean;
  has_mythic?: boolean;
  has_relic?: boolean;
  has_set4?: boolean;
  equipped_title?: string | null;
  equipped_title_color?: string | null;
  equipped_wing_id?: number | null;
  element: ElementType;
  ready: boolean;
}

export interface LanTradeState {
  active: boolean;
  peer_id?: number | null;
  peer_name: string;
  local_items: InventoryItem[];
  local_gold: number;
  local_locked: boolean;
  local_confirmed: boolean;
  peer_items: InventoryItem[];
  peer_gold: number;
  peer_locked: boolean;
  peer_confirmed: boolean;
  status: string;
}

export interface LanPvpState {
  phase: LanPvpPhase;
  mode?: LanRoomMode;
  is_host: boolean;
  local_ip: string;
  port: number;
  local_ready: boolean;
  peer_ready: boolean;
  local_fighter: PvpFighterSnapshot | null;
  opponent: PvpFighterSnapshot | null;
  coop_peers?: PvpFighterSnapshot[];
  coop_kind?: DungeonKind | null;
  coop_tier?: number;
  coop_boss_hp_scale?: number;
  trade?: LanTradeState;
  is_ghost_match?: boolean;
  discovered_rooms: LanRoomInfo[];
  winner_is_local: boolean | null;
  status_message: string;
  match_elapsed_ms: number;
  return_countdown_ms: number;
}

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
  tier: number;
  req_level: number;
  weapon_type: WeaponType | null;
  class_req: ClassId | null;
  advanced_class_req?: string | null;
  set_id: "warlord" | "shadow" | "fortune" | string | null;
  element?: ElementType;
  element_resist?: ElementType | null;
  resist_value?: number;
  mythic_passive?: MythicPassive | null;
  pvp_crit_resist?: number;
  pvp_armor_pen?: number;
  pvp_heal_cut?: number;
  craft_shards?: number;
  craft_honor?: number;
  craft_gold?: number;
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
  order?: number;
  name: string;
  environment: EnvironmentTheme;
  element?: ElementType;
  next_zone_id?: string | null;
  biome_effect?: BiomeEffect;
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

export interface AdvancedClassDef {
  id: string;
  base_class: ClassId;
  name: string;
  title: string;
  description: string;
  passive_id: string;
  passive_name: string;
  passive_desc: string;
  aura_color: string;
  hp_bonus_mult: number;
  atk_bonus_mult: number;
  def_bonus_mult: number;
  crit_rate_bonus: number;
  crit_damage_bonus: number;
  speed_bonus: number;
}

export interface SkillDef {
  id: string;
  class_id: ClassId;
  advanced_class_req?: string | null;
  name: string;
  description: string;
  element?: ElementType;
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
  preferred_weapons: WeaponType[];
}

export interface SkillLoadout {
  active_skills: string[];
  ultimate_skill: string;
}

export interface ExpCurveConfig {
  base_exp: number;
  early_growth: number;
  pivot_level: number;
  late_growth: number;
  max_exponent_level: number;
}

export interface RarityBaseCost {
  common: number;
  uncommon: number;
  rare: number;
  epic: number;
  legendary: number;
  mythic?: number;
}

export interface EnhanceBalanceConfig {
  max_level: number;
  stat_per_level: number;
  pity_bonus_per_fail: number;
  rates_above_10: number[];
  rarity_base_cost: RarityBaseCost;
  cost_exponent: number;
  high_tier_cost_step: number;
}

export interface UpgradeBalanceConfig {
  max_skill_level: number;
  skill_base_gold: number;
  skill_gold_growth: number;
  max_talent_level: number;
  talent_base_gold: number;
  talent_gold_growth: number;
}

export interface DropGatingConfig {
  normal_level_buffer: number;
  boss_level_buffer: number;
  class_bias_chance: number;
  normal_drop_chance: number;
  elite_drop_chance: number;
  boss_drop_chance: number;
}

export interface CombatBalanceConfig {
  normal_exp_scale: number;
  normal_gold_scale: number;
  common_uncommon_sell_mult: number;
  melee_trap_damage_mult: number;
  melee_aoe_damage_mult: number;
  summon_lifesteal_ratio: number;
  summon_passive_proc_chance: number;
}

export interface SummonBalanceDef {
  name: string;
  hp_mult: number;
  atk_mult: number;
  move_speed: number;
  attack_range: number;
  attack_cooldown_ms: number;
  life_ms: number;
}

export interface BalanceConfig {
  exp_curve: ExpCurveConfig;
  enhance: EnhanceBalanceConfig;
  upgrades: UpgradeBalanceConfig;
  drop_gating: DropGatingConfig;
  combat_balance: CombatBalanceConfig;
  summons: Record<string, SummonBalanceDef>;
}

export interface GameCatalog {
  zones: ZoneDef[];
  monsters: MonsterDef[];
  items: ItemDef[];
  classes: ClassDef[];
  advanced_classes?: AdvancedClassDef[];
  skills: SkillDef[];
  monster_skills?: MonsterSkillDef[];
  quests?: StoryQuestDef[];
  titles?: TitleDef[];
  pets?: PetDef[];
  balance?: BalanceConfig;
}

export interface InventoryItem {
  instance_id: string;
  item_id: string;
  enhance_level: number;
  enhance_pity?: number;
  affixes: ItemAffix[];
  weapon_passive: WeaponPassive | null;
  locked: boolean;
  max_sockets?: number;
  socketed_gems?: SocketedGem[];
}

export interface EquipmentSlots {
  weapon: InventoryItem | null;
  armor: InventoryItem | null;
  helmet: InventoryItem | null;
  boots: InventoryItem | null;
  ring: InventoryItem | null;
  amulet: InventoryItem | null;
  relic?: InventoryItem | null;
}

export interface SetBonusStatus {
  set_id: string;
  name: string;
  count: number;
  bonus_2_active: boolean;
  bonus_4_active: boolean;
  summary: string;
}

export interface TalentLevels {
  might: number;
  vitality: number;
  fortune: number;
  agility: number;
}

export interface ConsumableBag {
  small_potions: number;
  large_potions: number;
  potion_cooldown_ms: number;
  atk_buff_remaining_ms: number;
  luck_buff_remaining_ms: number;
}

export interface BountyQuest {
  id: string;
  kind: BountyKind;
  title: string;
  progress: number;
  target: number;
  reward_kind: BountyRewardKind;
  reward_amount: number;
  reward_label: string;
  claimed: boolean;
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
  weapon_compatible: boolean;
  weapon_warning: string | null;
  weapon_resonance: string | null;
  equipped_weapon_type: WeaponType | null;
  equipped_weapon_passive: WeaponPassive | null;
  equipped_weapon_enhance: number;
  active_sets: SetBonusStatus[];
  ult_damage_mult: number;
  summon_hp_mult: number;
  summon_speed_mult: number;
  summon_atk_mult: number;
  armor_pen: number;
  attack_element?: ElementType;
  element_resists?: Record<string, number>;
  pvp_crit_resist?: number;
  pvp_armor_pen?: number;
  pvp_heal_cut?: number;
  active_mythic_passives?: MythicPassive[];
  dodge_rate?: number;
  skill_damage_mult?: number;
  has_legendary_gear?: boolean;
  has_mythic_gear?: boolean;
  has_relic?: boolean;
  has_set4_bonus?: boolean;
  set4_id?: string | null;
  advanced_class_aura?: string | null;
  equipped_title_name?: string | null;
  equipped_title_color?: string | null;
  exp_bonus?: number;
  gem_fire_bonus?: number;
  gem_ice_slow?: number;
  gem_lightning_chain?: number;
  gem_poison_dot?: number;
  rebirth_required_level?: number;
  max_level_cap?: number;
  undying_ready?: boolean;
}

export interface PlayerState {
  name: string;
  class_id: ClassId;
  class_locked?: boolean;
  rebirth_count?: number;
  breakthrough_points?: number;
  advanced_class?: string | null;
  relic_shards?: number;
  pvp_honor?: number;
  forge_essence?: number;
  gems?: GemStack[];
  bestiary?: Record<string, number>;
  bestiary_claimed_tiers?: Record<string, number>;
  unlocked_titles?: string[];
  equipped_title?: string | null;
  pets?: PetProgress[];
  active_pet_id?: string | null;
  pomodoro?: PomodoroState;
  boss_kills?: number;
  tier5_clears?: number;
  ghost_wins?: number;
  highest_gem_grade?: number;
  undying_cooldown_ms?: number;
  undying_active_ms?: number;
  unlocked_wings?: number[];
  equipped_wing_id?: number | null;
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
  skill_points: number;
  skill_levels: Record<string, number>;
  talents: TalentLevels;
  consumables: ConsumableBag;
  bounties: BountyQuest[];
  campaign?: CampaignProgress;
  dungeon?: DungeonProgress;
  pvp_record?: PvpRecord;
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
  boss_phase: number;
  boss_enraged: boolean;
  is_tier5_boss?: boolean;
  is_elite: boolean;
  elite_trait: EliteTrait | null;
  secondary_trait?: EliteTrait | null;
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
  slow_ms: number;
  poison_ms: number;
  poison_dps: number;
  poison_accum_ms: number;
  bleed_ms: number;
  bleed_stacks: number;
  bleed_dps: number;
  bleed_accum_ms: number;
  armor_break_ms: number;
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
  small_potion_cost: number;
  large_potion_cost: number;
  buff_cost: number;
  luck_buff_cost: number;
  mystery_box_cost: number;
  dungeon_key_cost?: number;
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
      type: "weapon_passive_proc";
      passive: WeaponPassive;
      from_x: number;
      target_x: number;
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
      type: "boss_phase";
      name: string;
      phase: number;
      x: number;
      label: string;
    }
  | {
      type: "auto_potion";
      heal: number;
      x: number;
      label: string;
    }
  | {
      type: "goblin_escaped";
      x: number;
    }
  | {
      type: "quest_banner";
      x: number;
      label: string;
      color: string;
    }
  | {
      type: "portal_opened";
      x: number;
      target_zone_name: string;
    };

export interface EnvironmentSettings {
  visible: boolean;
  opacity: number;
  brightness: number;
}

export interface VfxSettings {
  fullscreen_enabled: boolean;
  vfx_opacity: number;
  focus_mode?: boolean;
  show_wings_aura?: boolean;
  boss_key_hotkey?: string;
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
  active_dungeon?: ActiveDungeonState | null;
  portal_active?: boolean;
  portal_target_zone_name?: string | null;
  lan_pvp?: LanPvpState;
  pet_x?: number;
  pet_facing?: Facing;
  pending_offline_reward?: OfflineRewardSummary | null;
  events: CombatEvent[];
  paused: boolean;
  playfield_width: number;
  hero_hit_flash_ms: number;
  state_revision?: number;
}

export interface GameTickDelta {
  state_revision: number;
  player_x: number;
  player_facing: Facing;
  player_anim_state: HeroAnimState;
  current_hp: number;
  exp: number;
  gold: number;
  rage: number;
  ultimate_cooldown_ms: number;
  respawn_remaining_ms: number;
  atk_buff_remaining_ms: number;
  luck_buff_remaining_ms: number;
  potion_cooldown_ms: number;
  total_kills: number;
  total_clicks: number;
  monsters: MonsterInstance[];
  summons: SummonInstance[];
  loots: DroppedLoot[];
  ground_traps: GroundTrap[];
  skill_cooldowns: Record<string, number>;
  threat_level: number;
  threat_next_ms: number;
  boss_spawn_remaining_ms: number;
  shop_refresh_remaining_ms: number;
  active_dungeon?: ActiveDungeonState | null;
  portal_active?: boolean;
  portal_target_zone_name?: string | null;
  lan_pvp?: LanPvpState;
  pet_x?: number;
  pet_facing?: Facing;
  pomodoro_active?: boolean;
  pomodoro_remaining_ms?: number;
  events: CombatEvent[];
  paused: boolean;
  playfield_width: number;
  hero_hit_flash_ms: number;
}

export interface GameTickPacket {
  delta: GameTickDelta;
  full_snapshot?: GameSnapshot | null;
}

export interface ActionOutcome {
  snapshot: GameSnapshot;
  message: string;
  success: boolean;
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
