import { CanvasSource, Texture } from "pixi.js";
import { assetManifest, type Animated4x3Set, type BiomeTextureSet } from "./assetManifest";
import type {
  ClassId,
  EquipSlot,
  GemKind,
  ItemDef,
  ItemRarity,
  MonsterSkillKind,
  WeaponType,
} from "../types";

/**
 * SpriteManager v7.2 — Loads, preprocesses (auto white-background flood-fill removal
 * + 1px edge feathering), smart-slices, auto-trims, and caches all 9 Pixel Art Sprite Sheets:
 *   1. heroes_base.png   (5x1: knight, archer, mage, assassin, summoner)
 *   2. heroes_adv_1.png  (5x1: paladin, sniper, archmage, phantom_blade, ancient_overlord)
 *   3. heroes_adv_2.png  (5x1: berserker, shadow_hunter, necromancer, venom_lord, spirit_master)
 *   4. monsters_sheet.png (8x8 = 64 monsters & bosses)
 *   5. vfx_sheet.png      (8x8 = 64 skill VFX & banners)
 *   6. icons_sheet.png    (10x10 = 100 gear, gem & consumable icons)
 *   7. pets_mythic.png    (8x8 = 8 Mythic pet species x 8 evolution stages)
 *   8. pets_dark.png      (8x8 = 8 Dark Mythic pet species x 8 evolution stages)
 *   9. wings_sheet.png    (8x8 = 64 animated pixel-art wings)
 *
 * Memory-safe for WebView2: each trimmed cell is downscaled cleanly with nearest-neighbor
 * to a compact max dimension (44-112px) and source full-res canvases are released immediately.
 */

export const WING_THEMES: { row: number; name: string; color: string }[] = [
  { row: 0, name: "Thiên Thần", color: "#fde047" },
  { row: 1, name: "Hỏa Phượng", color: "#fb923c" },
  { row: 2, name: "Băng Tuyết", color: "#38bdf8" },
  { row: 3, name: "Lôi Phong", color: "#a5f3fc" },
  { row: 4, name: "Thiên Nhiên", color: "#4ade80" },
  { row: 5, name: "Ác Quỷ", color: "#ef4444" },
  { row: 6, name: "Hư Không", color: "#c084fc" },
  { row: 7, name: "Thần Thoại", color: "#f43f5e" },
];

export const PET_STAGE_LEVELS = [1, 5, 10, 18, 28, 40, 55, 70] as const;

export function petLevelToStage(level: number): number {
  if (level >= 70) return 8;
  if (level >= 55) return 7;
  if (level >= 40) return 6;
  if (level >= 28) return 5;
  if (level >= 18) return 4;
  if (level >= 10) return 3;
  if (level >= 5) return 2;
  return 1;
}

const HERO_BASE_IDS = ["knight", "archer", "mage", "assassin", "summoner"] as const;
const HERO_ADV1_IDS = ["paladin", "sniper", "archmage", "phantom_blade", "ancient_overlord"] as const;
const HERO_ADV2_IDS = ["berserker", "shadow_hunter", "necromancer", "venom_lord", "spirit_master"] as const;

// 64 Monster Grid (8x8): Row 0 Forest, Row 1 Cave, Row 2 River, Row 3 Sakura,
// Row 4 Desert, Row 5 Frost, Row 6 Dungeon/Treasure, Row 7 Bosses
const MONSTER_ID_TO_CELL: Record<string, [number, number]> = {
  // Row 0: Forest (0: Mushroom, 1: Rabbit, 2: Wolf, 3: Goblin, 4: Shaman, 5: Treant, 6: Moss Golem, 7: Bear)
  slime_green: [0, 0],
  forest_wisp: [2, 0],
  slime_splitter: [1, 0],
  goblin_archer: [3, 0],
  // Row 1: Crystal Cave (0: Bat, 1: Crystal Slime, 2: Beetle, 3: Kobold, 4: Spider, 5: Golem, 6: Drake, 7: Behemoth)
  goblin_raider: [3, 1],
  crystal_bat: [0, 1],
  goblin_shaman: [4, 0],
  crystal_mite: [2, 1],
  // Row 2: Mystic River (0: Water Slime, 1: Crab, 2: Frog, 3: Murloc, 4: Serpent, 5: Elemental, 6: Hydra, 7: Leviathan)
  skeleton_warrior: [1, 2],
  river_wraith: [5, 2],
  skeleton_mage: [3, 2],
  bone_hulk: [4, 2],
  // Row 3: Sakura Meadow (0: Sakura Spirit, 1: Fox, 2: Kappa, 3: Tengu, 4: Samurai, 5: Sakura Treant, 6: Nine-Tails, 7: Sakura Dragon)
  sakura_slime: [0, 3],
  petal_sprite: [1, 3],
  oni_archer: [3, 3],
  blossom_mimic: [5, 3],
  // Row 4: Golden Desert (0: Scarab, 1: Viper, 2: Mummy, 3: Bandit, 4: Scorpion, 5: Sand Golem, 6: Anubis, 7: Sphinx)
  sand_raider: [2, 4],
  dune_scarab: [0, 4],
  sun_acolyte: [6, 4],
  sand_ooze: [4, 4],
  // Row 5: Frosty Peak (0: Ice Wisp, 1: Owl, 2: Frost Wolf, 3: Ice Golem, 4: Frost Knight, 5: Frost Drake, 6: Yeti, 7: Frost Dragon)
  frost_knight: [4, 5],
  ice_wisp: [0, 5],
  glacial_mage: [6, 5],
  snow_golemlet: [3, 5],
  // Row 6: Dungeon, Volcano, Void & Treasure (0-2: Goblins, 3: Armored Goblin, 4: Gargoyle, 5: Dark Knight, 6: Manticore, 7: Shadow Demon)
  treasure_goblin: [1, 6],
  chest_mimic: [2, 6],
  magma_hound: [6, 6],
  ember_imp: [4, 6],
  lava_golem: [6, 0],
  cinder_wisp: [3, 4],
  void_stalker: [7, 6],
  rift_eye: [4, 1],
  abyssal_knight: [5, 6],
  shadow_leech: [1, 1],
  // Row 7: World Bosses & Tier III-V Bosses
  // (0: Red Dragon, 1: Forest Titan, 2: Lich, 3: Kraken, 4: Phoenix, 5: Void Overlord, 6: Seraph, 7: Demon Lord)
  slime_king: [1, 7],
  crystal_dragon: [7, 1],
  leviathan: [7, 2],
  sakura_kitsune: [6, 3],
  pharaoh_sphinx: [7, 4],
  frost_wyrm: [7, 5],
  magma_overlord: [0, 7],
  void_emperor: [5, 7],
};

