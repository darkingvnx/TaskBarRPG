#!/usr/bin/env python3
"""
Generate & verify assets/data/asset_manifest.json for TaskBarRPG.

Checks:
- Every manifest path exists on disk under assets/
- Every PNG has valid dimensions (4x3 / 4x4 divisibility check) & size < 50 MB
- No duplicate SHA-256 inside assets/sprites/v8/
- Reports replaced assets, unused_old_assets, and missing_assets
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = REPO_ROOT / "assets"
V8_DIR = ASSETS_DIR / "sprites" / "v8"
MANIFEST_PATH = ASSETS_DIR / "data" / "asset_manifest.json"
REPORT_PATH = REPO_ROOT / "assets" / "data" / "asset_migration_report.json"

MAX_FILE_BYTES = 50 * 1024 * 1024  # 50 MB Git LFS warning threshold


def spec_4x3(rel: str, scale: float = 1.0, fps: int = 8, offset_y: float = 0.0) -> dict:
    return {
        "path": f"/sprites/v8/{rel}",
        "cols": 4,
        "rows": 3,
        "anchorX": 0.5,
        "anchorY": 1.0,
        "offsetX": 0,
        "offsetY": offset_y,
        "scale": scale,
        "fps": fps,
    }


def spec_vfx(rel: str, scale: float = 1.0, fps: int = 16) -> dict:
    return {
        "path": f"/sprites/v8/{rel}",
        "cols": 4,
        "rows": 3,
        "anchorX": 0.5,
        "anchorY": 0.5,
        "offsetX": 0,
        "offsetY": 0,
        "scale": scale,
        "fps": fps,
    }


def spec_4x4(rel: str, scale: float = 1.0) -> dict:
    return {
        "path": f"/sprites/v8/{rel}",
        "cols": 4,
        "rows": 4,
        "anchorX": 0.5,
        "anchorY": 0.5,
        "offsetX": 0,
        "offsetY": 0,
        "scale": scale,
    }


def spec_bg(rel: str, anchor_y: float = 1.0) -> dict:
    return {
        "path": f"/sprites/v8/{rel}",
        "cols": 1,
        "rows": 1,
        "anchorX": 0.0,
        "anchorY": anchor_y,
        "offsetX": 0,
        "offsetY": 0,
        "scale": 1.0,
    }


def build_manifest() -> dict:
    classes = {
        cid: spec_4x3(f"anim_4x3/classes/cls_{cid}_4x3.png", scale=1.0, fps=8)
        for cid in [
            "knight", "archer", "mage", "assassin", "summoner",
            "paladin", "berserker", "sniper", "shadow_hunter", "archmage",
            "necromancer", "phantom_blade", "venom_lord", "ancient_overlord", "spirit_master",
        ]
    }

    # All 42 monsters & bosses from assets/data/monsters.json
    monsters = {
        # Zone 1: Forest
        "slime_green": spec_4x3("anim_4x3/monsters/mob_mushroom_4x3.png"),
        "forest_wisp": spec_4x3("anim_4x3/monsters/mob_grey_wolf_4x3.png"),
        "slime_splitter": spec_4x3("anim_4x3/monsters/mob_slime_4x3.png"),
        "goblin_archer": spec_4x3("anim_4x3/monsters/mob_goblin_scout_4x3.png"),
        "slime_king": spec_4x3("anim_4x3/monsters/mob_treant_forest_4x3.png", scale=1.25),
        # Zone 2: Crystal Cave
        "goblin_raider": spec_4x3("anim_4x3/monsters/mob_purple_crystal_golem_4x3.png"),
        "crystal_bat": spec_4x3("anim_4x3/monsters/mob_bat_4x3.png"),
        "goblin_shaman": spec_4x3("anim_4x3/monsters/mob_goblin_shaman_4x3.png"),
        "crystal_mite": spec_4x3("anim_4x3/monsters/mob_crystal_beetle_4x3.png"),
        "crystal_dragon": spec_4x3("anim_4x3/bosses/boss_crystal_beast_4x3.png", scale=1.25),
        # Zone 3: Mystic River
        "skeleton_warrior": spec_4x3("anim_4x3/monsters/mob_sea_crab_4x3.png"),
        "river_wraith": spec_4x3("anim_4x3/monsters/mob_water_elemental_4x3.png"),
        "skeleton_mage": spec_4x3("anim_4x3/monsters/mob_trident_fishman_4x3.png"),
        "bone_hulk": spec_4x3("anim_4x3/monsters/mob_sea_snake_4x3.png"),
        "leviathan": spec_4x3("anim_4x3/bosses/boss_kraken_4x3.png", scale=1.25),
        # Zone 4: Sakura Meadow
        "sakura_slime": spec_4x3("anim_4x3/monsters/mob_red_fox_4x3.png"),
        "petal_sprite": spec_4x3("anim_4x3/monsters/mob_sakura_spirit_flame_4x3.png"),
        "oni_archer": spec_4x3("anim_4x3/monsters/mob_tengu_warrior_4x3.png"),
        "blossom_mimic": spec_4x3("anim_4x3/monsters/mob_sakura_treant_4x3.png"),
        "sakura_kitsune": spec_4x3("anim_4x3/bosses/boss_kitsune_nine_tails_4x3.png", scale=1.25),
        # Zone 5: Golden Desert
        "sand_raider": spec_4x3("anim_4x3/monsters/mob_mummy_4x3.png"),
        "dune_scarab": spec_4x3("anim_4x3/monsters/mob_desert_scorpion_4x3.png"),
        "sun_acolyte": spec_4x3("anim_4x3/bosses/boss_anubis_warrior_4x3.png"),
        "sand_ooze": spec_4x3("anim_4x3/monsters/mob_desert_scarab_4x3.png"),
        "pharaoh_sphinx": spec_4x3("anim_4x3/bosses/boss_sphinx_4x3.png", scale=1.25),
        # Zone 6: Frosty Peak
        "frost_knight": spec_4x3("anim_4x3/monsters/mob_frost_knight_4x3.png"),
        "ice_wisp": spec_4x3("anim_4x3/monsters/mob_ice_wisp_4x3.png"),
        "glacial_mage": spec_4x3("anim_4x3/monsters/mob_yeti_4x3.png"),
        "snow_golemlet": spec_4x3("anim_4x3/monsters/mob_ice_golem_4x3.png"),
        "frost_wyrm": spec_4x3("anim_4x3/bosses/boss_frost_dragon_4x3.png", scale=1.25),
        # Zone 7: Volcanic Citadel
        "magma_hound": spec_4x3("anim_4x3/bosses/boss_manticore_4x3.png"),
        "ember_imp": spec_4x3("anim_4x3/monsters/mob_gargoyle_4x3.png"),
        "lava_golem": spec_4x3("anim_4x3/bosses/boss_stone_golem_4x3.png"),
        "cinder_wisp": spec_4x3("anim_4x3/bosses/boss_fire_demon_4x3.png"),
        "magma_overlord": spec_4x3("anim_4x3/bosses/boss_red_dragon_4x3.png", scale=1.3),
        # Zone 8: Void Sanctum
        "void_stalker": spec_4x3("anim_4x3/monsters/mob_void_horned_beast_4x3.png"),
        "rift_eye": spec_4x3("anim_4x3/monsters/mob_crystal_spider_4x3.png"),
        "abyssal_knight": spec_4x3("anim_4x3/monsters/mob_dark_knight_4x3.png"),
        "shadow_leech": spec_4x3("anim_4x3/monsters/mob_wraith_4x3.png"),
        "void_emperor": spec_4x3("anim_4x3/bosses/boss_void_beast_4x3.png", scale=1.3),
        # Special & Treasure
        "treasure_goblin": spec_4x3("anim_4x3/bosses/boss_treasure_goblin_4x3.png"),
        "chest_mimic": spec_4x3("anim_4x3/chests/chest_dark_4x3.png"),
        # Extra bosses & mobs registered for dungeon tiers / future zones
        "boss_angel_paladin": spec_4x3("anim_4x3/bosses/boss_angel_paladin_4x3.png", scale=1.25),
        "boss_demon_lord": spec_4x3("anim_4x3/bosses/boss_demon_lord_4x3.png", scale=1.3),
        "boss_lich_king": spec_4x3("anim_4x3/bosses/boss_lich_king_4x3.png", scale=1.25),
        "boss_phoenix": spec_4x3("anim_4x3/bosses/boss_phoenix_4x3.png", scale=1.25),
        "boss_red_dragon_alt": spec_4x3("anim_4x3/bosses/boss_red_dragon_alt_4x3.png", scale=1.3),
        "mob_brown_bear": spec_4x3("anim_4x3/monsters/mob_brown_bear_4x3.png"),
        "mob_cave_miner": spec_4x3("anim_4x3/monsters/mob_cave_miner_4x3.png"),
        "mob_crystal_slime": spec_4x3("anim_4x3/monsters/mob_crystal_slime_4x3.png"),
        "mob_desert_bandit": spec_4x3("anim_4x3/monsters/mob_desert_bandit_4x3.png"),
        "mob_goblin_dagger": spec_4x3("anim_4x3/monsters/mob_goblin_dagger_4x3.png"),
        "mob_goblin_heavy_armor": spec_4x3("anim_4x3/monsters/mob_goblin_heavy_armor_4x3.png"),
        "mob_horned_sand_cobra": spec_4x3("anim_4x3/monsters/mob_horned_sand_cobra_4x3.png"),
        "mob_kappa": spec_4x3("anim_4x3/monsters/mob_kappa_4x3.png"),
        "mob_pink_dragon": spec_4x3("anim_4x3/monsters/mob_pink_dragon_4x3.png"),
        "mob_purple_baby_dragon": spec_4x3("anim_4x3/monsters/mob_purple_baby_dragon_4x3.png"),
        "mob_sand_golem": spec_4x3("anim_4x3/monsters/mob_sand_golem_4x3.png"),
        "mob_sea_dragon": spec_4x3("anim_4x3/monsters/mob_sea_dragon_4x3.png"),
        "mob_skeletal_samurai": spec_4x3("anim_4x3/monsters/mob_skeletal_samurai_4x3.png"),
        "mob_skeleton": spec_4x3("anim_4x3/monsters/mob_skeleton_4x3.png"),
        "mob_snow_owl": spec_4x3("anim_4x3/monsters/mob_snow_owl_4x3.png"),
        "mob_snow_wolf": spec_4x3("anim_4x3/monsters/mob_snow_wolf_4x3.png"),
        "mob_spear_frog": spec_4x3("anim_4x3/monsters/mob_spear_frog_4x3.png"),
        "mob_three_headed_hydra": spec_4x3("anim_4x3/monsters/mob_three_headed_hydra_4x3.png"),
        "mob_wild_rabbit": spec_4x3("anim_4x3/monsters/mob_wild_rabbit_4x3.png"),
    }

    # All 16 pets from assets/data/pets.json (baby & adult 4x3 animations + egg cell index in icon_pet_eggs_4x4)
    pets = {
        "fire_dragon": {
            "eggIndex": 0,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_dragon_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_dragon_baby_4x3.png", scale=1.08),
        },
        "flame_phoenix": {
            "eggIndex": 1,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_phoenix_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_phoenix_adult_4x3.png", scale=1.05),
        },
        "lucky_cat": {
            "eggIndex": 2,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_fox_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_fox_adult_4x3.png", scale=1.05),
        },
        "jade_qilin": {
            "eggIndex": 3,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_kirin_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_kirin_adult_4x3.png", scale=1.05),
        },
        "celestial_pegasus": {
            "eggIndex": 4,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_pegasus_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_pegasus_adult_4x3.png", scale=1.05),
        },
        "snow_owl": {
            "eggIndex": 5,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_wolf_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_wolf_baby_4x3.png", scale=1.08),
        },
        "golden_griffin": {
            "eggIndex": 6,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_griffin_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_griffin_adult_4x3.png", scale=1.05),
        },
        "sea_leviathan": {
            "eggIndex": 7,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_mythic_sea_dragon_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_mythic_sea_dragon_adult_4x3.png", scale=1.05),
        },
        "void_sprite": {
            "eggIndex": 8,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_dragon_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_dragon_baby_4x3.png", scale=1.08),
        },
        "dark_phoenix": {
            "eggIndex": 9,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_phoenix_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_phoenix_baby_4x3.png", scale=1.08),
        },
        "hell_cerberus": {
            "eggIndex": 10,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_cerberus_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_cerberus_adult_4x3.png", scale=1.05),
        },
        "nightmare_steed": {
            "eggIndex": 11,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_nightmare_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_nightmare_adult_4x3.png", scale=1.05),
        },
        "abyssal_kraken": {
            "eggIndex": 12,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_kraken_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_kraken_adult_4x3.png", scale=1.05),
        },
        "bone_wyvern": {
            "eggIndex": 13,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_bone_dragon_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_bone_dragon_adult_4x3.png", scale=1.05),
        },
        "blood_kitsune": {
            "eggIndex": 14,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_fox_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_wolf_baby_4x3.png", scale=1.05),
        },
        "arch_demon": {
            "eggIndex": 15,
            "baby": spec_4x3("anim_4x3/pets_wings/pet_dark_demon_baby_4x3.png", scale=0.9),
            "adult": spec_4x3("anim_4x3/pets_wings/pet_dark_demon_adult_4x3.png", scale=1.05),
        },
    }

    wings = {
        "row_0": spec_vfx("anim_4x3/pets_wings/wings_angel_holy_4x3.png", scale=1.0, fps=8),
        "row_1": spec_vfx("anim_4x3/pets_wings/wings_fire_phoenix_4x3.png", scale=1.0, fps=8),
        "row_2": spec_vfx("anim_4x3/pets_wings/wings_ice_frost_4x3.png", scale=1.0, fps=8),
        "row_5": spec_vfx("anim_4x3/pets_wings/wings_demon_dark_4x3.png", scale=1.0, fps=8),
    }

    vfx = {
        "slash_wave": spec_vfx("vfx_4x3/vfx_slash_4x3.png"),
        "shield_bash": spec_vfx("vfx_4x3/vfx_ground_slam_4x3.png"),
        "whirlwind": spec_vfx("vfx_4x3/vfx_whirlwind_slash_4x3.png"),
        "holy_aura": spec_vfx("vfx_4x3/vfx_holy_heal_4x3.png"),
        "arrow_pierce": spec_vfx("vfx_4x3/vfx_arrow_shot_4x3.png"),
        "multishot": spec_vfx("vfx_4x3/vfx_arrow_barrage_4x3.png"),
        "ice_arrow": spec_vfx("vfx_4x3/vfx_ice_shard_4x3.png"),
        "wind_burst": spec_vfx("vfx_4x3/vfx_water_wave_4x3.png"),
        "fireball": spec_vfx("vfx_4x3/vfx_fireball_4x3.png"),
        "frost_nova": spec_vfx("vfx_4x3/vfx_ice_spikes_4x3.png"),
        "lightning": spec_vfx("vfx_4x3/vfx_lightning_4x3.png"),
        "chain_lightning": spec_vfx("vfx_4x3/vfx_chain_lightning_4x3.png"),
        "arcane_bolt": spec_vfx("vfx_4x3/vfx_arcane_beam_4x3.png"),
        "shadow_strike": spec_vfx("vfx_4x3/vfx_shadow_claw_4x3.png"),
        "poison_fan": spec_vfx("vfx_4x3/vfx_venom_strike_4x3.png"),
        "poison_puddle": spec_vfx("vfx_4x3/vfx_poison_cloud_4x3.png"),
        "mirage_slash": spec_vfx("vfx_4x3/vfx_blood_slash_4x3.png"),
        "soul_bolt": spec_vfx("vfx_4x3/vfx_dark_arrow_4x3.png"),
        "summon_pulse": spec_vfx("vfx_4x3/vfx_soul_summon_4x3.png"),
        "void_collapse": spec_vfx("vfx_4x3/vfx_void_vortex_4x3.png"),
        "ult_holy_sword": spec_vfx("vfx_4x3/vfx_holy_judgment_4x3.png", scale=1.25),
        "ult_arrow_rain": spec_vfx("vfx_4x3/vfx_arrow_barrage_4x3.png", scale=1.25),
        "ult_meteor": spec_vfx("vfx_4x3/vfx_meteor_strike_4x3.png", scale=1.25),
        "ult_phantom_dance": spec_vfx("vfx_4x3/vfx_dark_crescent_4x3.png", scale=1.25),
        "ult_summon_golem": spec_vfx("vfx_4x3/vfx_rebirth_aura_4x3.png", scale=1.25),
        "holy_shield": spec_vfx("vfx_4x3/vfx_holy_shield_4x3.png"),
        "barrier": spec_vfx("vfx_4x3/vfx_magic_barrier_4x3.png"),
        "spear_thrust": spec_vfx("vfx_4x3/vfx_holy_thrust_4x3.png"),
        "crit_star": spec_vfx("vfx_4x3/vfx_crit_impact_4x3.png"),
        "fire_pillar": spec_vfx("vfx_4x3/vfx_phoenix_flame_4x3.png"),
        "level_up": spec_vfx("vfx_4x3/vfx_level_up_4x3.png"),
        "loot_drop_fx": spec_vfx("vfx_4x3/vfx_loot_drop_fx_4x3.png"),
        "projectiles_enemy": spec_vfx("vfx_4x3/vfx_projectiles_enemy_4x3.png"),
        "status_overlays": spec_vfx("vfx_4x3/vfx_status_overlays_4x3.png"),
    }

    chests = {
        "wood": spec_4x3("anim_4x3/chests/chest_wood_4x3.png"),
        "gold": spec_4x3("anim_4x3/chests/chest_gold_4x3.png"),
        "dark": spec_4x3("anim_4x3/chests/chest_dark_4x3.png"),
        "divine": spec_4x3("anim_4x3/chests/chest_divine_4x3.png"),
    }

    sheets = {
        "icons_weapons_melee_ranged": spec_4x4("icons_4x4/icon_weapons_melee_ranged_4x4.png"),
        "icons_weapons_magic": spec_4x4("icons_4x4/icon_weapons_magic_4x4.png"),
        "icons_armor_sets": spec_4x4("icons_4x4/icon_armor_sets_4x4.png"),
        "icons_rings_relics": spec_4x4("icons_4x4/icon_rings_relics_4x4.png"),
        "icons_items_loot": spec_4x4("icons_4x4/icon_items_loot_4x4.png"),
        "icons_pet_eggs": spec_4x4("icons_4x4/icon_pet_eggs_4x4.png"),
        "portraits_classes": spec_4x4("portraits_4x4/portrait_classes_4x4.png"),
        "portraits_bosses": spec_4x4("portraits_4x4/portrait_bosses_4x4.png"),
        "hud_icons": spec_4x4("ui_hud/hud_icons_4x4.png"),
        "hud_status_icons": spec_4x4("ui_hud/hud_status_icons_4x4.png"),
        "hud_system_icons": spec_4x4("ui_hud/hud_system_icons_4x4.png"),
        "hud_frames_bars": spec_4x3("ui_hud/hud_frames_bars_4x3.png"),
        "prop_environment": spec_4x3("props_4x3/prop_environment_4x3.png"),
    }

    # Map all EnvironmentTheme values (forest, cave, river, sakura, desert, frost, volcano, void, dungeon)
    backgrounds = {
        "forest": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_forest.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_forest_strip.png"),
            "full": spec_bg("backgrounds/full/bg_forest.png"),
        },
        "cave": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_dungeon.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_dungeon_strip.png"),
            "full": spec_bg("backgrounds/full/bg_dungeon.png"),
        },
        "river": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_ocean.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_ocean_strip.png"),
            "full": spec_bg("backgrounds/full/bg_ocean.png"),
        },
        "sakura": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_forest.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_forest_strip.png"),
            "full": spec_bg("backgrounds/full/bg_forest.png"),
        },
        "desert": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_desert.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_desert_strip.png"),
            "full": spec_bg("backgrounds/full/bg_desert.png"),
        },
        "frost": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_snow.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_snow_strip.png"),
            "full": spec_bg("backgrounds/full/bg_snow.png"),
        },
        "volcano": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_volcano.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_volcano_strip.png"),
            "full": spec_bg("backgrounds/full/bg_volcano.png"),
        },
        "void": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_dungeon.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_dungeon_strip.png"),
            "full": spec_bg("backgrounds/full/bg_dungeon.png"),
        },
        "dungeon": {
            "far": spec_bg("backgrounds/parallax_far/bg_far_dungeon.png"),
            "ground": spec_bg("backgrounds/ground_strips/bg_ground_dungeon_strip.png"),
            "full": spec_bg("backgrounds/full/bg_dungeon.png"),
        },
    }

    return {
        "version": "8.0.0",
        "scaleMode": "nearest",
        "classes": classes,
        "monsters": monsters,
        "pets": pets,
        "wings": wings,
        "vfx": vfx,
        "chests": chests,
        "sheets": sheets,
        "backgrounds": backgrounds,
    }


def collect_paths(obj, out: set[str]) -> None:
    if isinstance(obj, dict):
        if "path" in obj and isinstance(obj["path"], str):
            out.add(obj["path"])
        for v in obj.values():
            collect_paths(v, out)
    elif isinstance(obj, list):
        for v in obj:
            collect_paths(v, out)


def verify(manifest: dict) -> dict:
    referenced = set()
    collect_paths(manifest, referenced)

    missing_assets = []
    oversized_assets = []
    grid_warnings = []

    for web_path in sorted(referenced):
        disk_path = ASSETS_DIR / web_path.lstrip("/")
        if not disk_path.exists():
            missing_assets.append(web_path)
            continue
        sz = disk_path.stat().st_size
        if sz > MAX_FILE_BYTES:
            oversized_assets.append({"path": web_path, "size_mb": round(sz / 1024 / 1024, 2)})

    # Check all files on disk under assets/sprites/v8/
    v8_files = sorted(V8_DIR.rglob("*.png")) if V8_DIR.exists() else []
    shas: dict[str, list[str]] = {}
    unreferenced_v8 = []
    total_v8_bytes = 0
    max_file = ("", 0)

    for fp in v8_files:
        web_p = "/" + fp.relative_to(ASSETS_DIR).as_posix()
        sz = fp.stat().st_size
        total_v8_bytes += sz
        if sz > max_file[1]:
            max_file = (web_p, sz)
        if web_p not in referenced:
            unreferenced_v8.append(web_p)
        digest = hashlib.sha256(fp.read_bytes()).hexdigest()
        shas.setdefault(digest, []).append(web_p)
        with Image.open(fp) as im:
            w, h = im.size
            if "/anim_4x3/" in web_p or "/vfx_4x3/" in web_p or "/props_4x3/" in web_p:
                if w % 4 != 0 or h % 3 != 0:
                    grid_warnings.append(f"{web_p}: {w}x{h} not divisible by 4x3")
            elif "/icons_4x4/" in web_p or "/portraits_4x4/" in web_p:
                if w % 4 != 0 or h % 4 != 0:
                    grid_warnings.append(f"{web_p}: {w}x{h} not divisible by 4x4")

    duplicates_in_v8 = [paths for paths in shas.values() if len(paths) > 1]

    # Legacy old assets in assets/sprites/ (retained until user approves deletion)
    legacy_dir = ASSETS_DIR / "sprites"
    unused_old_assets = [
        "/" + fp.relative_to(ASSETS_DIR).as_posix()
        for fp in sorted(legacy_dir.iterdir())
        if fp.is_file() and fp.suffix.lower() in {".png", ".json"}
    ]

    report = {
        "v8_total_files": len(v8_files),
        "v8_total_mb": round(total_v8_bytes / 1024 / 1024, 2),
        "largest_v8_file": {"path": max_file[0], "kb": round(max_file[1] / 1024, 1)},
        "manifest_unique_paths": len(referenced),
        "missing_assets": missing_assets,
        "unreferenced_v8_assets": unreferenced_v8,
        "oversized_over_50mb": oversized_assets,
        "duplicates_in_v8": duplicates_in_v8,
        "grid_warnings": grid_warnings,
        "unused_old_assets": unused_old_assets,
    }
    return report


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--generate", action="store_true", help="Write assets/data/asset_manifest.json")
    args = parser.parse_args()

    manifest = build_manifest()
    if args.generate:
        MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
        MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Wrote {MANIFEST_PATH}")

    report = verify(manifest)
    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 1 if (report["missing_assets"] or report["oversized_over_50mb"] or report["grid_warnings"]) else 0


if __name__ == "__main__":
    raise SystemExit(main())
