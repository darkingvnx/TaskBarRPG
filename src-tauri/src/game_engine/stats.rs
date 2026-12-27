use super::*;

impl GameEngine {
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

    pub(crate) fn is_melee_class(&self) -> bool {
        matches!(self.player.class_id.as_str(), "knight" | "assassin")
    }

    /// V4.0 Piecewise smooth EXP curve driven by `assets/data/balance.json`:
    /// - Early/Mid (Lv.1..=pivot_level): `base * early_growth^(L - 1)`
    /// - Late (Lv > pivot_level): `base_at_pivot * late_growth^(L - pivot)` so Lv.25..50 stays achievable.
    pub fn exp_curve_from_cfg(cfg: &crate::models::ExpCurveConfig, level: u32) -> u64 {
        let lv = level.max(1).min(cfg.max_exponent_level);
        let pivot = cfg.pivot_level.max(1);
        if lv <= pivot {
            let exp = (lv - 1) as i32;
            (cfg.base_exp * cfg.early_growth.powi(exp)).round().max(1.0) as u64
        } else {
            let at_pivot = cfg.base_exp * cfg.early_growth.powi((pivot - 1) as i32);
            let late_exp = (lv - pivot) as i32;
            (at_pivot * cfg.late_growth.powi(late_exp)).round().max(1.0) as u64
        }
    }

    pub fn exp_curve_for(&self, level: u32) -> u64 {
        Self::exp_curve_from_cfg(&self.catalog.balance.exp_curve, level)
    }

    #[allow(dead_code)]
    pub fn exp_curve(level: u32) -> u64 {
        Self::exp_curve_from_cfg(&BalanceConfig::default().exp_curve, level)
    }

    fn enhance_stat_multiplier(enhance_level: u8) -> f32 {
        let lv = enhance_level.min(MAX_ENHANCE_LEVEL);
        if lv <= 10 {
            1.0 + 0.10 * (lv as f32)
        } else {
            2.0 + 0.12 * ((lv - 10) as f32)
        }
    }

    pub fn rebirth_required_level(&self) -> u32 {
        50 + self.player.rebirth_count * 15
    }

    pub fn max_level_cap(&self) -> u32 {
        self.rebirth_required_level()
    }

    pub fn max_active_summons(&self) -> usize {
        if self.player.advanced_class.as_deref() == Some("ancient_overlord") {
            5
        } else {
            MAX_ACTIVE_SUMMONS
        }
    }