// Fallback by sprite_key if a custom/new monster ID appears
const MONSTER_SPRITE_KEY_TO_CELL: Record<string, [number, number]> = {
  mushroom: [0, 0],
  forest_wolf: [2, 0],
  slime: [1, 1],
  goblin: [3, 0],
  crystal_golem: [5, 1],
  crystal_bat: [0, 1],
  river_crab: [1, 2],
  river_merfolk: [3, 2],
  kitsune_mask: [1, 3],
  sakura_spirit: [0, 3],
  sakura_oni: [4, 3],
  mummy: [2, 4],
  scorpion: [4, 4],
  desert_acolyte: [6, 4],
  frost_brute: [6, 5],
  frost_knight: [4, 5],
  ice_wisp: [0, 5],
  slime_king: [1, 7],
  dragon: [0, 7],
  leviathan: [7, 2],
  sakura_boss: [6, 3],
  sphinx: [7, 4],
  frost_wyrm: [7, 5],
};

// 64 VFX Grid (8x8): Row 0 Physical, Row 1 Ranged, Row 2 Fire, Row 3 Ice,
// Row 4 Lightning, Row 5 Holy, Row 6 Shadow/Poison, Row 7 Circles/LevelUp
const VFX_KEY_TO_CELL: Record<string, [number, number]> = {
  // Player skill vfx_type (all 23 unique types in skills.json)
  slash_wave: [0, 0],
  shield_bash: [6, 0],
  whirlwind: [3, 0],
  holy_aura: [3, 5],
  arrow_pierce: [6, 1],
  multishot: [4, 1],
  ice_arrow: [1, 1],
  wind_burst: [5, 0],
  fireball: [0, 2],
  frost_nova: [1, 3],
  lightning: [0, 4],
  arcane_bolt: [3, 1],
  shadow_strike: [4, 6],
  poison_fan: [1, 6],
  mirage_slash: [1, 0],
  soul_bolt: [2, 6],
  summon_pulse: [3, 7],
  void_collapse: [3, 6],
  // Ultimates
  ult_holy_sword: [1, 5],
  ult_arrow_rain: [7, 1],
  ult_meteor: [3, 2],
  ult_phantom_dance: [2, 0],
  ult_summon_golem: [0, 7],
  // Impact / auxiliary / special keys
  fire_explosion: [1, 2],
  fire_pillar: [2, 2],
  fire_ring: [4, 2],
  magma_burst: [6, 2],
  solar_nova: [7, 2],
  ice_lance: [0, 3],
  ice_spikes: [2, 3],
  ice_tornado: [3, 3],
  ice_beam: [5, 3],
  icicle_rain: [6, 3],
  ice_shatter: [7, 3],
  thunder_orb: [1, 4],
  chain_lightning: [2, 4],
  sky_thunder: [3, 4],
  shock_ring: [4, 4],
  lightning_beam: [5, 4],
  storm_cloud: [6, 4],
  plasma_burst: [7, 4],
  holy_pillar: [0, 5],
  holy_cross: [2, 5],
  radiant_star: [4, 5],
  angel_wings_burst: [5, 5],
  halo_ring: [6, 5],
  divine_flash: [7, 5],
  shadow_orb: [0, 6],
  poison_puddle: [5, 6],
  life_drain_beam: [6, 6],
  shadow_claw: [7, 6],
  magic_circle_blue: [0, 7],
  magic_circle_fire: [1, 7],
  magic_circle_nature: [2, 7],
  magic_circle_arcane: [3, 7],
  level_up: [4, 7],
  buff_up: [5, 7],
  barrier: [6, 7],
  cosmic_burst: [7, 7],
  crit_star: [7, 0],
  spear_thrust: [4, 0],
};

// 100 Icon Grid (10x10): Direct UI indices for currency, gems, consumables, keys, chests, eggs
export const UI_ICON_INDEX = {
  gem_ruby: 80,
  gem_sapphire: 81,
  gem_topaz: 82,
  gem_emerald: 83,
  gem_amethyst: 84,
  diamond: 85,
  solar_crest: 86,
  forge_essence: 87,
  relic_shard: 88,
  pvp_honor: 89,
  small_potion: 90,
  large_potion: 91,
  luck_buff: 92,
  atk_buff: 93,
  shadow_potion: 94,
  silver_key: 95,
  dungeon_key: 96,
  iron_chest: 97,
  gold_chest: 98,
  pet_egg: 99,
  // Slot defaults
  slot_weapon: 2,
  slot_armor: 51,
  slot_helmet: 60,
  slot_boots: 66,
  slot_ring: 71,
  slot_amulet: 74,
  slot_relic: 78,
} as const;

