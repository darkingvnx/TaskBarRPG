use super::*;

#[test]
fn loads_v60_catalog_with_10_adv_classes_110_skills_and_mythics() {
    let engine = GameEngine::new_fresh();
    assert_eq!(engine.catalog.zones.len(), 8);
    assert_eq!(engine.catalog.quests.len(), 24);
    assert_eq!(engine.catalog.classes.len(), 5);
    assert_eq!(engine.catalog.advanced_classes.len(), 10);
    assert!(engine.catalog.skills.len() >= 110);
    assert!(engine.catalog.monsters.len() >= 40);
    assert!(engine.catalog.items.len() >= 130);
    assert!(engine.catalog.monster_skills.len() >= 30);
    assert_eq!(engine.player.bounties.len(), 3);
    assert_eq!(engine.catalog.balance.exp_curve.pivot_level, 25);
    assert_eq!(engine.catalog.balance.enhance.max_level, 15);
}

#[test]
fn wrong_class_weapon_applies_65_percent_damage_penalty() {
    let mut engine = GameEngine::new_fresh();
    engine.select_class("mage").expect("switch to mage");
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
fn piecewise_exp_curve_is_monotonic_and_lv50_reachable() {
    let lv1 = GameEngine::exp_curve(1);
    let lv10 = GameEngine::exp_curve(10);
    let lv25 = GameEngine::exp_curve(25);
    let lv35 = GameEngine::exp_curve(35);
    let lv50 = GameEngine::exp_curve(50);
    assert_eq!(lv1, 150);
    assert!(lv1 < lv10 && lv10 < lv25 && lv25 < lv35 && lv35 < lv50);
    // V4.0: Lv.50 should stay well below 1,000,000 EXP (was 26.8M in v3.4!)
    assert!(lv50 < 600_000, "lv50 exp_curve too steep: {lv50}");
}

#[test]
fn boss_2_phase_combat_and_10_tiered_skills() {
    let mut engine = GameEngine::new_fresh();
    engine.summon_world_boss().expect("summon world boss");
    let boss = engine.monsters.iter().find(|m| m.is_boss).expect("boss exists");
    assert_eq!(boss.skills.len(), 10);
    let boss_uid = boss.uid;
    let max_hp = boss.max_hp;

    // Account for Physical vs Poison (0.85x) elemental counter + variance so Boss reliably enters Phase 1 (<50% HP)
    engine.deal_damage_to_monster(
        boss_uid,
        (max_hp as f32) * 0.72,
        0.0,
        1.5,
        0.0,
        false,
        false,
        false,
    );
    let boss_after = engine.monsters.iter().find(|m| m.uid == boss_uid).unwrap();
    assert_eq!(boss_after.boss_phase, 1);
    assert!(boss_after.shield_hp > 0);

    let def = engine.catalog.monsters[0].clone();
    let elite_skills = engine.assign_monster_skills(&def, true, false, Some(EliteTrait::Armored));
    assert!((3..=4).contains(&elite_skills.len()));
    let normal_skills = engine.assign_monster_skills(&def, false, false, None);
    assert!((1..=2).contains(&normal_skills.len()));
}

#[test]
fn tier_drop_gating_and_equip_req_level_enforced() {
    let mut engine = GameEngine::new_fresh();
    assert_eq!(engine.player.level, 1);

    // Lv.1 in Forest: even if Legendary is rolled, item must step down to req_level <= 5 (Tier 1)
    for _ in 0..20 {
        let picked = engine
            .pick_item_id_for_rarity_filtered(ItemRarity::Legendary, Some("knight"), false)
            .expect("picked item");
        let def = engine.items_map.get(&picked).unwrap();
        assert!(
            def.req_level <= engine.max_allowed_req_level(false),
            "Lv.1 dropped over-leveled item {} (req_level={})",
            def.id,
            def.req_level
        );
    }

    // Equipping a Tier 5 Lv.50 weapon at Lv.1 MUST be rejected
    let t5 = engine.create_inventory_item("dragon_slayer_blade");
    let t5_id = t5.instance_id.clone();
    engine.player.inventory.push(t5);
    assert!(engine.equip_item(&t5_id).is_err());

    // At Lv.50, equipping succeeds
    engine.player.level = 50;
    engine.equip_item(&t5_id).expect("Lv.50 can equip Tier 5 weapon");
}

#[test]
fn rare_plus_items_roll_affixes_passives_reforge_and_enhance_pity() {
    let mut engine = GameEngine::new_fresh();
    engine.player.level = 50;
    engine.player.gold = 50_000;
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

    // Pity increases success rate monotonically above +10
    let base_r15 = engine.enhance_success_rate_for(15, 0);
    let pity_r15 = engine.enhance_success_rate_for(15, 3);
    assert!(pity_r15 > base_r15);
    assert!((engine.enhance_success_rate_for(15, 10) - 1.0).abs() < 1e-5);

    engine
        .reforge_equipped(EquipSlot::Weapon)
        .expect("reforge weapon");
}

#[test]
fn bulk_sell_respects_locked_items_and_shop_level_bonus() {
    let mut engine = GameEngine::new_fresh();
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
fn inventory_expansion_shop_upgrade_and_delta_ipc_revision() {
    let mut engine = GameEngine::new_fresh();
    engine.player.gold = 10_000;
    let rev0 = engine.state_revision;

    let pkt1 = engine.take_delta_packet(0);
    assert!(pkt1.full_snapshot.is_some());
    let pkt2 = engine.take_delta_packet(pkt1.delta.state_revision);
    assert!(pkt2.full_snapshot.is_none());

    engine.expand_inventory().expect("expand +8");
    assert_eq!(engine.player.inventory_capacity, 28);
    assert!(engine.state_revision > rev0);

    let pkt3 = engine.take_delta_packet(pkt2.delta.state_revision);
    assert!(pkt3.full_snapshot.is_some());

    assert_eq!(engine.shop_level, 1);
    engine.upgrade_shop().expect("shop lv2");
    assert_eq!(engine.shop_level, 2);
}

#[test]
fn atomic_save_and_backup_recovery_on_corrupted_primary() {
    let mut engine = GameEngine::new_fresh();
    engine.player.level = 12;
    engine.player.gold = 4321;

    let tmp_dir = std::env::temp_dir().join("taskbar_rpg_v40_save_test");
    let _ = fs::remove_dir_all(&tmp_dir);
    let save_path = tmp_dir.join("save.json");

    // First write creates save.json
    let data1 = engine.build_save_data();
    assert!(data1.last_saved_unix_ms > 0);
    GameEngine::write_save_data_to_path(&data1, &save_path).expect("write #1");

    // Second write rotates save.json into save.bak.json
    engine.player.gold = 9999;
    let data2 = engine.build_save_data();
    GameEngine::write_save_data_to_path(&data2, &save_path).expect("write #2");
    assert!(GameEngine::backup_path_for(&save_path).exists());

    // Corrupt primary save.json and verify automatic recovery from save.bak.json
    fs::write(&save_path, "{corrupted json!!!").expect("corrupt primary");
    let mut recovered = GameEngine::new_fresh();
    assert!(recovered.load_from_path(&save_path));
    assert_eq!(recovered.player.level, 12);
    assert_eq!(recovered.player.gold, 4321);

    let _ = fs::remove_dir_all(&tmp_dir);
}

#[test]
fn ultimate_hard_cooldown_blocks_spam_for_60_seconds() {
    let mut engine = GameEngine::new_fresh();
    // Disable auto-ultimate so this test deterministically verifies manual cooldown gating
    engine.player.auto_ultimate = false;
    engine.player.rage = 100.0;
    engine.cast_ultimate().expect("first ultimate succeeds");
    assert_eq!(engine.player.ultimate_cooldown_ms, ULTIMATE_HARD_COOLDOWN_MS);
    assert_eq!(engine.player.rage, 0.0);

    engine.player.rage = 100.0;
    assert!(engine.cast_ultimate().is_err());

    engine.tick(ULTIMATE_HARD_COOLDOWN_MS);
    assert_eq!(engine.player.ultimate_cooldown_ms, 0);
    engine.player.rage = 100.0;
    engine
        .cast_ultimate()
        .expect("second ultimate after 60s succeeds");
}

#[test]
fn vfx_settings_focus_mode_and_legacy_deserialization() {
    // Legacy save JSON without focus_mode must deserialize cleanly with focus_mode = false
    let legacy_json = r#"{"fullscreen_enabled":true,"vfx_opacity":0.35}"#;
    let parsed: VfxSettings = serde_json::from_str(legacy_json).expect("legacy VfxSettings");
    assert!(parsed.fullscreen_enabled);
    assert!((parsed.vfx_opacity - 0.35).abs() < 1e-5);
    assert!(!parsed.focus_mode);

    let mut engine = GameEngine::new_fresh();
    assert!(!engine.vfx_settings.focus_mode);
    engine.set_vfx_settings(false, 0.25, true, Some(true), None);
    assert!(!engine.vfx_settings.fullscreen_enabled);
    assert!((engine.vfx_settings.vfx_opacity - 0.25).abs() < 1e-5);
    assert!(engine.vfx_settings.focus_mode);
}

#[test]
fn elemental_counter_cycle_and_legacy_parsing() {
    use crate::models::Element;

    // Symmetric 6-element counter cycle: Fire > Ice > Lightning > Poison > Physical > Shadow > Fire
    let cycle = [
        (Element::Fire, Element::Ice),
        (Element::Ice, Element::Lightning),
        (Element::Lightning, Element::Poison),
        (Element::Poison, Element::Physical),
        (Element::Physical, Element::Shadow),
        (Element::Shadow, Element::Fire),
    ];
    for (strong, weak) in cycle {
        assert!(
            (Element::counter_multiplier(strong, weak) - 1.25).abs() < 1e-5,
            "{strong:?} should deal +25% to {weak:?}"
        );
        assert!(
            (Element::counter_multiplier(weak, strong) - 0.85).abs() < 1e-5,
            "{weak:?} should deal -15% to {strong:?}"
        );
        assert!(
            (Element::counter_multiplier(strong, strong) - 1.0).abs() < 1e-5,
            "{strong:?} vs self should be 1.0"
        );
        assert!(!strong.label().is_empty());
    }

    assert_eq!(Element::from_str_lossy("nature"), Element::Poison);
    assert_eq!(Element::from_str_lossy("water"), Element::Ice);
    assert_eq!(Element::from_str_lossy("void"), Element::Shadow);
    assert_eq!(Element::from_str_lossy("fire"), Element::Fire);
    assert_eq!(Element::from_str_lossy("unknown"), Element::Physical);
}

#[test]
fn campaign_story_quests_unlock_portal_and_next_map() {
    let mut engine = GameEngine::new_fresh();
    let zone1 = engine.catalog.zones[0].id.clone();
    let zone2 = engine.catalog.zones[1].id.clone();

    assert_eq!(engine.active_zone_id, zone1);
    assert!(engine.is_zone_unlocked(&zone1));
    assert!(!engine.is_zone_unlocked(&zone2));
    assert!(engine.select_zone(&zone2).is_err());
    assert!(!engine.portal_status().0);

    // Complete Stage 1 (kill_zone_monsters), Stage 2 (collect_quest_relic), Stage 3 (defeat_zone_boss)
    let z1_quests: Vec<StoryQuestDef> = engine
        .catalog
        .quests
        .iter()
        .filter(|q| q.zone_id == zone1)
        .cloned()
        .collect();
    assert_eq!(z1_quests.len(), 3);

    // Stage 1
    for _ in 0..z1_quests[0].target {
        engine.record_campaign_kill(false, 220.0);
    }
    assert!(engine
        .player
        .campaign
        .completed_quest_ids
        .contains(&z1_quests[0].id));

    // Stage 2 (collect relic has 55% drop per kill -> loop until Stage 2 finishes)
    for _ in 0..80 {
        if engine
            .player
            .campaign
            .completed_quest_ids
            .contains(&z1_quests[1].id)
        {
            break;
        }
        engine.record_campaign_kill(false, 220.0);
    }
    assert!(engine
        .player
        .campaign
        .completed_quest_ids
        .contains(&z1_quests[1].id));

    // Stage 3: Defeat Zone Boss -> unlocks Map 2 + opens Portal!
    engine.record_campaign_kill(true, 300.0);
    assert!(engine
        .player
        .campaign
        .completed_quest_ids
        .contains(&z1_quests[2].id));
    assert!(engine.is_zone_unlocked(&zone2));
    assert!(engine.portal_status().0);

    // Ensure level requirement met, then enter Portal to warp to Map 2!
    engine.player.level = engine.catalog.zones[1].min_level.max(engine.player.level);
    engine.enter_portal().expect("enter unlocked portal");
    assert_eq!(engine.active_zone_id, zone2);
}

#[test]
fn player_dungeons_key_economy_waves_and_exit() {
    use crate::models::DungeonKind;

    let mut engine = GameEngine::new_fresh();
    engine.player.level = 20; // Tier I requires Lv.20+
    let start_zone = engine.active_zone_id.clone();
    let init_keys = engine.player.dungeon.dungeon_keys;
    assert!(init_keys >= 1);

    // Enter Endless Tower Tier I -> consumes 1 key & spawns Wave 1 monsters
    engine
        .enter_dungeon(DungeonKind::EndlessTower, 1)
        .expect("enter endless tower tier 1");
    assert_eq!(engine.player.dungeon.dungeon_keys, init_keys - 1);
    assert!(engine.active_dungeon.is_some());
    assert!(!engine.monsters.is_empty());

    // Cannot enter a second dungeon while already inside one
    assert!(engine.enter_dungeon(DungeonKind::GoldVault, 1).is_err());

    // Clear all 3 waves of Floor 1 -> advances to Floor 2 and records highest_tower_floor = 1
    for _ in 0..3 {
        engine.monsters.clear();
        engine.tick(100);
    }
    assert_eq!(engine.player.dungeon.highest_tower_floor, 1);
    assert_eq!(engine.active_dungeon.as_ref().unwrap().floor, 2);

    // Exit cleanly back to outdoor map
    engine.exit_dungeon(None);
    assert!(engine.active_dungeon.is_none());
    assert_eq!(engine.active_zone_id, start_zone);

    // Buy Dungeon Key with Gold
    engine.player.gold = 5000;
    let keys_before = engine.player.dungeon.dungeon_keys;
    engine.buy_dungeon_key().expect("buy dungeon key");
    assert_eq!(engine.player.dungeon.dungeon_keys, keys_before + 1);
}

#[test]
fn lan_pvp_wire_protocol_damage_scaling_and_rewards() {
    use crate::lan_pvp::{compute_pvp_damage, LanWireMessage, PVP_HP_MULTIPLIER};
    use crate::models::{Element, Facing, HeroAnimState};

    let mut engine = GameEngine::new_fresh();
    let stats = engine.derived_stats();
    let profile = engine.build_pvp_profile();
    let expected_hp = ((stats.max_hp as f32) * PVP_HP_MULTIPLIER).round().max(150.0) as i32;
    assert_eq!(profile.max_hp, expected_hp);

    // Wire protocol JSON roundtrip
    let hello = LanWireMessage::Hello {
        profile: profile.clone(),
    };
    let json = serde_json::to_string(&hello).expect("serialize Hello");
    let decoded: LanWireMessage = serde_json::from_str(&json).expect("deserialize Hello");
    match decoded {
        LanWireMessage::Hello { profile: p } => {
            assert_eq!(p.name, profile.name);
            assert_eq!(p.max_hp, profile.max_hp);
        }
        _ => panic!("expected Hello variant"),
    }

    let sync = LanWireMessage::StateSync {
        x: 320.0,
        facing: Facing::Right,
        anim_state: HeroAnimState::Attack,
        hp: 200,
        max_hp: 300,
        rage: 40.0,
        damage_dealt: 18,
        is_crit: true,
        skill_vfx: Some("slash_wave".to_string()),
        skill_label: Some("Kiếm Khí".to_string()),
        is_ultimate: false,
    };
    let sync_json = serde_json::to_string(&sync).expect("serialize StateSync");
    let _: LanWireMessage = serde_json::from_str(&sync_json).expect("deserialize StateSync");

    // PvP balanced damage scaling + elemental advantage (Fire > Ice > Fire)
    let strong_dmg = compute_pvp_damage(&profile, 10, Element::Ice, 1.0, Element::Fire, false);
    let weak_dmg = compute_pvp_damage(&profile, 10, Element::Fire, 1.0, Element::Ice, false);
    assert!(strong_dmg > weak_dmg);
    assert!(strong_dmg < profile.max_hp, "PvP should never 1-shot");

    // Match result records Wins/Losses and grants Gold + PvP Honor + Dungeon Key on victory
    let gold_before = engine.player.gold;
    engine.player.dungeon.dungeon_keys = 0;
    engine.apply_pvp_match_result(true);
    assert_eq!(engine.player.pvp_record.wins, 1);
    assert_eq!(engine.player.pvp_record.losses, 0);
    assert!(engine.player.gold > gold_before);
    assert_eq!(engine.player.pvp_honor, 25);
    assert_eq!(engine.player.dungeon.dungeon_keys, 1);

    engine.apply_pvp_match_result(false);
    assert_eq!(engine.player.pvp_record.losses, 1);
    assert_eq!(engine.player.pvp_honor, 35);
}

#[test]
fn no_legendary_or_mythic_drops_outside_dungeons() {
    let mut engine = GameEngine::new_fresh();
    engine.player.level = 50;
    engine.shop_level = 10;
    assert!(engine.active_dungeon.is_none());

    // 500 outdoor normal, elite & World Boss rolls + Shop rolls MUST NEVER produce Legendary or Mythic!
    for i in 0..500 {
        let is_boss = i % 3 == 0;
        let is_elite = i % 3 == 1;
        let r = engine.roll_drop_rarity(is_boss, is_elite, 1.5, true);
        assert!(
            !matches!(r, ItemRarity::Legendary | ItemRarity::Mythic),
            "Outdoor drop leaked restricted rarity {r:?}"
        );
        let sr = engine.roll_shop_rarity();
        assert!(
            !matches!(sr, ItemRarity::Legendary | ItemRarity::Mythic),
            "Shop rolled restricted rarity {sr:?}"
        );
    }

    // Mystery Box also strictly capped at Epic
    engine.player.inventory_capacity = 100;
    for _ in 0..40 {
        engine.player.inventory.clear();
        engine.grant_mystery_box_item(true).expect("mystery box");
        for item in &engine.player.inventory {
            let r = engine.items_map.get(&item.item_id).unwrap().rarity;
            assert!(
                !matches!(r, ItemRarity::Legendary | ItemRarity::Mythic),
                "Mystery Box leaked restricted rarity {r:?}"
            );
        }
    }
}

#[test]
fn every_weapon_type_has_at_least_6_skills() {
    let engine = GameEngine::new_fresh();
    let all_weapons = [
        WeaponType::Sword,
        WeaponType::Greatsword,
        WeaponType::Spear,
        WeaponType::Longbow,
        WeaponType::Crossbow,
        WeaponType::TwinBow,
        WeaponType::Staff,
        WeaponType::Wand,
        WeaponType::Grimoire,
        WeaponType::Dagger,
        WeaponType::TwinBlades,
        WeaponType::Katana,
        WeaponType::Scepter,
        WeaponType::SpiritBell,
        WeaponType::AncientTome,
    ];

    for wt in all_weapons {
        let matching: Vec<&SkillDef> = engine
            .catalog
            .skills
            .iter()
            .filter(|s| s.advanced_class_req.is_none() && s.preferred_weapons.contains(&wt))
            .collect();
        let normals = matching.iter().filter(|s| !s.is_ultimate).count();
        let ults = matching.iter().filter(|s| s.is_ultimate).count();
        assert!(
            normals >= 5 && ults >= 1 && matching.len() >= 6,
            "WeaponType {wt:?} needs >=5 normal + >=1 ult (>=6 total), found {normals} normal + {ults} ult"
        );
    }
}

#[test]
fn class_lock_rebirth_and_advanced_class_ascension() {
    let mut engine = GameEngine::new_fresh();
    assert!(!engine.player.class_locked);
    assert_eq!(engine.rebirth_required_level(), 50);

    // First Lv.1 class selection succeeds and permanently locks the class
    engine.select_class("knight").expect("initial lock knight");
    assert!(engine.player.class_locked);
    assert!(
        engine.select_class("mage").is_err(),
        "Locked class must reject free switching"
    );

    // Rebirth blocked below Lv.50
    assert!(engine
        .rebirth(Some("knight".to_string()), Some("paladin".to_string()))
        .is_err());

    // Reach Lv.50 cap, preserve Gold & Shards, ascend to Paladin!
    engine.player.level = 50;
    engine.player.gold = 12_345;
    engine.player.relic_shards = 9;
    engine.player.pvp_honor = 110;
    let stats_before = engine.derived_stats();

    engine
        .rebirth(Some("knight".to_string()), Some("paladin".to_string()))
        .expect("rebirth to paladin");

    assert_eq!(engine.player.level, 1);
    assert_eq!(engine.player.rebirth_count, 1);
    assert_eq!(engine.player.breakthrough_points, 1);
    assert_eq!(engine.player.advanced_class.as_deref(), Some("paladin"));
    assert_eq!(engine.player.gold, 12_345);
    assert_eq!(engine.player.relic_shards, 9);
    assert_eq!(engine.player.pvp_honor, 110);
    assert_eq!(engine.rebirth_required_level(), 65);
    assert_eq!(engine.max_level_cap(), 65);

    // Reborn Paladin gets permanent +25% base stat boost + Paladin bonus + aura
    let stats_after = engine.derived_stats();
    assert!(stats_after.advanced_class_aura.is_some());
    assert!(stats_after.max_hp > stats_before.max_hp);
    assert!(stats_after.def > stats_before.def);

    // Paladin exclusive Legendary weapon can now be equipped!
    let pal_leg = engine.create_inventory_item("adv_leg_paladin_blade");
    let pal_id = pal_leg.instance_id.clone();
    engine.player.inventory.push(pal_leg);
    engine
        .equip_item(&pal_id)
        .expect("Paladin equips exclusive Legendary");
    assert!(engine.derived_stats().has_legendary_gear);
}

#[test]
fn five_dungeon_tiers_mythic_drops_and_relic_forging() {
    use crate::models::DungeonKind;

    let mut engine = GameEngine::new_fresh();
    // Lv.1 cannot enter Tier I (requires Lv.20+)
    assert!(engine.enter_dungeon(DungeonKind::EndlessTower, 1).is_err());

    // Lv.50 without Rebirth and without 4x Epic +10 cannot enter Tier III
    engine.player.level = 50;
    assert!(engine.enter_dungeon(DungeonKind::BossRush, 3).is_err());
    assert!(engine.enter_dungeon(DungeonKind::BossRush, 4).is_err());

    // Rebirth 2 + Lv.1 (effective progression level = 101) unlocks Tier V (Địa Ngục)!
    engine.player.rebirth_count = 2;
    engine.player.level = 1;
    engine.player.dungeon.dungeon_keys = 5;
    engine
        .enter_dungeon(DungeonKind::BossRush, 5)
        .expect("Rebirth 2 enters Tier V Hell Boss Rush");
    let boss = engine
        .monsters
        .iter()
        .find(|m| m.is_boss)
        .expect("Tier V boss spawned");
    assert!(boss.is_tier5_boss);
    assert!(boss.secondary_trait.is_some());
    engine.exit_dungeon(None);

    // Verify Relic & PvP Sigil Crafting into 7th Equipment Slot (`EquipSlot::Relic`)
    engine.player.relic_shards = 20;
    engine.player.pvp_honor = 300;
    engine.player.gold = 50_000;
    engine
        .craft_relic("pvp_relic_warlord")
        .expect("craft PvP Relic");
    let relic_id = engine
        .player
        .inventory
        .iter()
        .find(|i| i.item_id == "pvp_relic_warlord")
        .expect("crafted relic in inventory")
        .instance_id
        .clone();
    engine.equip_item(&relic_id).expect("equip 7th slot Relic");
    let stats = engine.derived_stats();
    assert!(stats.pvp_crit_resist > 0.0);
    assert!(stats.pvp_armor_pen > 0.0);
    assert!(stats.pvp_heal_cut > 0.0);
}

#[test]
fn ghost_code_encode_decode_roundtrip_and_ai_duel() {
    use crate::lan_pvp::{decode_ghost_code, encode_ghost_code, LanPvpManager};
    use crate::models::LanPvpPhase;

    let mut engine = GameEngine::new_fresh();
    engine.player.level = 32;
    engine.player.rebirth_count = 1;
    engine.player.total_kills = 500;
    engine.check_and_unlock_titles();
    if let Some(first_title) = engine.player.unlocked_titles.first().cloned() {
        engine.equip_title(Some(&first_title)).expect("equip title");
    }

    let profile = engine.build_pvp_profile();
    let code = encode_ghost_code(&profile).expect("encode ghost code");
    assert!(code.starts_with("TRPG7:"));

    let decoded = decode_ghost_code(&code).expect("decode ghost code");
    assert_eq!(decoded.name, profile.name);
    assert_eq!(decoded.level, 32);
    assert_eq!(decoded.rebirth_count, 1);
    assert_eq!(decoded.equipped_title, profile.equipped_title);
    assert!(decode_ghost_code("INVALID_PREFIX:abc").is_err());

    let lan = LanPvpManager::new();
    let st = lan
        .start_ghost_duel(profile, &code, 1280.0)
        .expect("start offline ghost duel");
    assert_eq!(st.phase, LanPvpPhase::InMatch);
    assert!(st.is_ghost_match);
    assert!(st.local_fighter.is_some());
    assert!(st.opponent.is_some());

    // Tick AI duel forward and verify fighters close in and deal damage
    for _ in 0..45 {
        lan.tick_duel(120, 1280.0, &[], None);
    }
    let after = lan.snapshot_state();
    let lf = after.local_fighter.expect("local fighter");
    let opp = after.opponent.expect("ghost opponent");
    assert!(
        lf.hp < lf.max_hp || opp.hp < opp.max_hp,
        "Ghost AI duel should exchange combat hits"
    );
}

#[test]
fn salvage_target_craft_and_gem_socketing_fusion() {
    use crate::models::GemKind;

    let mut engine = GameEngine::new_fresh();
    engine.player.level = 50;
    engine.player.gold = 50_000;
    engine.player.inventory.clear();

    // Create a Tier V Legendary weapon (guaranteed 2-3 sockets) and socket a Ruby gem
    let leg = engine.create_inventory_item("dragon_slayer_blade");
    assert!(leg.max_sockets >= 2);
    let leg_id = leg.instance_id.clone();
    engine.player.inventory.push(leg);
    engine.equip_item(&leg_id).expect("equip tier 5 weapon");

    let atk_before_gem = engine.derived_stats().atk;
    engine.add_gem(GemKind::Ruby, 1, 4);
    engine
        .fuse_gems(GemKind::Ruby, 1)
        .expect("fuse 3x Lv.1 Ruby -> 1x Lv.2 Ruby");
    assert!(engine
        .player
        .gems
        .iter()
        .any(|g| g.kind == GemKind::Ruby && g.grade == 2 && g.count == 1));

    engine
        .socket_gem(None, Some(EquipSlot::Weapon), GemKind::Ruby, 2)
        .expect("socket Lv.2 Ruby into equipped weapon");
    let stats_with_gem = engine.derived_stats();
    assert!(stats_with_gem.atk > atk_before_gem);
    assert!(stats_with_gem.gem_fire_bonus > 0.0);

    engine
        .unsocket_gem(None, Some(EquipSlot::Weapon), 0)
        .expect("unsocket Ruby returns gem to bag");
    assert_eq!(engine.derived_stats().atk, atk_before_gem);

    // Salvage recovers socketed gem + grants Forge Essence; locked items are protected
    let mut locked_item = engine.create_inventory_item("steel_longsword");
    locked_item.locked = true;
    let mut loose_item = engine.create_inventory_item("steel_longsword");
    loose_item.max_sockets = 1;
    let loose_id = loose_item.instance_id.clone();
    engine.player.inventory.push(locked_item);
    engine.player.inventory.push(loose_item);
    engine
        .socket_gem(Some(&loose_id), None, GemKind::Ruby, 2)
        .expect("socket gem into loose inv item");
    let essence_before = engine.player.forge_essence;
    engine.salvage_item(&loose_id).expect("salvage item");
    assert!(engine.player.forge_essence > essence_before);
    // Socketed Lv.2 Ruby was safely returned on salvage
    assert!(engine
        .player
        .gems
        .iter()
        .any(|g| g.kind == GemKind::Ruby && g.grade == 2 && g.count >= 1));

    // Target Craft exact Spear weapon (never Mythic)
    engine.player.forge_essence = 1000;
    let inv_before = engine.player.inventory.len();
    engine
        .craft_target_weapon(WeaponType::Spear)
        .expect("target craft Spear");
    assert_eq!(engine.player.inventory.len(), inv_before + 1);
    let crafted = engine.player.inventory.last().unwrap();
    let crafted_def = engine.items_map.get(&crafted.item_id).unwrap();
    assert_eq!(crafted_def.weapon_type, Some(WeaponType::Spear));
    assert_ne!(crafted_def.rarity, ItemRarity::Mythic);
}

#[test]
fn evolving_pet_feeding_and_stage_evolution() {
    use crate::models::PetProgress;

    let mut engine = GameEngine::new_fresh();
    assert_eq!(engine.catalog.pets.len(), 16);
    assert_eq!(
        engine
            .catalog
            .pets
            .iter()
            .filter(|p| p.sheet == "pets_mythic")
            .count(),
        8
    );
    assert_eq!(
        engine
            .catalog
            .pets
            .iter()
            .filter(|p| p.sheet == "pets_dark")
            .count(),
        8
    );
    for pet_def in &engine.catalog.pets {
        assert_eq!(
            pet_def.stage_names.len(),
            8,
            "Pet {} should define all 8 evolution stage names",
            pet_def.id
        );
    }

    // Verify exact 8-stage level thresholds (Lv.1, 5, 10, 18, 28, 40, 55, 70)
    let mut probe = PetProgress {
        id: "probe".to_string(),
        unlocked: true,
        level: 1,
        exp: 0,
        exp_to_next: 45,
    };
    for (lv, expected_stage) in [
        (1, 1),
        (4, 1),
        (5, 2),
        (10, 3),
        (18, 4),
        (28, 5),
        (40, 6),
        (55, 7),
        (70, 8),
    ] {
        probe.level = lv;
        assert_eq!(probe.stage(), expected_stage);
    }

    engine.player.gold = 20_000;
    engine.player.forge_essence = 100;
    engine.player.inventory.clear();

    // Unlock and equip a paid pet (snow_owl, bonus = magic_find)
    engine.unlock_pet("snow_owl").expect("unlock snow_owl");
    assert_eq!(engine.player.active_pet_id.as_deref(), Some("snow_owl"));
    let mf_before = engine.derived_stats().magic_find;

    // Feed surplus Tier 2 Uncommon gear to evolve multiple stages
    for _ in 0..50 {
        let item = engine.create_inventory_item("iron_shortsword");
        engine.player.inventory.push(item);
    }
    engine
        .feed_pet_surplus("snow_owl")
        .expect("feed surplus to snow_owl");
    let lv_after_surplus = engine
        .player
        .pets
        .iter()
        .find(|p| p.id == "snow_owl")
        .unwrap()
        .level;
    assert!(
        lv_after_surplus >= 18,
        "Pet should reach Stage 4+ (Lv.18+), got Lv.{}",
        lv_after_surplus
    );

    // Also feed Forge Essence directly to Pet
    let ess_before = engine.player.forge_essence;
    engine
        .feed_pet_essence("snow_owl", 30)
        .expect("feed forge essence to snow_owl");
    assert_eq!(engine.player.forge_essence, ess_before - 30);

    let pet = engine
        .player
        .pets
        .iter()
        .find(|p| p.id == "snow_owl")
        .unwrap();
    assert!(pet.stage() >= 4);
    assert!(engine.derived_stats().magic_find > mf_before);
}

#[test]
fn bestiary_milestones_titles_offline_progress_and_pomodoro() {
    let mut engine = GameEngine::new_fresh();
    assert!(engine.catalog.titles.len() >= 12);

    let monster_id = engine.catalog.monsters[0].id.clone();
    assert!((engine.bestiary_damage_bonus(&monster_id) - 0.0).abs() < 1e-5);
    let bp_before = engine.player.breakthrough_points;
    for _ in 0..50 {
        engine.record_bestiary_kill(&monster_id, false);
    }
    assert!((engine.bestiary_damage_bonus(&monster_id) - 0.05).abs() < 1e-5);
    assert_eq!(engine.player.breakthrough_points, bp_before + 1);

    // Titles unlock & apply stat bonus + floating title name
    engine.player.gold = 200_000;
    engine.check_and_unlock_titles();
    assert!(engine
        .player
        .unlocked_titles
        .iter()
        .any(|t| t == "taskbar_tycoon"));
    engine
        .equip_title(Some("taskbar_tycoon"))
        .expect("equip taskbar_tycoon");
    let st = engine.derived_stats();
    assert!(st.equipped_title_name.is_some());
    assert!(st.gold_find > 0.0);

    // Offline progress: < 10 minutes yields None; 2 hours yields capped Gold & EXP
    assert!(engine.compute_offline_reward(5 * 60 * 1000).is_none());
    let reward = engine
        .compute_offline_reward(2 * 60 * 60 * 1000)
        .expect("2h offline reward");
    assert!(reward.gold > 0 && reward.exp > 0);
    let gold_before = engine.player.gold;
    engine.pending_offline_reward = Some(reward.clone());
    engine.claim_offline_reward().expect("claim offline reward");
    assert_eq!(engine.player.gold, gold_before + reward.gold);
    assert!(engine.pending_offline_reward.is_none());

    // Pomodoro Raid 25 min -> complete grants Gold, Forge Essence, Gem, and increments sessions
    engine.start_pomodoro(25).expect("start 25m pomodoro");
    assert!(engine.player.pomodoro.active);
    let ess_before = engine.player.forge_essence;
    let gems_before: u32 = engine.player.gems.iter().map(|g| g.count).sum();
    engine.complete_pomodoro_session();
    assert!(!engine.player.pomodoro.active);
    assert_eq!(engine.player.pomodoro.completed_sessions, 1);
    assert!(engine.player.forge_essence > ess_before);
    let gems_after: u32 = engine.player.gems.iter().map(|g| g.count).sum();
    assert_eq!(gems_after, gems_before + 1);
}

#[test]
fn lan_trade_anti_dupe_commit_and_coop_boss_hp_scaling() {
    use crate::models::DungeonKind;

    let mut engine = GameEngine::new_fresh();
    engine.player.gold = 2000;
    engine.player.inventory.clear();

    let item_out = engine.create_inventory_item("wooden_sword");
    let out_id = item_out.instance_id.clone();
    engine.player.inventory.push(item_out);
    let item_in = engine.create_inventory_item("steel_longsword");

    // Duplicate outgoing ID MUST be rejected (anti-dupe)
    assert!(engine
        .commit_lan_trade(&[out_id.clone(), out_id.clone()], 100, vec![item_in.clone()], 250)
        .is_err());
    assert_eq!(engine.player.gold, 2000);

    // Valid atomic trade succeeds & mints new local instance_id
    engine
        .commit_lan_trade(&[out_id.clone()], 100, vec![item_in.clone()], 250)
        .expect("atomic LAN trade commit");
    assert_eq!(engine.player.gold, 2150);
    assert!(!engine.player.inventory.iter().any(|i| i.instance_id == out_id));
    assert_eq!(engine.player.inventory.len(), 1);
    assert_eq!(engine.player.inventory[0].item_id, "steel_longsword");
    assert_ne!(engine.player.inventory[0].instance_id, item_in.instance_id);

    // Co-op Boss HP scales by 1.0 + 0.70 * (party_size - 1)
    let mut solo = GameEngine::new_fresh();
    solo.player.level = 20;
    solo.enter_dungeon(DungeonKind::BossRush, 1).expect("solo boss rush");
    let solo_boss_hp = solo.monsters.iter().find(|m| m.is_boss).unwrap().max_hp;

    let mut coop3 = GameEngine::new_fresh();
    coop3.player.level = 20;
    coop3
        .enter_coop_dungeon(DungeonKind::BossRush, 1, 3)
        .expect("3-player coop boss rush");
    let coop3_boss_hp = coop3.monsters.iter().find(|m| m.is_boss).unwrap().max_hp;

    // 3 players => 2.4x Boss HP (allow rounding margin)
    assert!(
        coop3_boss_hp >= ((solo_boss_hp as f32) * 2.2) as i32,
        "Expected 3-player Co-op Boss HP ({coop3_boss_hp}) >= 2.2x solo ({solo_boss_hp})"
    );
}

#[test]
fn wing_wardrobe_unlock_milestones_and_equip() {
    use crate::lan_pvp::{decode_ghost_code, encode_ghost_code};

    let mut engine = GameEngine::new_fresh();
    assert!(engine.player.unlocked_wings.is_empty());
    // Equipping a locked wing fails
    assert!(engine.equip_wing(Some(0)).is_err());
    assert!(engine.equip_wing(Some(64)).is_err());

    // Reach Lv.10 -> starter wings unlock
    engine.player.level = 10;
    engine.check_and_unlock_wings();
    assert!(engine.player.unlocked_wings.contains(&0));
    assert!(engine.player.unlocked_wings.contains(&32));

    // Rebirth 1 + Paladin unlocks Angel/Paladin themed wings
    engine.player.rebirth_count = 1;
    engine.player.advanced_class = Some("paladin".to_string());
    engine.check_and_unlock_wings();
    assert!(engine.player.unlocked_wings.contains(&4));
    assert!(engine.player.unlocked_wings.contains(&5));

    // Equip unlocked wing #5 and confirm it syncs into PvP/Ghost Profile roundtrip
    engine.equip_wing(Some(5)).expect("equip unlocked wing #5");
    assert_eq!(engine.player.equipped_wing_id, Some(5));
    let profile = engine.build_pvp_profile();
    assert_eq!(profile.equipped_wing_id, Some(5));
    let code = encode_ghost_code(&profile).expect("encode ghost with wing");
    let decoded = decode_ghost_code(&code).expect("decode ghost with wing");
    assert_eq!(decoded.equipped_wing_id, Some(5));

    // Reset back to Auto mode (`None`)
    engine.equip_wing(None).expect("reset wing to auto");
    assert_eq!(engine.player.equipped_wing_id, None);
}



