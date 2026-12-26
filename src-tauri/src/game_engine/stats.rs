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

    pub fn derived_stats(&self) -> DerivedStats {
        let class_def = self.active_class();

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

        let mut set_counts: HashMap<String, u8> = HashMap::new();
        let mut element_resists: HashMap<String, f32> = HashMap::new();
        let mut attack_element = Element::Physical;

        for inv in self.player.equipment.iter() {
            if let Some(item_def) = self.items_map.get(&inv.item_id) {
                let enh_mult = Self::enhance_stat_multiplier(inv.enhance_level);
                raw_max_hp += ((item_def.hp_bonus as f32) * enh_mult).round() as i32;
                raw_atk += ((item_def.atk_bonus as f32) * enh_mult).round() as i32;
                raw_def += ((item_def.def_bonus as f32) * enh_mult).round() as i32;
                crit_rate += item_def.crit_rate_bonus * enh_mult;
                if item_def.slot == EquipSlot::Weapon {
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
                        // Specialized weapon_type identity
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

                        // +15% Class Resonance reward for matching class weapon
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
                        // Wrong class weapon penalty: -65% actual damage & disables resonance!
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

        // Elixir Buffs (5 min ATK +25% & Luck +30% Magic Find)
        let atk_elixir_active =
            self.player.consumables.atk_buff_remaining_ms > 0 || self.player.buff_remaining_ms > 0;
        let buff_atk_mult = if atk_elixir_active { 1.25 } else { 1.0 };
        if self.player.consumables.luck_buff_remaining_ms > 0 {
            magic_find += 0.30;
        }

        let max_hp = ((raw_max_hp as f32)
            * class_def.hp_mult
            * weapon_hp_mult
            * set_hp_mult
            * talent_hp_mult)
            .round() as i32;
        let atk = ((raw_atk as f32)
            * class_def.atk_mult
            * weapon_atk_mult
            * set_atk_mult
            * talent_atk_mult
            * buff_atk_mult)
            .round() as i32;
        let def = ((raw_def as f32)
            * class_def.def_mult
            * weapon_def_mult
            * set_def_mult
            * talent_def_mult)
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

        DerivedStats {
            max_hp: max_hp.max(20),
            atk: atk.max(1),
            def: def.max(0),
            crit_rate: crit_rate.clamp(0.05, 0.95),
            crit_damage: crit_damage.clamp(1.5, 3.5),
            speed: (class_def.speed_mult * (1.0 + atk_speed_bonus) * biome_speed_mult)
                .clamp(0.65, 2.8),
            attack_range: (class_def.attack_range + range_bonus).clamp(36.0, 220.0),
            lifesteal: lifesteal.clamp(0.0, 0.30),
            gold_find: gold_find.clamp(0.0, 3.5),
            magic_find: magic_find.clamp(0.0, 3.5),
            cdr: cdr.clamp(0.0, 0.50),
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
            armor_pen: armor_pen.clamp(0.0, 0.50),
            attack_element,
            element_resists,
        }
    }

}