export function getGemIconIndex(kind: GemKind): number {
  switch (kind) {
    case "ruby":
      return UI_ICON_INDEX.gem_ruby;
    case "sapphire":
      return UI_ICON_INDEX.gem_sapphire;
    case "topaz":
      return UI_ICON_INDEX.gem_topaz;
    case "emerald":
      return UI_ICON_INDEX.gem_emerald;
    case "amethyst":
      return UI_ICON_INDEX.gem_amethyst;
  }
}

export function getSlotDefaultIconIndex(slot: EquipSlot): number {
  switch (slot) {
    case "weapon":
      return UI_ICON_INDEX.slot_weapon;
    case "armor":
      return UI_ICON_INDEX.slot_armor;
    case "helmet":
      return UI_ICON_INDEX.slot_helmet;
    case "boots":
      return UI_ICON_INDEX.slot_boots;
    case "ring":
      return UI_ICON_INDEX.slot_ring;
    case "amulet":
      return UI_ICON_INDEX.slot_amulet;
    case "relic":
      return UI_ICON_INDEX.slot_relic;
  }
}

function rarityTierIdx(rarity: ItemRarity, tier = 1): number {
  switch (rarity) {
    case "common":
      return 0;
    case "uncommon":
      return 1;
    case "rare":
      return 2;
    case "epic":
      return 3;
    case "legendary":
      return 4;
    case "mythic":
      return 5;
    default:
      return Math.min(5, Math.max(0, tier - 1));
  }
}

export function getWeaponIconIndex(wt: WeaponType, rarity: ItemRarity = "rare"): number {
  const r = rarityTierIdx(rarity);
  switch (wt) {
    // Row 0 (Knight: 0-4 swords, 5-8 greatswords, 9 winged spear)
    case "sword":
      return r >= 5 ? 8 : r >= 4 ? 7 : r >= 3 ? 6 : r >= 2 ? 2 : r >= 1 ? 1 : 0;
    case "greatsword":
      return r >= 5 ? 8 : r >= 4 ? 7 : r >= 3 ? 6 : r >= 2 ? 5 : 4;
    case "spear":
      return r >= 3 ? 9 : 3;
    // Row 1 (Archer: 10-12 bows, 13-14/19 crossbows, 15 gold bow, 16 twin bow, 17-18 venom/shadow bows)
    case "longbow":
      return r >= 5 ? 18 : r >= 4 ? 15 : r >= 3 ? 17 : r >= 2 ? 12 : r >= 1 ? 11 : 10;
    case "crossbow":
      return r >= 4 ? 19 : r >= 2 ? 14 : 13;
    case "twin_bow":
      return r >= 4 ? 18 : r >= 3 ? 17 : 16;
    // Row 2 (Mage: 20-25/29 staves & wands, 26-28 grimoires)
    case "staff":
      return r >= 5 ? 29 : r >= 4 ? 24 : r >= 3 ? 25 : r >= 2 ? 22 : 20;
    case "wand":
      return r >= 4 ? 24 : r >= 3 ? 23 : r >= 2 ? 22 : 21;
    case "grimoire":
      return r >= 4 ? 28 : r >= 2 ? 27 : 26;
    // Row 3 (Assassin: 30-32/34 daggers, 33/35/38 twin blades, 36/37/39 katanas)
    case "dagger":
      return r >= 4 ? 34 : r >= 2 ? 32 : r >= 1 ? 31 : 30;
    case "twin_blades":
      return r >= 4 ? 38 : r >= 2 ? 35 : 33;
    case "katana":
      return r >= 4 ? 39 : r >= 2 ? 37 : 36;
    // Row 4 (Summoner: 40-43/49 scepters, 44-46 spirit bells, 47-48 ancient tomes)
    case "scepter":
      return r >= 5 ? 49 : r >= 4 ? 42 : r >= 3 ? 43 : r >= 2 ? 41 : 40;
    case "spirit_bell":
      return r >= 4 ? 46 : r >= 2 ? 45 : 44;
    case "ancient_tome":
      return r >= 3 ? 48 : 47;
  }
}

const CLASS_PORTRAIT_INDEX: Record<string, number> = {
  knight: 0,
  berserker: 1,
  paladin: 2,
  archer: 3,
  sniper: 4,
  assassin: 5,
  phantom_blade: 6,
  venom_lord: 7,
  mage: 8,
  archmage: 9,
  necromancer: 10,
  summoner: 11,
  spirit_master: 12,
  ancient_overlord: 13,
  shadow_hunter: 15,
};

const BOSS_PORTRAIT_INDEX: Record<string, number> = {
  magma_overlord: 0,
  boss_red_dragon: 0,
  boss_lich_king: 1,
  boss_demon_lord: 2,
  leviathan: 3,
  boss_kraken: 3,
  slime_king: 4,
  lava_golem: 4,
  boss_stone_golem: 4,
  boss_angel_paladin: 5,
  sun_acolyte: 6,
  boss_anubis_warrior: 6,
  frost_wyrm: 7,
  boss_frost_dragon: 7,
  crystal_dragon: 8,
  boss_crystal_beast: 8,
  sakura_kitsune: 9,
  boss_kitsune_nine_tails: 9,
  pharaoh_sphinx: 10,
  boss_manticore: 10,
  boss_phoenix: 11,
  void_emperor: 12,
  boss_void_beast: 12,
  abyssal_knight: 15,
};