    pub fn derived_stats(&self) -> DerivedStats {
        let class_def = self.active_class();
        let adv_def = self
            .player
            .advanced_class
            .as_deref()
            .and_then(|id| self.advanced_classes_map.get(id));

        let mut raw_max_hp = self.player.base_max_hp;
        let mut raw_atk = self.player.base_atk;
        let mut raw_def = self.player.base_def;
        let mut crit_rate = self.player.base_crit_rate + class_def.crit_rate_bonus;
        let mut crit_damage = self.player.base_crit_damage;
        let mut lifesteal = 0.0_f32;
        let mut atk_speed_bonus = 0.0_f32;
        let mut gold_find = 0.0_f32;
        let mut magic_find = (self.threat_level as f32) * 0.10;
        let mut cdr = 0.0_f32;
        let mut range_bonus = 0.0_f32;
        let mut armor_pen = 0.0_f32;
        let mut ult_damage_mult = 1.0_f32;
        let mut summon_hp_mult = 1.0_f32;
        let mut summon_speed_mult = 1.0_f32;
        let mut summon_atk_mult = 1.0_f32;
        let mut dodge_rate = 0.0_f32;
        let mut skill_damage_mult = 1.0_f32;
        let mut pvp_crit_resist = 0.0_f32;
        let mut pvp_armor_pen = 0.0_f32;
        let mut pvp_heal_cut = 0.0_f32;
        let mut active_mythic_passives: Vec<crate::models::MythicPassive> = Vec::new();
        let mut has_legendary_gear = false;
        let mut has_mythic_gear = false;
        let has_relic = self.player.equipment.relic.is_some();
        let mut exp_bonus = 0.0_f32;
        let mut gem_fire_bonus = 0.0_f32;
        let mut gem_ice_slow = 0.0_f32;
        let mut gem_lightning_chain = 0.0_f32;
        let mut gem_poison_dot = 0.0_f32;

        let mut set_counts: HashMap<String, u8> = HashMap::new();
        let mut element_resists: HashMap<String, f32> = HashMap::new();
        let mut attack_element = Element::Physical;

        for inv in self.player.equipment.iter() {
            let mut is_weapon_slot = false;
            if let Some(item_def) = self.items_map.get(&inv.item_id) {
                let enh_mult = Self::enhance_stat_multiplier(inv.enhance_level);
                raw_max_hp += ((item_def.hp_bonus as f32) * enh_mult).round() as i32;
                raw_atk += ((item_def.atk_bonus as f32) * enh_mult).round() as i32;
                raw_def += ((item_def.def_bonus as f32) * enh_mult).round() as i32;
                crit_rate += item_def.crit_rate_bonus * enh_mult;
                if item_def.rarity == ItemRarity::Legendary {
                    has_legendary_gear = true;
                } else if item_def.rarity == ItemRarity::Mythic {
                    has_mythic_gear = true;
                }
                if let Some(mp) = item_def.mythic_passive {
                    if !active_mythic_passives.contains(&mp) {
                        active_mythic_passives.push(mp);
                    }
                }
                pvp_crit_resist += item_def.pvp_crit_resist;
                pvp_armor_pen += item_def.pvp_armor_pen;
                pvp_heal_cut += item_def.pvp_heal_cut;
                if item_def.slot == EquipSlot::Weapon {
                    is_weapon_slot = true;
                    attack_element = item_def.element;
                }
                if let Some(res_el) = item_def.element_resist {
                    let entry = element_resists
                        .entry(res_el.as_str().to_string())
                        .or_insert(0.0);
                    *entry = (*entry + item_def.resist_value).min(0.75);
                }
                if let Some(ref sid) = item_def.set_id {
                    *set_counts.entry(sid.clone()).or_insert(0) += 1;
                }
            }
            for af in &inv.affixes {
                match af.kind {
                    AffixKind::Lifesteal => lifesteal += af.value,
                    AffixKind::AttackSpeed => atk_speed_bonus += af.value,
                    AffixKind::GoldFind => gold_find += af.value,
                    AffixKind::CritRate => crit_rate += af.value,
                    AffixKind::CooldownReduction => cdr += af.value,
                    AffixKind::MagicFind => magic_find += af.value,
                }
            }
            // V7.0 Socketed Elemental Gems
            for gem in &inv.socketed_gems {
                let g = gem.grade.clamp(1, 5) as f32;
                match gem.kind {
                    GemKind::Ruby => {
                        raw_atk += (6.0 * g).round() as i32;
                        gem_fire_bonus += 0.04 * g;
                        if is_weapon_slot && attack_element == Element::Physical {
                            attack_element = Element::Fire;
                        }
                    }
                    GemKind::Sapphire => {
                        cdr += 0.025 * g;
                        gem_ice_slow += 0.06 * g;
                    }
                    GemKind::Topaz => {
                        magic_find += 0.05 * g;
                        gem_lightning_chain += 0.05 * g;
                    }
                    GemKind::Emerald => {
                        atk_speed_bonus += 0.03 * g;
                        gem_poison_dot += 0.05 * g;
                    }
                    GemKind::Amethyst => {
                        lifesteal += 0.015 * g;
                        pvp_crit_resist += 0.03 * g;
                    }
                }
            }
        }

        // Weapon-Class compatibility, WeaponType specialization & Class Resonance (+15% vs -65% DMG penalty)
        let mut weapon_compatible = true;
        let mut weapon_warning: Option<String> = None;
        let mut weapon_resonance: Option<String> = None;
        let mut equipped_weapon_type: Option<WeaponType> = None;
        let mut equipped_weapon_passive: Option<WeaponPassive> = None;
        let mut equipped_weapon_enhance: u8 = 0;

        let mut weapon_atk_mult = 1.0_f32;
        let mut weapon_def_mult = 1.0_f32;
        let mut weapon_hp_mult = 1.0_f32;

        if let Some(ref w_inv) = self.player.equipment.weapon {
            equipped_weapon_passive = w_inv.weapon_passive;
            equipped_weapon_enhance = w_inv.enhance_level;
            if let Some(w_def) = self.items_map.get(&w_inv.item_id) {
                equipped_weapon_type = w_def.weapon_type;
                if let Some(wtype) = w_def.weapon_type {
                    if wtype.owner_class() == self.player.class_id {
                        weapon_compatible = true;
                        match wtype {
                            WeaponType::Sword => {
                                weapon_atk_mult *= 1.05;
                                weapon_def_mult *= 1.08;
                            }
                            WeaponType::Greatsword => {
                                weapon_atk_mult *= 1.22;
                                atk_speed_bonus -= 0.14;
                            }
                            WeaponType::Spear => {
                                range_bonus += 24.0;
                                armor_pen += 0.22;
                            }
                            WeaponType::Longbow => {
                                range_bonus += 28.0;
                                crit_rate += 0.10;
                            }
                            WeaponType::Crossbow => {
                                weapon_atk_mult *= 1.16;
                                armor_pen += 0.20;
                            }
                            WeaponType::TwinBow => {
                                atk_speed_bonus += 0.24;
                                weapon_atk_mult *= 0.95;
                            }
                            WeaponType::Staff => {
                                weapon_atk_mult *= 1.14;
                            }
                            WeaponType::Wand => {
                                atk_speed_bonus += 0.16;
                                cdr += 0.10;
                            }
                            WeaponType::Grimoire => {
                                ult_damage_mult += 0.35;
                            }
                            WeaponType::Dagger => {
                                crit_rate += 0.10;
                                atk_speed_bonus += 0.15;
                            }
                            WeaponType::TwinBlades => {
                                atk_speed_bonus += 0.22;
                                lifesteal += 0.04;
                            }
                            WeaponType::Katana => {
                                weapon_atk_mult *= 1.12;
                                crit_damage += 0.15;
                            }
                            WeaponType::Scepter => {
                                summon_hp_mult += 0.35;
                                weapon_hp_mult *= 1.10;
                            }
                            WeaponType::SpiritBell => {
                                summon_speed_mult += 0.30;
                                atk_speed_bonus += 0.08;
                            }
                            WeaponType::AncientTome => {
                                summon_atk_mult += 0.22;
                                weapon_atk_mult *= 1.10;
                            }
                        }

                        let res_text = match self.player.class_id.as_str() {
                            "knight" => {
                                weapon_atk_mult *= 1.15;
                                weapon_def_mult *= 1.15;
                                "Cộng hưởng Hiệp Sĩ (+15% ATK & DEF)"
                            }
                            "archer" => {
                                crit_rate += 0.08;
                                atk_speed_bonus += 0.15;
                                "Cộng hưởng Cung Thủ (+15% Tốc bắn & +8% Crit)"
                            }
                            "mage" => {
                                weapon_atk_mult *= 1.15;
                                cdr += 0.06;
                                "Cộng hưởng Pháp Sư (+15% Sát thương phép)"
                            }
                            "assassin" => {
                                weapon_atk_mult *= 1.15;
                                crit_damage += 0.15;
                                "Cộng hưởng Sát Thủ (+15% ATK & +15% Crit DMG)"
                            }
                            "summoner" => {
                                summon_atk_mult += 0.15;
                                summon_hp_mult += 0.15;
                                weapon_atk_mult *= 1.15;
                                "Cộng hưởng Triệu Hồi (+15% Sức mạnh Đệ tử)"
                            }
                            _ => "Cộng hưởng Hệ phái (+15%)",
                        };
                        weapon_resonance = Some(format!("{} • {}", wtype.label(), res_text));
                    } else {
                        weapon_compatible = false;
                        weapon_atk_mult *= 0.35;
                        weapon_warning = Some(
                            "⚠️ Vũ khí không phù hợp hệ phái (-65% Sát thương)".to_string(),
                        );
                    }
                }
            }
        }

        // 3 Equipment Sets (2-piece & 4-piece bonuses)
        let mut active_sets: Vec<SetBonusStatus> = Vec::new();
        let mut set_atk_mult = 1.0_f32;
        let mut set_hp_mult = 1.0_f32;
        let mut set_def_mult = 1.0_f32;

        let set_specs = [
            ("warlord", "Chiến Thần"),
            ("shadow", "Sát Ảnh"),
            ("fortune", "Hoàng Kim"),
        ];
        for (sid, sname) in set_specs {
            let cnt = *set_counts.get(sid).unwrap_or(&0);
            if cnt == 0 {
                continue;
            }
            let b2 = cnt >= 2;
            let b4 = cnt >= 4;
            let summary = match sid {
                "warlord" => {
                    if b4 {
                        set_atk_mult *= 1.25;
                        set_hp_mult *= 1.15;
                        set_def_mult *= 1.20;
                        crit_damage += 0.15;
                        "2m: +15% ATK/HP • 4m: +25% ATK, +20% DEF, +15% CritDMG"
                    } else if b2 {
                        set_atk_mult *= 1.15;
                        set_hp_mult *= 1.15;
                        "2m: +15% ATK & +15% HP (4m: +25% ATK/+20% DEF)"
                    } else {
                        "2m: +15% ATK/HP • 4m: +25% ATK/+20% DEF"
                    }
                }
                "shadow" => {
                    if b4 {
                        crit_rate += 0.20;
                        atk_speed_bonus += 0.25;
                        lifesteal += 0.08;
                        "2m: +12% Crit/+15% Tốc • 4m: +20% Crit, +25% Tốc, +8% Hút máu"
                    } else if b2 {
                        crit_rate += 0.12;
                        atk_speed_bonus += 0.15;
                        "2m: +12% Crit & +15% Tốc đánh (4m: +20% Crit/+8% Hút máu)"
                    } else {
                        "2m: +12% Crit/+15% Tốc • 4m: +20% Crit/+8% Hút máu"
                    }
                }
                _ => {
                    if b4 {
                        gold_find += 0.75;
                        magic_find += 0.55;
                        cdr += 0.15;
                        "2m: +35% Vàng/+25% MF • 4m: +75% Vàng, +55% MF, +15% CDR"
                    } else if b2 {
                        gold_find += 0.35;
                        magic_find += 0.25;
                        "2m: +35% Vàng & +25% Magic Find (4m: +75% Vàng/+15% CDR)"
                    } else {
                        "2m: +35% Vàng/+25% MF • 4m: +75% Vàng/+55% MF"
                    }
                }
            };
            active_sets.push(SetBonusStatus {
                set_id: sid.to_string(),
                name: sname.to_string(),
                count: cnt,
                bonus_2_active: b2,
                bonus_4_active: b4,
                summary: summary.to_string(),
            });
        }

        // 4 Passive Talent Branches
        let t = &self.player.talents;
        let talent_atk_mult = 1.0 + 0.06 * (t.might as f32);
        crit_rate += 0.015 * (t.might as f32);
        let talent_hp_mult = 1.0 + 0.08 * (t.vitality as f32);
        let talent_def_mult = 1.0 + 0.06 * (t.vitality as f32);
        gold_find += 0.10 * (t.fortune as f32);
        magic_find += 0.08 * (t.fortune as f32);
        atk_speed_bonus += 0.04 * (t.agility as f32);
        cdr += 0.02 * (t.agility as f32);

        // V6.0 Rebirth Permanent Bonus (+25% ALL base stats per Rebirth + 5% per Breakthrough point)
        let rebirth_mult = 1.0 + 0.25 * (self.player.rebirth_count as f32);
        let breakthrough_mult = 1.0 + 0.05 * (self.player.breakthrough_points as f32);

        // V6.0 Advanced Class Multipliers & Exclusive Passives
        let mut adv_hp_mult = 1.0_f32;
        let mut adv_atk_mult = 1.0_f32;
        let mut adv_def_mult = 1.0_f32;
        let mut adv_spd_mult = 1.0_f32;
        let mut advanced_class_aura: Option<String> = None;

        if let Some(adv) = adv_def {
            adv_hp_mult = adv.hp_mult;
            adv_atk_mult = adv.atk_mult;
            adv_def_mult = adv.def_mult;
            adv_spd_mult = adv.speed_mult;
            crit_rate += adv.crit_rate_bonus;
            advanced_class_aura = Some(adv.aura_color.clone());
            match adv.id.as_str() {
                "berserker" => {
                    lifesteal += 0.08;
                }
                "sniper" => {
                    armor_pen += 0.25;
                    crit_damage += 0.35;
                }
                "shadow_hunter" => {
                    dodge_rate += 0.18;
                }
                "archmage" => {
                    skill_damage_mult += 0.25;
                    cdr += 0.12;
                    ult_damage_mult += 0.20;
                }
                "necromancer" => {
                    lifesteal += 0.08;
                }
                "ancient_overlord" => {
                    summon_atk_mult += 0.45;
                    summon_hp_mult += 0.45;
                }
                "spirit_master" => {
                    summon_speed_mult += 0.30;
                    summon_atk_mult += 0.20;
                }
                _ => {}
            }
        }

        // Elixir Buffs (5 min ATK +25% & Luck +30% Magic Find)
        let atk_elixir_active =
            self.player.consumables.atk_buff_remaining_ms > 0 || self.player.buff_remaining_ms > 0;
        let buff_atk_mult = if atk_elixir_active { 1.25 } else { 1.0 };
        if self.player.consumables.luck_buff_remaining_ms > 0 {
            magic_find += 0.30;
        }

        // V7.2 Active Companion Pet Passive Bonus (16 Species x 8 Evolution Stages)
        let mut pet_atk_mult = 1.0_f32;
        let mut pet_hp_mult = 1.0_f32;
        let mut pet_def_mult = 1.0_f32;
        if let Some(ref pid) = self.player.active_pet_id {
            if let (Some(p_prog), Some(p_def)) = (
                self.player.pets.iter().find(|p| &p.id == pid && p.unlocked),
                self.pets_map.get(pid),
            ) {
                let stage_scale = 1.0 + 0.14 * (p_prog.stage().saturating_sub(1) as f32);
                let val = (p_def.base_bonus
                    + p_def.per_level_bonus * (p_prog.level.saturating_sub(1) as f32))
                    * stage_scale;
                match p_def.bonus_kind.as_str() {
                    "atk_pct" => pet_atk_mult += val,
                    "gold_find" => gold_find += val,
                    "magic_find" => magic_find += val,
                    "crit_rate" => crit_rate += val,
                    "crit_damage" => crit_damage += val,
                    "hp_def_pct" => {
                        pet_hp_mult += val;
                        pet_def_mult += val;
                    }
                    "attack_speed" => atk_speed_bonus += val,
                    "cdr" => cdr += val,
                    "lifesteal" => lifesteal += val,
                    "all_stats_pct" => {
                        pet_hp_mult += val;
                        pet_atk_mult += val;
                        pet_def_mult += val;
                    }
                    _ => {}
                }
            }
        }

        // V7.0 Equipped Achievement Title Bonus
        let mut title_hp_mult = 1.0_f32;
        let mut title_atk_mult = 1.0_f32;
        let mut title_def_mult = 1.0_f32;
        let mut equipped_title_name: Option<String> = None;
        let mut equipped_title_color: Option<String> = None;
        if let Some(ref tid) = self.player.equipped_title {
            if self.player.unlocked_titles.iter().any(|u| u == tid) {
                if let Some(tdef) = self.titles_map.get(tid) {
                    equipped_title_name = Some(tdef.name.clone());
                    equipped_title_color = Some(tdef.color.clone());
                    match tdef.bonus_kind.as_str() {
                        "atk_pct" => title_atk_mult += tdef.bonus_value,
                        "hp_pct" => title_hp_mult += tdef.bonus_value,
                        "def_pct" => title_def_mult += tdef.bonus_value,
                        "all_stats_pct" => {
                            title_hp_mult += tdef.bonus_value;
                            title_atk_mult += tdef.bonus_value;
                            title_def_mult += tdef.bonus_value;
                        }
                        "pvp_armor_pen" => pvp_armor_pen += tdef.bonus_value,
                        "magic_find" => magic_find += tdef.bonus_value,
                        "gold_find" => gold_find += tdef.bonus_value,
                        "crit_rate" => crit_rate += tdef.bonus_value,
                        "attack_speed" => atk_speed_bonus += tdef.bonus_value,
                        "cdr" => cdr += tdef.bonus_value,
                        "exp_bonus" => exp_bonus += tdef.bonus_value,
                        "crit_damage" => crit_damage += tdef.bonus_value,
                        "lifesteal" => lifesteal += tdef.bonus_value,
                        _ => {}
                    }
                }
            }
        }

        let max_hp = ((raw_max_hp as f32)
            * class_def.hp_mult
            * weapon_hp_mult
            * set_hp_mult
            * talent_hp_mult
            * rebirth_mult
            * breakthrough_mult
            * adv_hp_mult
            * pet_hp_mult
            * title_hp_mult)
            .round() as i32;

        // Berserker passive: Blood Fury — lower HP grants up to +60% bonus ATK!
        let mut berserk_low_hp_mult = 1.0_f32;
        if self.player.advanced_class.as_deref() == Some("berserker") && max_hp > 0 {
            let missing_ratio =
                (1.0 - (self.player.current_hp as f32 / max_hp as f32)).clamp(0.0, 1.0);
            berserk_low_hp_mult = 1.0 + missing_ratio * 0.60;
        }

        let atk = ((raw_atk as f32)
            * class_def.atk_mult
            * weapon_atk_mult
            * set_atk_mult
            * talent_atk_mult
            * buff_atk_mult
            * rebirth_mult
            * breakthrough_mult
            * adv_atk_mult
            * berserk_low_hp_mult
            * pet_atk_mult
            * title_atk_mult)
            .round() as i32;
        let def = ((raw_def as f32)
            * class_def.def_mult
            * weapon_def_mult
            * set_def_mult
            * talent_def_mult
            * rebirth_mult
            * breakthrough_mult
            * adv_def_mult
            * pet_def_mult
            * title_def_mult)
            .round() as i32;

        // V5.0 Biome Attributes: Magic Find bonus + Speed penalty (mitigated by matching Element Resist)
        let mut biome_speed_mult = 1.0_f32;
        if self.active_dungeon.is_none() {
            if let Some(zone) = self.zones_map.get(&self.active_zone_id) {
                let be = &zone.biome_effect;
                magic_find += be.magic_find_bonus;
                if be.player_speed_penalty > 0.0 {
                    let res = be
                        .resist_element
                        .and_then(|el| element_resists.get(el.as_str()).copied())
                        .unwrap_or(0.0);
                    let eff_pen = (be.player_speed_penalty * (1.0 - res)).max(0.0);
                    biome_speed_mult = (1.0 - eff_pen).clamp(0.65, 1.0);
                }
            }
        }

        let undying_ready = active_mythic_passives
            .contains(&crate::models::MythicPassive::UndyingWill)
            && self.player.undying_cooldown_ms == 0;
        let set4_id = active_sets
            .iter()
            .find(|s| s.bonus_4_active)
            .map(|s| s.set_id.clone());
        let has_set4_bonus = set4_id.is_some();

        DerivedStats {
            max_hp: max_hp.max(20),
            atk: atk.max(1),
            def: def.max(0),
            crit_rate: crit_rate.clamp(0.05, 0.95),
            crit_damage: crit_damage.clamp(1.5, 4.0),
            speed: (class_def.speed_mult
                * adv_spd_mult
                * (1.0 + atk_speed_bonus)
                * biome_speed_mult)
                .clamp(0.65, 3.2),
            attack_range: (class_def.attack_range + range_bonus).clamp(36.0, 220.0),
            lifesteal: lifesteal.clamp(0.0, 0.35),
            gold_find: gold_find.clamp(0.0, 5.0),
            magic_find: magic_find.clamp(0.0, 5.0),
            cdr: cdr.clamp(0.0, 0.55),
            weapon_compatible,
            weapon_warning,
            weapon_resonance,
            equipped_weapon_type,
            equipped_weapon_passive,
            equipped_weapon_enhance,
            active_sets,
            ult_damage_mult,
            summon_hp_mult,
            summon_speed_mult,
            summon_atk_mult,
            armor_pen: armor_pen.clamp(0.0, 0.65),
            attack_element,
            element_resists,
            dodge_rate: dodge_rate.clamp(0.0, 0.45),
            skill_damage_mult,
            pvp_crit_resist: pvp_crit_resist.clamp(0.0, 0.60),
            pvp_armor_pen: pvp_armor_pen.clamp(0.0, 0.60),
            pvp_heal_cut: pvp_heal_cut.clamp(0.0, 0.65),
            active_mythic_passives,
            has_legendary_gear,
            has_mythic_gear,
            has_relic,
            has_set4_bonus,
            set4_id,
            advanced_class_aura,
            equipped_title_name,
            equipped_title_color,
            exp_bonus,
            gem_fire_bonus,
            gem_ice_slow,
            gem_lightning_chain,
            gem_poison_dot,
            rebirth_required_level: self.rebirth_required_level(),
            max_level_cap: self.max_level_cap(),
            undying_ready,
        }
    }

}
