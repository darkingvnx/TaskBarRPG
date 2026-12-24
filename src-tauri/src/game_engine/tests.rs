use super::*;

#[test]
fn loads_v40_catalog_with_balance_and_40_skills() {
    let engine = GameEngine::new_fresh();
    assert_eq!(engine.catalog.zones.len(), 6);
    assert_eq!(engine.catalog.classes.len(), 5);
    assert_eq!(engine.catalog.skills.len(), 40);
    assert!(engine.catalog.monsters.len() >= 31);
    assert!(engine.catalog.items.len() >= 100);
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

    engine.deal_damage_to_monster(
        boss_uid,
        (max_hp as f32) * 0.60,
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
    engine.set_vfx_settings(false, 0.25, true);
    assert!(!engine.vfx_settings.fullscreen_enabled);
    assert!((engine.vfx_settings.vfx_opacity - 0.25).abs() < 1e-5);
    assert!(engine.vfx_settings.focus_mode);
}