function resolveV8ItemIcon(def: ItemDef): { sheet: string; index: number } | null {
  const tier4 = Math.min(3, Math.max(0, Math.floor((rarityTierIdx(def.rarity, def.tier) * 4) / 6)));
  if (def.slot === "weapon" && def.weapon_type) {
    switch (def.weapon_type) {
      case "sword":
      case "greatsword":
        return { sheet: "icons_weapons_melee_ranged", index: tier4 };
      case "dagger":
      case "twin_blades":
      case "katana":
        return { sheet: "icons_weapons_melee_ranged", index: 4 + tier4 };
      case "longbow":
      case "twin_bow":
        return { sheet: "icons_weapons_melee_ranged", index: 8 + tier4 };
      case "crossbow":
        return { sheet: "icons_weapons_melee_ranged", index: 12 + tier4 };
      case "staff":
      case "wand":
        return { sheet: "icons_weapons_magic", index: tier4 };
      case "spirit_bell":
      case "grimoire":
        return { sheet: "icons_weapons_magic", index: 4 + tier4 };
      case "scepter":
      case "ancient_tome":
        return { sheet: "icons_weapons_magic", index: 8 + tier4 };
      case "spear":
        return { sheet: "icons_weapons_magic", index: 12 + tier4 };
    }
  }
  if (def.slot === "armor") {
    if (def.class_req === "mage" || def.class_req === "summoner") {
      return { sheet: "icons_armor_sets", index: 8 + tier4 };
    }
    if (def.class_req === "archer" || def.class_req === "assassin") {
      return { sheet: "icons_armor_sets", index: 4 + tier4 };
    }
    return { sheet: "icons_armor_sets", index: tier4 };
  }
  if (def.slot === "ring") {
    const r = rarityTierIdx(def.rarity, def.tier);
    return { sheet: "icons_rings_relics", index: Math.min(7, r) };
  }
  if (def.slot === "amulet") {
    return { sheet: "icons_rings_relics", index: 8 + tier4 };
  }
  if (def.slot === "relic") {
    return { sheet: "icons_rings_relics", index: 12 + tier4 };
  }
  return null;
}

const V8_UI_ICON_MAP: Record<number, { sheet: string; index: number }> = {
  [UI_ICON_INDEX.diamond]: { sheet: "icons_items_loot", index: 6 },
  [UI_ICON_INDEX.forge_essence]: { sheet: "icons_rings_relics", index: 12 },
  [UI_ICON_INDEX.relic_shard]: { sheet: "icons_rings_relics", index: 13 },
  [UI_ICON_INDEX.pvp_honor]: { sheet: "icons_rings_relics", index: 15 },
  [UI_ICON_INDEX.small_potion]: { sheet: "icons_items_loot", index: 0 },
  [UI_ICON_INDEX.large_potion]: { sheet: "icons_items_loot", index: 1 },
  [UI_ICON_INDEX.shadow_potion]: { sheet: "icons_items_loot", index: 2 },
  [UI_ICON_INDEX.atk_buff]: { sheet: "icons_items_loot", index: 3 },
  [UI_ICON_INDEX.luck_buff]: { sheet: "icons_items_loot", index: 3 },
  [UI_ICON_INDEX.silver_key]: { sheet: "icons_items_loot", index: 8 },
  [UI_ICON_INDEX.dungeon_key]: { sheet: "icons_items_loot", index: 8 },
  [UI_ICON_INDEX.pet_egg]: { sheet: "icons_items_loot", index: 11 },
};

export function getItemIconIndex(def: ItemDef): number {
  const r = rarityTierIdx(def.rarity, def.tier);
  if (def.slot === "weapon" && def.weapon_type) {
    return getWeaponIconIndex(def.weapon_type, def.rarity);
  }
  switch (def.slot) {
    case "armor": {
      if (def.class_req === "mage" || def.class_req === "summoner") return r >= 3 ? 57 : 56;
      if (def.class_req === "archer") return 54;
      if (def.class_req === "assassin") return 55;
      if (r >= 5) return 53;
      if (r >= 4) return 52;
      if (r >= 2) return 51;
      return 50;
    }
    case "helmet": {
      if (def.class_req === "mage" || def.class_req === "summoner") return 64;
      if (def.class_req === "archer") return 62;
      if (def.class_req === "assassin") return 63;
      return r >= 3 ? 61 : 60;
    }
    case "boots":
      return r >= 3 ? 66 : 67;
    case "ring":
      return r >= 4 ? 73 : r >= 3 ? 72 : r >= 2 ? 71 : 70;
    case "amulet":
      return r >= 4 ? 76 : r >= 2 ? 75 : 74;
    case "relic":
      return r >= 5 || def.id.includes("astral") || def.id.includes("warlord") ? 79 : 78;
    default:
      return 0;
  }
}

export function getMonsterSkillVfxCell(kind: MonsterSkillKind, element: string): [number, number] {
  const el = element.toLowerCase();
  switch (kind) {
    case "melee_slam":
      return [6, 0];
    case "projectile":
      if (el === "fire") return [0, 2];
      if (el === "ice" || el === "water") return [0, 3];
      if (el === "lightning") return [1, 4];
      if (el === "poison" || el === "nature") return [5, 1];
      return [0, 6];
    case "beam":
      if (el === "ice" || el === "water") return [5, 3];
      if (el === "lightning") return [5, 4];
      if (el === "fire") return [5, 2];
      return [6, 6];
    case "dash_knockback":
      return [2, 0];
    case "rain_aoe":
      if (el === "fire") return [3, 2];
      if (el === "ice" || el === "water") return [6, 3];
      if (el === "lightning") return [3, 4];
      return [7, 1];
    case "ground_trap":
      return el === "fire" ? [6, 2] : [5, 6];
    case "summon":
      return [3, 7];
    case "shield":
      return [3, 5];
    case "life_drain":
      return [6, 6];
    case "boss_ultimate":
      if (el === "fire") return [7, 2];
      if (el === "ice" || el === "water") return [7, 3];
      if (el === "lightning") return [7, 4];
      if (el === "shadow" || el === "void") return [7, 7];
      return [7, 5];
  }
}

/** Auto-resolves a fitting pixel-art wing ID (0..63) when player hasn't manually picked one. */
export function resolveAutoWingId(opts: {
  classId: ClassId;
  advancedClass: string | null;
  rebirthCount: number;
  weaponEnhance: number;
  hasSet4: boolean;
  hasLegendary: boolean;
  hasMythic: boolean;
  hasRelic: boolean;
  equippedWingId?: number | null;
}): number | null {
  if (opts.equippedWingId !== undefined && opts.equippedWingId !== null) {
    return Math.max(0, Math.min(63, opts.equippedWingId));
  }
  const tier =
    opts.hasMythic || opts.hasRelic
      ? 3
      : opts.rebirthCount > 0 || Boolean(opts.advancedClass)
        ? 2
        : opts.hasSet4 || opts.weaponEnhance >= 12 || opts.hasLegendary
          ? 1
          : 0;
  if (tier === 0) return null;

  // Choose theme row by Advanced Class (or Base Class)
  let row = 0;
  switch (opts.advancedClass) {
    case "paladin":
      row = 0; // Angel
      break;
    case "berserker":
      row = 1; // Fire/Phoenix
      break;
    case "sniper":
      row = 3; // Wind/Lightning
      break;
    case "shadow_hunter":
      row = 6; // Void
      break;
    case "archmage":
      row = 2; // Ice/Arcane
      break;
    case "necromancer":
      row = 5; // Demon
      break;
    case "phantom_blade":
      row = 6; // Void
      break;
    case "venom_lord":
      row = 4; // Nature
      break;
    case "ancient_overlord":
      row = 7; // Mythic
      break;
    case "spirit_master":
      row = 0; // Angel
      break;
    default:
      if (opts.classId === "knight") row = 0;
      else if (opts.classId === "archer") row = 4;
      else if (opts.classId === "mage") row = 2;
      else if (opts.classId === "assassin") row = 6;
      else row = 1;
      break;
  }

  if (tier >= 3) {
    return opts.hasMythic ? 63 : row * 8 + 7;
  }
  if (tier === 2) {
    return row * 8 + (opts.hasLegendary ? 5 : 3);
  }
  return row * 8 + 1;
}

interface SlicedCell {
  texture: Texture;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Checks 4 image corners; if background is solid white (R>240, G>240, B>240, A>200),
 * performs BFS flood-fill from the outer border to set transparent alpha = 0 and applies
 * light 1px edge defringing so pixel art stays razor-sharp against the dark Windows Taskbar.
 */
function preprocessToOffscreen(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const isSolidWhite = (x: number, y: number): boolean => {
    const i = (y * w + x) * 4;
    return d[i + 3] > 200 && d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240;
  };

  if (
    isSolidWhite(0, 0) &&
    isSolidWhite(w - 1, 0) &&
    isSolidWhite(0, h - 1) &&
    isSolidWhite(w - 1, h - 1)
  ) {
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const pushIfWhite = (x: number, y: number) => {
      const idx = y * w + x;
      if (visited[idx]) return;
      const p = idx * 4;
      if (d[p + 3] === 0 || (d[p] > 235 && d[p + 1] > 235 && d[p + 2] > 235)) {
        visited[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < w; x++) {
      pushIfWhite(x, 0);
      pushIfWhite(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      pushIfWhite(0, y);
      pushIfWhite(w - 1, y);
    }

    while (head < tail) {
      const cur = queue[head++];
      d[cur * 4 + 3] = 0;
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (cx > 0) pushIfWhite(cx - 1, cy);
      if (cx + 1 < w) pushIfWhite(cx + 1, cy);
      if (cy > 0) pushIfWhite(cx, cy - 1);
      if (cy + 1 < h) pushIfWhite(cx, cy + 1);
    }

    // 1px light edge defringing on pixels bordering cleared white background
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (visited[idx]) continue;
        const p = idx * 4;
        if (d[p + 3] === 0) continue;
        if (
          visited[idx - 1] ||
          visited[idx + 1] ||
          visited[idx - w] ||
          visited[idx + w]
        ) {
          if (d[p] > 218 && d[p + 1] > 218 && d[p + 2] > 218) {
            d[p + 3] = Math.round(d[p + 3] * 0.35);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  return canvas;
}

/**
 * Finds clean vertical split seams for 5-column horizontal hero sheets so outstretched
 * weapons (like Knight/Paladin/Berserker swords) are never clipped at uniform x = w/5.
 */
function findHeroColumnBounds(
  canvas: HTMLCanvasElement,
  cols: number,
  yStart: number,
  yEnd: number
): [number, number][] {
  const w = canvas.width;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return Array.from({ length: cols }, (_, c) => [
      Math.round((c * w) / cols),
      Math.round(((c + 1) * w) / cols),
    ]);
  }
  const bandH = Math.max(1, yEnd - yStart);
  const data = ctx.getImageData(0, yStart, w, bandH).data;

  const colOccupancy = new Uint32Array(w);
  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let y = 0; y < bandH; y += 2) {
      if (data[(y * w + x) * 4 + 3] > 24) count++;
    }
    colOccupancy[x] = count;
  }

  const cuts: number[] = [0];
  const searchRadius = Math.round(w * 0.085);
  for (let i = 1; i < cols; i++) {
    const nominal = Math.round((i * w) / cols);
    const minX = Math.max(cuts[i - 1] + 60, nominal - searchRadius);
    const maxX = Math.min(w - 60, nominal + searchRadius);
    let bestX = nominal;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let x = minX; x <= maxX; x++) {
      // Slight tie-breaker favoring proximity to nominal seam when occupancy is equal (e.g., 0)
      const score = colOccupancy[x] * 1000 + Math.abs(x - nominal);
      if (score < bestScore) {
        bestScore = score;
        bestX = x;
      }
    }
    cuts.push(bestX);
  }
  cuts.push(w);

  const bounds: [number, number][] = [];
  for (let i = 0; i < cols; i++) {
    bounds.push([cuts[i], cuts[i + 1]]);
  }
  return bounds;
}

/** Extracts, auto-trims, and compactly downscales a single cell into a nearest-neighbor Pixi Texture. */
function sliceTrimmedCell(
  srcCanvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  maxDim: number,
  keepCanvas = false
): SlicedCell | null {
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!srcCtx || sw <= 0 || sh <= 0) return null;

  const rx = Math.max(0, Math.floor(sx));
  const ry = Math.max(0, Math.floor(sy));
  const rw = Math.min(srcCanvas.width - rx, Math.ceil(sw));
  const rh = Math.min(srcCanvas.height - ry, Math.ceil(sh));
  if (rw <= 0 || rh <= 0) return null;

  const data = srcCtx.getImageData(rx, ry, rw, rh).data;
  let minX = rw;
  let minY = rh;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < rh; y++) {
    const rowOff = y * rw;
    for (let x = 0; x < rw; x++) {
      if (data[(rowOff + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const trimW = maxX - minX + 1;
  const trimH = maxY - minY + 1;
  const scale = Math.min(1, maxDim / Math.max(trimW, trimH));
  const outW = Math.max(1, Math.round(trimW * scale));
  const outH = Math.max(1, Math.round(trimH * scale));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const outCtx = out.getContext("2d");
  if (!outCtx) return null;
  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(srcCanvas, rx + minX, ry + minY, trimW, trimH, 0, 0, outW, outH);

  const source = new CanvasSource({
    resource: out,
    scaleMode: "nearest",
    antialias: false,
    autoGenerateMipmaps: false,
  });
  const texture = new Texture({ source });

  return {
    texture,
    canvas: keepCanvas ? out : out,
    width: outW,
    height: outH,
  };
}

class SpriteManagerImpl {
  private initPromise: Promise<void> | null = null;
  private ready = false;

  private heroCells = new Map<string, SlicedCell>();
  private monsterCells: (SlicedCell | null)[] = [];
  private vfxCells: (SlicedCell | null)[] = [];
  private iconCells: (SlicedCell | null)[] = [];
  private petMythicCells: (SlicedCell | null)[] = [];
  private petDarkCells: (SlicedCell | null)[] = [];
  private wingCells: (SlicedCell | null)[] = [];

  private dataUrlCache = new Map<string, string>();
  private onReadyListeners: Array<() => void> = [];

  get isReady(): boolean {
    return this.ready;
  }

  onReady(cb: () => void): void {
    if (this.ready) {
      cb();
    } else {
      this.onReadyListeners.push(cb);
    }
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.loadAllSheets().then(() => {
      this.ready = true;
      for (const cb of this.onReadyListeners) {
        try {
          cb();
        } catch {
          // ignore listener error
        }
      }
      this.onReadyListeners = [];
    });
    return this.initPromise;
  }

  private async loadAllSheets(): Promise<void> {
    await Promise.all([
      assetManifest.init(),
      this.loadHeroSheet("/sprites/heroes_base.png", HERO_BASE_IDS),
      this.loadHeroSheet("/sprites/heroes_adv_1.png", HERO_ADV1_IDS),
      this.loadHeroSheet("/sprites/heroes_adv_2.png", HERO_ADV2_IDS),
      this.loadGridSheet("/sprites/monsters_sheet.png", 8, 8, 96, this.monsterCells),
      this.loadGridSheet("/sprites/vfx_sheet.png", 8, 8, 104, this.vfxCells),
      this.loadGridSheet("/sprites/icons_sheet.png", 10, 10, 44, this.iconCells),
      this.loadGridSheet("/sprites/pets_mythic.png", 8, 8, 72, this.petMythicCells),
      this.loadGridSheet("/sprites/pets_dark.png", 8, 8, 72, this.petDarkCells),
      this.loadGridSheet("/sprites/wings_sheet.png", 8, 8, 88, this.wingCells),
    ]);
  }

  private async loadHeroSheet(url: string, ids: readonly string[]): Promise<void> {
    try {
      const img = await loadImage(url);
      if (!img) return;
      const src = preprocessToOffscreen(img);
      const yStart = Math.floor(src.height * 0.14);
      const yEnd = Math.floor(src.height * 0.80);
      const bounds = findHeroColumnBounds(src, ids.length, yStart, yEnd);
      for (let i = 0; i < ids.length; i++) {
        const [x0, x1] = bounds[i];
        const cell = sliceTrimmedCell(src, x0, yStart, x1 - x0, yEnd - yStart, 112, true);
        if (cell) {
          this.heroCells.set(ids[i], cell);
        }
      }
      // Release full-size source canvas immediately to keep WebView2 RAM low
      src.width = 1;
      src.height = 1;
    } catch {
      // Safe fallback to procedural hero rig
    }
  }

  private async loadGridSheet(
    url: string,
    cols: number,
    rows: number,
    maxDim: number,
    target: (SlicedCell | null)[]
  ): Promise<void> {
    try {
      const img = await loadImage(url);
      if (!img) return;
      const src = preprocessToOffscreen(img);
      const cellW = src.width / cols;
      const cellH = src.height / rows;
      target.length = cols * rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          target[r * cols + c] = sliceTrimmedCell(
            src,
            c * cellW,
            r * cellH,
            cellW,
            cellH,
            maxDim,
            true
          );
        }
      }
      src.width = 1;
      src.height = 1;
    } catch {
      // Safe fallback to procedural visuals
    }
  }

  private toCachedDataUrl(cacheKey: string, cell: SlicedCell | null | undefined, size = 40): string | null {
    if (!cell) return null;
    const hit = this.dataUrlCache.get(cacheKey);
    if (hit) return hit;

    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    const pad = 2;
    const avail = size - pad * 2;
    const scale = Math.min(avail / cell.width, avail / cell.height);
    const dw = Math.max(1, Math.round(cell.width * scale));
    const dh = Math.max(1, Math.round(cell.height * scale));
    const dx = Math.floor((size - dw) / 2);
    const dy = Math.floor((size - dh) / 2);
    ctx.drawImage(cell.canvas, dx, dy, dw, dh);
    const url = c.toDataURL("image/png");
    this.dataUrlCache.set(cacheKey, url);
    return url;
  }

  // ---- 1. 15 Hero Classes (v8 4x3 AnimatedSprite + legacy fallback) ----

  getFallbackTexture(): Texture {
    return assetManifest.getFallbackTexture();
  }

  getHeroAnim(classId: string, advancedClass?: string | null): Animated4x3Set | null {
    const m = assetManifest.data?.classes;
    if (!m) return null;
    if (advancedClass && m[advancedClass]) {
      const anim = assetManifest.get4x3Sync(m[advancedClass]);
      if (anim) return anim;
    }
    return m[classId] ? assetManifest.get4x3Sync(m[classId]) : null;
  }

  getHeroTexture(classId: string, advancedClass?: string | null): Texture | null {
    const anim = this.getHeroAnim(classId, advancedClass);
    if (anim && anim.idle.length > 0) return anim.idle[0];
    if (advancedClass && this.heroCells.has(advancedClass)) {
      return this.heroCells.get(advancedClass)!.texture;
    }
    return this.heroCells.get(classId)?.texture ?? null;
  }

  getHeroAvatarDataUrl(classId: string, advancedClass?: string | null): string | null {
    const key = advancedClass && (CLASS_PORTRAIT_INDEX[advancedClass] !== undefined || assetManifest.data?.classes[advancedClass] || this.heroCells.has(advancedClass))
      ? advancedClass
      : classId;
    const portraitIdx = CLASS_PORTRAIT_INDEX[key];
    if (portraitIdx !== undefined) {
      const portraitUrl = assetManifest.getGridCellDataUrl("portraits_classes", portraitIdx, 48);
      if (portraitUrl) return portraitUrl;
    }
    const spec = assetManifest.data?.classes[key];
    const v8Url = assetManifest.get4x3PreviewDataUrl(spec, 44);
    if (v8Url) return v8Url;
    return this.toCachedDataUrl(`hero_${key}`, this.heroCells.get(key), 44);
  }

  getBossPortraitDataUrl(defId: string): string | null {
    const idx = BOSS_PORTRAIT_INDEX[defId];
    if (idx !== undefined) {
      const url = assetManifest.getGridCellDataUrl("portraits_bosses", idx, 36);
      if (url) return url;
    }
    const spec = assetManifest.data?.monsters[defId];
    return spec ? assetManifest.get4x3PreviewDataUrl(spec, 36) : null;
  }

  // ---- 2. Monsters & Bosses (v8 4x3 AnimatedSprite + legacy fallback) ----

  getMonsterAnim(defId: string, spriteKey?: string, isBoss = false): Animated4x3Set | null {
    const m = assetManifest.data?.monsters;
    if (!m) return null;
    const spec = m[defId] ?? (spriteKey ? m[spriteKey] : undefined);
    if (spec) return assetManifest.get4x3Sync(spec);
    if (isBoss && m.boss_demon_lord) return assetManifest.get4x3Sync(m.boss_demon_lord);
    return null;
  }

  getMonsterCellIndex(defId: string, spriteKey?: string, isBoss = false): number {
    const byId = MONSTER_ID_TO_CELL[defId];
    if (byId) return byId[1] * 8 + byId[0];
    if (spriteKey && MONSTER_SPRITE_KEY_TO_CELL[spriteKey]) {
      const [c, r] = MONSTER_SPRITE_KEY_TO_CELL[spriteKey];
      return r * 8 + c;
    }
    // Deterministic hash fallback across Row 7 (boss) or Rows 0..6 (normal)
    let h = 0;
    for (let i = 0; i < defId.length; i++) h = (h * 31 + defId.charCodeAt(i)) >>> 0;
    return isBoss ? 56 + (h % 8) : h % 56;
  }

  getMonsterTexture(defId: string, spriteKey?: string, isBoss = false): Texture | null {
    const anim = this.getMonsterAnim(defId, spriteKey, isBoss);
    if (anim && anim.idle.length > 0) return anim.idle[0];
    if (this.monsterCells.length < 64) return null;
    const idx = this.getMonsterCellIndex(defId, spriteKey, isBoss);
    return this.monsterCells[idx]?.texture ?? null;
  }

  // ---- 3. Skill VFX (v8 4x3 AnimatedSprite + legacy fallback) ----

  getVfxAnim(vfxKey: string): Animated4x3Set | null {
    const spec = assetManifest.data?.vfx[vfxKey];
    return spec ? assetManifest.get4x3Sync(spec) : null;
  }

  getVfxTexture(vfxKey: string): Texture | null {
    const anim = this.getVfxAnim(vfxKey);
    if (anim && anim.allFrames.length > 0) return anim.allFrames[0];
    if (this.vfxCells.length < 64) return null;
    const cell = VFX_KEY_TO_CELL[vfxKey];
    if (!cell) return null;
    return this.vfxCells[cell[1] * 8 + cell[0]]?.texture ?? null;
  }

  getVfxTextureAt(col: number, row: number): Texture | null {
    if (this.vfxCells.length < 64) return null;
    const c = Math.max(0, Math.min(7, col));
    const r = Math.max(0, Math.min(7, row));
    return this.vfxCells[r * 8 + c]?.texture ?? null;
  }

  getMonsterSkillVfxTexture(kind: MonsterSkillKind, element: string): Texture | null {
    const [c, r] = getMonsterSkillVfxCell(kind, element);
    return this.getVfxTextureAt(c, r);
  }

  // ---- 4. Gear, Gem & Consumable Icons (v8 4x4 sheets + legacy 10x10 fallback) ----

  getIconTexture(index: number): Texture | null {
    const v8 = V8_UI_ICON_MAP[Math.floor(index)];
    if (v8) {
      const tex = assetManifest.getGridCellTexture(v8.sheet, v8.index);
      if (tex) return tex;
    }
    if (this.iconCells.length < 100) return null;
    const i = Math.max(0, Math.min(99, Math.floor(index)));
    return this.iconCells[i]?.texture ?? null;
  }

  getIconDataUrl(index: number): string | null {
    const v8 = V8_UI_ICON_MAP[Math.floor(index)];
    if (v8) {
      const url = assetManifest.getGridCellDataUrl(v8.sheet, v8.index, 36);
      if (url) return url;
    }
    if (this.iconCells.length < 100) return null;
    const i = Math.max(0, Math.min(99, Math.floor(index)));
    return this.toCachedDataUrl(`icon_${i}`, this.iconCells[i], 36);
  }

  getItemIconDataUrl(def: ItemDef | null | undefined): string | null {
    if (!def) return null;
    const v8 = resolveV8ItemIcon(def);
    if (v8) {
      const url = assetManifest.getGridCellDataUrl(v8.sheet, v8.index, 36);
      if (url) return url;
    }
    return this.getIconDataUrl(getItemIconIndex(def));
  }

  getItemIconTexture(def: ItemDef | null | undefined): Texture | null {
    if (!def) return null;
    const v8 = resolveV8ItemIcon(def);
    if (v8) {
      const tex = assetManifest.getGridCellTexture(v8.sheet, v8.index);
      if (tex) return tex;
    }
    return this.getIconTexture(getItemIconIndex(def));
  }

  // ---- 5. Evolving Pet Forms (v8 4x3 AnimatedSprite + Egg 4x4 + legacy fallback) ----

  getPetAnim(petId: string, stage: number): Animated4x3Set | null {
    const entry = assetManifest.data?.pets[petId];
    if (!entry || stage <= 1) return null;
    const spec = stage >= 5 ? entry.adult : entry.baby;
    return assetManifest.get4x3Sync(spec);
  }

  getPetEggTexture(petId: string): Texture | null {
    const entry = assetManifest.data?.pets[petId];
    if (!entry) return null;
    return assetManifest.getGridCellTexture("icons_pet_eggs", entry.eggIndex);
  }

  getPetTexture(sheet: string | undefined, row: number, stage: number): Texture | null {
    const pool = sheet === "pets_dark" ? this.petDarkCells : this.petMythicCells;
    if (pool.length < 64) return null;
    const r = Math.max(0, Math.min(7, row));
    const c = Math.max(0, Math.min(7, stage - 1));
    return pool[r * 8 + c]?.texture ?? null;
  }

  getPetDataUrl(sheet: string | undefined, row: number, stage: number, petId?: string): string | null {
    if (petId && assetManifest.data?.pets[petId]) {
      const entry = assetManifest.data.pets[petId];
      if (stage <= 1) {
        const eggUrl = assetManifest.getGridCellDataUrl("icons_pet_eggs", entry.eggIndex, 40);
        if (eggUrl) return eggUrl;
      } else {
        const spec = stage >= 5 ? entry.adult : entry.baby;
        const v8Url = assetManifest.get4x3PreviewDataUrl(spec, 40);
        if (v8Url) return v8Url;
      }
    }
    const isDark = sheet === "pets_dark";
    const pool = isDark ? this.petDarkCells : this.petMythicCells;
    if (pool.length < 64) return null;
    const r = Math.max(0, Math.min(7, row));
    const c = Math.max(0, Math.min(7, stage - 1));
    return this.toCachedDataUrl(`pet_${isDark ? "d" : "m"}_${r}_${c}`, pool[r * 8 + c], 40);
  }

  // ---- 6. Animated Wings (v8 4x3 + legacy 64-wing fallback) & Biome Backgrounds ----

  getWingAnim(wingId: number): Animated4x3Set | null {
    const row = Math.max(0, Math.min(7, Math.floor(wingId / 8)));
    const spec = assetManifest.data?.wings[`row_${row}`];
    return spec ? assetManifest.get4x3Sync(spec) : null;
  }

  getWingTexture(wingId: number): Texture | null {
    const anim = this.getWingAnim(wingId);
    if (anim && anim.idle.length > 0) return anim.idle[0];
    if (this.wingCells.length < 64) return null;
    const i = Math.max(0, Math.min(63, Math.floor(wingId)));
    return this.wingCells[i]?.texture ?? null;
  }

  getWingDataUrl(wingId: number): string | null {
    const row = Math.max(0, Math.min(7, Math.floor(wingId / 8)));
    const spec = assetManifest.data?.wings[`row_${row}`];
    if (spec && wingId % 8 === 0) {
      const v8Url = assetManifest.get4x3PreviewDataUrl(spec, 40);
      if (v8Url) return v8Url;
    }
    if (this.wingCells.length < 64) return null;
    const i = Math.max(0, Math.min(63, Math.floor(wingId)));
    return this.toCachedDataUrl(`wing_${i}`, this.wingCells[i], 40);
  }

  getBiomeTextures(theme: string): BiomeTextureSet {
    return assetManifest.getBiomeTextures(theme);
  }
}

export const spriteManager = new SpriteManagerImpl();
