use super::*;

impl GameEngine {
    pub(crate) fn create_inventory_item(&mut self, item_id: &str) -> InventoryItem {
        let seq = self.next_item_seq;
        self.next_item_seq += 1;
        let (rarity, tier, is_weapon, weapon_type) = self
            .items_map
            .get(item_id)
            .map(|d| (d.rarity, d.tier, d.slot == EquipSlot::Weapon, d.weapon_type))
            .unwrap_or((ItemRarity::Common, 1, false, None));
        let affixes = Self::roll_affixes(rarity);
        let weapon_passive = if is_weapon
            && matches!(
                rarity,
                ItemRarity::Rare | ItemRarity::Epic | ItemRarity::Legendary | ItemRarity::Mythic
            ) {
            Some(Self::roll_weapon_passive(weapon_type))
        } else {
            None
        };
        let max_sockets = Self::roll_sockets_for_item(tier, rarity);
        InventoryItem {
            instance_id: format!("itm_{seq}"),
            item_id: item_id.to_string(),
            enhance_level: 0,
            enhance_pity: 0,
            affixes,
            weapon_passive,
            locked: false,
            max_sockets,
            socketed_gems: Vec::new(),
        }
    }

    fn roll_weapon_passive(weapon_type: Option<WeaponType>) -> WeaponPassive {
        let mut rng = rand::thread_rng();
        // Signature bias on iconic weapons while still offering variety
        if rng.gen::<f32>() < 0.38 {
            match weapon_type {
                Some(WeaponType::Katana) => return WeaponPassive::BleedSlash,
                Some(WeaponType::Spear | WeaponType::Crossbow) => return WeaponPassive::ArmorBreak,
                Some(WeaponType::Staff | WeaponType::Wand) => return WeaponPassive::ChainLightning,
                Some(WeaponType::Dagger) => return WeaponPassive::VenomEdge,
                Some(WeaponType::Longbow) => return WeaponPassive::FrostStrike,
                Some(WeaponType::TwinBlades) => return WeaponPassive::BloodCrit,
                _ => {}
            }
        }
        let all = [
            WeaponPassive::FrostStrike,
            WeaponPassive::VenomEdge,
            WeaponPassive::ChainLightning,
            WeaponPassive::BloodCrit,
            WeaponPassive::ArmorBreak,
            WeaponPassive::BleedSlash,
        ];
        all[rng.gen_range(0..all.len())]
    }

    /// Rare -> 1 affix, Epic -> 2 affixes, Legendary -> 3 affixes, Mythic -> 4 affixes.
    fn roll_affixes(rarity: ItemRarity) -> Vec<ItemAffix> {
        let count = match rarity {
            ItemRarity::Common | ItemRarity::Uncommon => 0,
            ItemRarity::Rare => 1,
            ItemRarity::Epic => 2,
            ItemRarity::Legendary => 3,
            ItemRarity::Mythic => 4,
        };
        if count == 0 {
            return Vec::new();
        }
        let tier_scale = match rarity {
            ItemRarity::Rare => 1.0,
            ItemRarity::Epic => 1.45,
            ItemRarity::Legendary => 2.0,
            ItemRarity::Mythic => 2.6,
            _ => 1.0,
        };

        let mut pool = vec![
            AffixKind::Lifesteal,
            AffixKind::AttackSpeed,
            AffixKind::GoldFind,
            AffixKind::CritRate,
            AffixKind::CooldownReduction,
            AffixKind::MagicFind,
        ];
        let mut rng = rand::thread_rng();
        let mut out = Vec::with_capacity(count);
        for _ in 0..count {
            if pool.is_empty() {
                break;
            }
            let idx = rng.gen_range(0..pool.len());
            let kind = pool.swap_remove(idx);
            let raw: f32 = match kind {
                AffixKind::Lifesteal => rng.gen_range(0.012..=0.028) * tier_scale,
                AffixKind::AttackSpeed => rng.gen_range(0.03..=0.075) * tier_scale,
                AffixKind::GoldFind => rng.gen_range(0.05..=0.12) * tier_scale,
                AffixKind::CritRate => rng.gen_range(0.015..=0.04) * tier_scale,
                AffixKind::CooldownReduction => rng.gen_range(0.025..=0.065) * tier_scale,
                AffixKind::MagicFind => rng.gen_range(0.04..=0.09) * tier_scale,
            };
            // Round to 3 decimal places for crisp UI percentage display
            let value = (raw * 1000.0).round() / 1000.0;
            out.push(ItemAffix { kind, value });
        }
        out
    }

    pub(crate) fn alloc_uid(&mut self) -> u64 {
        let uid = self.next_entity_uid;
        self.next_entity_uid += 1;
        uid
    }

    pub fn sell_bonus_multiplier(&self) -> f32 {
        1.0 + 0.05 * ((self.shop_level.saturating_sub(1)) as f32)
    }

    /// Economy Rebalance: Common & Uncommon sell multiplier comes from `balance.json`.
    pub fn item_sell_price(&self, item: &InventoryItem) -> u64 {
        let (base, rarity) = self
            .items_map
            .get(&item.item_id)
            .map(|d| (d.sell_value, d.rarity))
            .unwrap_or((10, ItemRarity::Common));
        let rarity_mult = match rarity {
            ItemRarity::Common | ItemRarity::Uncommon => {
                self.catalog.balance.combat_balance.common_uncommon_sell_mult
            }
            _ => 1.0,
        };
        let enh_bonus = 1.0 + 0.15 * (item.enhance_level as f32);
        ((base as f32) * rarity_mult * enh_bonus * self.sell_bonus_multiplier())
            .round()
            .max(1.0) as u64
    }

    pub fn enhance_success_rate_for(&self, next_level: u8, pity_stacks: u8) -> f32 {
        if next_level <= 10 {
            return 1.0;
        }
        let cfg = &self.catalog.balance.enhance;
        let idx = (next_level.saturating_sub(11)) as usize;
        let base = cfg
            .rates_above_10
            .get(idx)
            .copied()
            .or_else(|| cfg.rates_above_10.last().copied())
            .unwrap_or(0.28);
        let pity_bonus = (pity_stacks as f32) * cfg.pity_bonus_per_fail;
        (base + pity_bonus).clamp(0.05, 1.0)
    }

    pub fn enhance_cost(&self, item: &InventoryItem) -> Option<u64> {
        let cfg = &self.catalog.balance.enhance;
        if item.enhance_level >= cfg.max_level {
            return None;
        }
        let rarity_base = match self
            .items_map
            .get(&item.item_id)
            .map(|d| d.rarity)
            .unwrap_or(ItemRarity::Common)
        {
            ItemRarity::Common => cfg.rarity_base_cost.common,
            ItemRarity::Uncommon => cfg.rarity_base_cost.uncommon,
            ItemRarity::Rare => cfg.rarity_base_cost.rare,
            ItemRarity::Epic => cfg.rarity_base_cost.epic,
            ItemRarity::Legendary => cfg.rarity_base_cost.legendary,
            ItemRarity::Mythic => cfg.rarity_base_cost.mythic,
        };
        let next = (item.enhance_level as f64) + 1.0;
        let high_tier_mult = if next > 10.0 {
            1.0 + (next - 10.0) * cfg.high_tier_cost_step
        } else {
            1.0
        };
        Some((rarity_base * next.powf(cfg.cost_exponent) * high_tier_mult).round() as u64)
    }

    pub fn reforge_cost(&self, item: &InventoryItem) -> Option<u64> {
        let def = self.items_map.get(&item.item_id)?;
        let base = match def.rarity {
            ItemRarity::Common | ItemRarity::Uncommon => return None,
            ItemRarity::Rare => 90,
            ItemRarity::Epic => 220,
            ItemRarity::Legendary => 460,
            ItemRarity::Mythic => 920,
        };
        Some(base + (def.tier as u64) * 35)
    }

    pub fn inventory_expand_cost(&self) -> Option<u64> {
        if self.player.inventory_capacity >= MAX_INV_CAPACITY {
            return None;
        }
        let steps = (self.player.inventory_capacity.saturating_sub(DEFAULT_INV_CAPACITY))
            / INV_EXPAND_STEP;
        Some((150.0 * 1.55_f64.powi(steps as i32)).round() as u64)
    }

    pub fn shop_upgrade_cost(&self) -> Option<u64> {
        if self.shop_level >= MAX_SHOP_LEVEL {
            return None;
        }
        Some((260.0 * 1.68_f64.powi((self.shop_level - 1) as i32)).round() as u64)
    }

    pub fn shop_refresh_cost(&self) -> u64 {
        35 + (self.shop_level as u64) * 20
    }

    pub fn shop_small_potion_cost(&self) -> u64 {
        28 + (self.player.level as u64) * 7
    }

    pub fn shop_large_potion_cost(&self) -> u64 {
        65 + (self.player.level as u64) * 14
    }

    pub fn shop_potion_cost(&self) -> u64 {
        self.shop_small_potion_cost()
    }

    pub fn shop_buff_cost(&self) -> u64 {
        115 + (self.player.level as u64) * 24
    }

    pub fn shop_luck_buff_cost(&self) -> u64 {
        130 + (self.player.level as u64) * 26
    }

    pub fn shop_mystery_box_cost(&self) -> u64 {
        160 + (self.shop_level as u64) * 65 + (self.player.level as u64) * 18
    }

    fn shop_slot_count(&self) -> usize {
        match self.shop_level {
            1..=3 => 4,
            4..=6 => 5,
            _ => 6,
        }
    }

    /// V6.0: Shop is strictly capped at Epic — Legendary & Mythic are Dungeon-exclusive!
    pub(crate) fn roll_shop_rarity(&self) -> ItemRarity {
        let lv = (self.shop_level.saturating_sub(1)) as f32; // 0..=9
        let epic = (3.5 + lv * 3.1).min(32.0);
        let rare = (14.0 + lv * 3.2).min(42.0);
        let uncommon = (34.0 - lv * 1.0).max(20.0);
        let common = (100.0 - epic - rare - uncommon).max(6.0);

        let total = common + uncommon + rare + epic;
        let mut roll = rand::thread_rng().gen_range(0.0..total);
        if roll < epic {
            return ItemRarity::Epic;
        }
        roll -= epic;
        if roll < rare {
            return ItemRarity::Rare;
        }
        roll -= rare;
        if roll < uncommon {
            return ItemRarity::Uncommon;
        }
        ItemRarity::Common
    }

    pub(crate) fn effective_progression_level(&self) -> u32 {
        self.player
            .level
            .saturating_add(self.player.rebirth_count.saturating_mul(50))
    }

    /// Computes maximum `req_level` allowed to drop/appear in Shop based on player level & active zone.
    pub fn max_allowed_req_level(&self, is_boss: bool) -> u32 {
        let zone_rec = self
            .zones_map
            .get(&self.active_zone_id)
            .map(|z| z.recommended_level)
            .unwrap_or(1);
        let eff = self.effective_progression_level().max(zone_rec);
        let buf = if is_boss {
            self.catalog.balance.drop_gating.boss_level_buffer
        } else {
            self.catalog.balance.drop_gating.normal_level_buffer
        };
        eff.saturating_add(buf).max(1)
    }

    fn rarity_step_down(r: ItemRarity) -> &'static [ItemRarity] {
        match r {
            ItemRarity::Mythic => &[
                ItemRarity::Mythic,
                ItemRarity::Legendary,
                ItemRarity::Epic,
                ItemRarity::Rare,
                ItemRarity::Uncommon,
                ItemRarity::Common,
            ],
            ItemRarity::Legendary => &[
                ItemRarity::Legendary,
                ItemRarity::Epic,
                ItemRarity::Rare,
                ItemRarity::Uncommon,
                ItemRarity::Common,
            ],
            ItemRarity::Epic => &[
                ItemRarity::Epic,
                ItemRarity::Rare,
                ItemRarity::Uncommon,
                ItemRarity::Common,
            ],
            ItemRarity::Rare => &[ItemRarity::Rare, ItemRarity::Uncommon, ItemRarity::Common],
            ItemRarity::Uncommon => &[ItemRarity::Uncommon, ItemRarity::Common],
            ItemRarity::Common => &[ItemRarity::Common],
        }
    }

    /// V6.0 Tier-Gated item picker: filters strictly by `req_level`, excludes craft-only Relics,
    /// and respects `advanced_class_req` for exclusive Legendary items.
    pub(crate) fn pick_item_id_for_rarity_filtered(
        &self,
        rarity: ItemRarity,
        prefer_class: Option<&str>,
        is_boss: bool,
    ) -> Option<String> {
        let mut rng = rand::thread_rng();
        let max_req = if self.active_dungeon.is_some()
            && matches!(rarity, ItemRarity::Legendary | ItemRarity::Mythic)
        {
            self.max_allowed_req_level(true).max(65)
        } else {
            self.max_allowed_req_level(is_boss)
        };
        let player_adv = self.player.advanced_class.as_deref();

        for &candidate_rarity in Self::rarity_step_down(rarity) {
            let eligible: Vec<&ItemDef> = self
                .catalog
                .items
                .iter()
                .filter(|i| {
                    i.rarity == candidate_rarity
                        && i.slot != EquipSlot::Relic
                        && i.req_level <= max_req
                        && (i.advanced_class_req.is_none()
                            || i.advanced_class_req.as_deref() == player_adv)
                })
                .collect();
            if eligible.is_empty() {
                continue;
            }
            if let Some(cls) = prefer_class {
                let cls_matching: Vec<&ItemDef> = eligible
                    .iter()
                    .copied()
                    .filter(|i| i.class_req.as_deref() == Some(cls) || i.class_req.is_none())
                    .collect();
                if !cls_matching.is_empty() {
                    return Some(cls_matching[rng.gen_range(0..cls_matching.len())].id.clone());
                }
            }
            return Some(eligible[rng.gen_range(0..eligible.len())].id.clone());
        }

        self.catalog
            .items
            .iter()
            .find(|i| i.slot != EquipSlot::Relic && i.req_level <= max_req)
            .or_else(|| self.catalog.items.first())
            .map(|i| i.id.clone())
    }

    pub(crate) fn pick_item_id_for_rarity_with_context(
        &self,
        rarity: ItemRarity,
        is_boss: bool,
    ) -> Option<String> {
        let mut rng = rand::thread_rng();
        let bias = self.catalog.balance.drop_gating.class_bias_chance;
        let prefer = if rng.gen::<f32>() < bias {
            Some(self.player.class_id.as_str())
        } else {
            None
        };
        self.pick_item_id_for_rarity_filtered(rarity, prefer, is_boss)
    }

    pub fn roll_shop_offers(&mut self) {
        let count = self.shop_slot_count();
        let mut offers = Vec::with_capacity(count);
        for _ in 0..count {
            let rarity = self.roll_shop_rarity();
            let Some(item_id) = self.pick_item_id_for_rarity_with_context(rarity, false) else {
                continue;
            };
            let item = self.create_inventory_item(&item_id);
            let price = self
                .items_map
                .get(&item_id)
                .map(|d| d.buy_value)
                .unwrap_or(50);
            let oid = format!("off_{}", self.next_offer_seq);
            self.next_offer_seq += 1;
            offers.push(ShopOffer {
                offer_id: oid,
                item,
                price,
                sold: false,
            });
        }
        self.shop_offers = offers;
        self.shop_refresh_remaining_ms = SHOP_REFRESH_INTERVAL_MS;
        self.bump_revision();
    }

    pub fn build_shop_state(&self) -> ShopState {
        ShopState {
            level: self.shop_level,
            max_level: MAX_SHOP_LEVEL,
            offers: self.shop_offers.clone(),
            refresh_remaining_ms: self.shop_refresh_remaining_ms,
            refresh_cost: self.shop_refresh_cost(),
            upgrade_cost: self.shop_upgrade_cost(),
            sell_bonus_pct: ((self.shop_level.saturating_sub(1)) as f32) * 5.0,
            potion_cost: self.shop_potion_cost(),
            small_potion_cost: self.shop_small_potion_cost(),
            large_potion_cost: self.shop_large_potion_cost(),
            buff_cost: self.shop_buff_cost(),
            luck_buff_cost: self.shop_luck_buff_cost(),
            mystery_box_cost: self.shop_mystery_box_cost(),
            dungeon_key_cost: self.dungeon_key_shop_cost(),
        }
    }


    /// V6.0 Class Lock: Players may choose & lock their starting Class once at Lv.1.
    /// After locking (or reaching Lv.2+), changing Class requires Rebirth (Trọng Sinh).
    pub fn select_class(&mut self, class_id: &str) -> Result<(), String> {
        if !self.classes_map.contains_key(class_id) {
            return Err("Hệ phái không tồn tại".to_string());
        }
        if self.player.class_locked || self.player.level > 1 || self.player.rebirth_count > 0 {
            return Err(
                "Hệ phái đã bị khóa cố định! Đạt cấp Trọng Sinh để đổi Hệ phái hoặc thăng Class Cao Cấp."
                    .to_string(),
            );
        }
        self.player.class_id = class_id.to_string();
        self.player.class_locked = true;
        self.skill_cooldowns.clear();
        self.skill_rotation_idx = 0;
        if class_id != "summoner" {
            self.summons.clear();
        }
        self.ensure_all_class_loadouts();
        let max_hp = self.derived_stats().max_hp;
        if self.player.respawn_remaining_ms == 0 {
            self.player.current_hp = self.player.current_hp.min(max_hp).max(1);
        }
        self.bump_revision();
        Ok(())
    }

    /// V6.0 Rebirth (Trọng Sinh): Unlocks at `Lv.50 + rebirth_count * 15`.
    /// Resets Level to 1 while keeping ALL gear, inventory, gold, Shop level, maps, shards & honor.
    /// Permanently grants +25% all base stats + 1 Breakthrough Point, increases max level cap,
    /// and allows switching Base Class OR ascending to one of 2 Advanced Classes!
    pub fn rebirth(
        &mut self,
        next_base_class: Option<String>,
        next_advanced_class: Option<String>,
    ) -> Result<String, String> {
        let req = self.rebirth_required_level();
        if self.player.level < req {
            return Err(format!(
                "Cần đạt Lv.{req} để Trọng Sinh (hiện tại Lv.{})!",
                self.player.level
            ));
        }

        let target_base = next_base_class.unwrap_or_else(|| self.player.class_id.clone());
        if !self.classes_map.contains_key(&target_base) {
            return Err("Hệ phái cơ bản không tồn tại!".to_string());
        }

        let validated_adv = if let Some(adv_id) = next_advanced_class.filter(|s| !s.is_empty()) {
            let Some(adv) = self.advanced_classes_map.get(&adv_id) else {
                return Err("Class Cao Cấp không tồn tại!".to_string());
            };
            if adv.base_class != target_base {
                return Err(format!(
                    "{} chỉ dành cho nhánh hệ phái {}!",
                    adv.name, adv.base_class
                ));
            }
            Some(adv_id)
        } else {
            None
        };

        self.player.rebirth_count = self.player.rebirth_count.saturating_add(1);
        self.player.breakthrough_points = self.player.breakthrough_points.saturating_add(1);
        self.player.level = 1;
        self.player.exp = 0;
        self.player.exp_to_next = self.exp_curve_for(1);
        self.player.class_id = target_base.clone();
        self.player.advanced_class = validated_adv.clone();
        self.player.class_locked = true;
        self.player.rage = 0.0;
        self.player.ultimate_cooldown_ms = 0;
        self.player.respawn_remaining_ms = 0;
        self.skill_cooldowns.clear();
        self.skill_rotation_idx = 0;
        if target_base != "summoner" {
            self.summons.clear();
        }

        self.ensure_all_class_loadouts();

        // If ascending to an Advanced Class, auto-slot its exclusive active/ultimate skills so the player sees them immediately!
        if let Some(ref adv_id) = validated_adv {
            let adv_skills: Vec<SkillDef> = self
                .catalog
                .skills
                .iter()
                .filter(|s| s.advanced_class_req.as_deref() == Some(adv_id.as_str()))
                .cloned()
                .collect();
            if let Some(loadout) = self.player.class_loadouts.get_mut(&target_base) {
                for sk in adv_skills {
                    if sk.is_ultimate {
                        loadout.ultimate_skill = sk.id;
                    } else if !loadout.active_skills.contains(&sk.id) {
                        if loadout.active_skills.len() < 4 {
                            loadout.active_skills.push(sk.id);
                        } else if let Some(last) = loadout.active_skills.last_mut() {
                            *last = sk.id;
                        }
                    }
                }
            }
        }

        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = max_hp;

        let title = if let Some(ref adv_id) = validated_adv {
            self.advanced_classes_map
                .get(adv_id)
                .map(|a| a.name.clone())
                .unwrap_or_else(|| adv_id.clone())
        } else {
            self.classes_map
                .get(&target_base)
                .map(|c| c.name.clone())
                .unwrap_or(target_base)
        };
        let msg = format!(
            "✨ TRỌNG SINH LẦN {}! Chuyển chức: {} (+25% Toàn chỉ số)",
            self.player.rebirth_count, title
        );
        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: msg.clone(),
            color: "#f472b6".to_string(),
        });
        self.bump_revision();
        Ok(msg)
    }

    /// V6.0 Relic & PvP Sigil Forge: Crafts a 7th-slot Relic using Relic Shards + PvP Honor + Gold.
    pub fn craft_relic(&mut self, item_id: &str) -> Result<String, String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let Some(def) = self.items_map.get(item_id).cloned() else {
            return Err("Công thức Cổ Vật không tồn tại!".to_string());
        };
        if def.slot != EquipSlot::Relic {
            return Err("Vật phẩm này không phải Cổ Vật chế tạo!".to_string());
        }
        if self.player.relic_shards < def.craft_shards {
            return Err(format!(
                "Cần {} Mảnh Cổ Vật (hiện có {}) — Farm Hầm Ngục Tier IV–V!",
                def.craft_shards, self.player.relic_shards
            ));
        }
        if self.player.pvp_honor < def.craft_honor {
            return Err(format!(
                "Cần {} Điểm Vinh Quang PvP (hiện có {}) — Tham gia đấu PvP LAN!",
                def.craft_honor, self.player.pvp_honor
            ));
        }
        if self.player.gold < def.craft_gold {
            return Err(format!(
                "Cần {} Vàng để chế tạo {}",
                def.craft_gold, def.name
            ));
        }

        self.player.relic_shards -= def.craft_shards;
        self.player.pvp_honor -= def.craft_honor;
        self.player.gold -= def.craft_gold;
        let crafted = self.create_inventory_item(item_id);
        self.player.inventory.push(crafted);
        let msg = format!("🔱 CHẾ TẠO THÀNH CÔNG: {}!", def.name);
        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: msg.clone(),
            color: "#fbbf24".to_string(),
        });
        self.bump_revision();
        Ok(msg)
    }

    pub fn set_skill_loadout(
        &mut self,
        class_id: &str,
        active_skills: Vec<String>,
        ultimate_skill: String,
    ) -> Result<(), String> {
        if !self.classes_map.contains_key(class_id) {
            return Err("Hệ phái không tồn tại".to_string());
        }
        if active_skills.is_empty() || active_skills.len() > 4 {
            return Err("Cần chọn từ 1 đến 4 chiêu thường".to_string());
        }
        let player_adv = self.player.advanced_class.as_deref();
        let mut seen = HashSet::new();
        for sid in &active_skills {
            if !seen.insert(sid) {
                return Err("Không được lắp trùng kỹ năng".to_string());
            }
            let Some(def) = self.skills_map.get(sid) else {
                return Err(format!("Kỹ năng không tồn tại: {sid}"));
            };
            if def.class_id != class_id || def.is_ultimate {
                return Err("Chiêu thường không thuộc hệ phái đang chọn".to_string());
            }
            if let Some(ref req_adv) = def.advanced_class_req {
                if player_adv != Some(req_adv.as_str()) {
                    return Err("Kỹ năng này yêu cầu thăng Class Cao Cấp tương ứng!".to_string());
                }
            }
        }
        let Some(ult_def) = self.skills_map.get(&ultimate_skill) else {
            return Err("Chiêu cuối không tồn tại".to_string());
        };
        if ult_def.class_id != class_id || !ult_def.is_ultimate {
            return Err("Chiêu cuối không hợp lệ cho hệ phái này".to_string());
        }
        if let Some(ref req_adv) = ult_def.advanced_class_req {
            if player_adv != Some(req_adv.as_str()) {
                return Err("Chiêu cuối này yêu cầu thăng Class Cao Cấp tương ứng!".to_string());
            }
        }

        self.player.class_loadouts.insert(
            class_id.to_string(),
            SkillLoadout {
                active_skills,
                ultimate_skill,
            },
        );
        self.skill_rotation_idx = 0;
        self.bump_revision();
        Ok(())
    }

    pub fn cast_ultimate(&mut self) -> Result<(), String> {
        if self.player.respawn_remaining_ms > 0 {
            return Err("Nhân vật đang chờ hồi sinh".to_string());
        }
        if self.player.ultimate_cooldown_ms > 0 {
            let secs = self.player.ultimate_cooldown_ms.div_ceil(1000);
            return Err(format!("Chiêu cuối đang hồi ({secs}s)"));
        }
        if self.player.rage < 100.0 {
            return Err("Thanh Nộ chưa đầy 100%".to_string());
        }
        let loadout = self.active_loadout();
        let ult_id = loadout.ultimate_skill;
        self.player.ultimate_cooldown_ms = ULTIMATE_HARD_COOLDOWN_MS;
        self.execute_skill(&ult_id, None, true);
        // Always consume full Rage after resolving the Ultimate so kills caused by the Ultimate
        // itself do not immediately self-refund Rage (e.g. +4.0 kill rage per normal monster).
        self.player.rage = 0.0;
        Ok(())
    }

    pub fn set_environment_settings(&mut self, visible: bool, opacity: f32, brightness: f32) {
        self.environment.visible = visible;
        self.environment.opacity = opacity.clamp(0.0, 1.0);
        self.environment.brightness = brightness.clamp(0.50, 1.50);
        self.bump_revision();
    }

    pub fn set_vfx_settings(
        &mut self,
        fullscreen_enabled: bool,
        vfx_opacity: f32,
        focus_mode: bool,
        show_wings_aura: Option<bool>,
        boss_key_hotkey: Option<String>,
    ) {
        self.vfx_settings.fullscreen_enabled = fullscreen_enabled;
        self.vfx_settings.vfx_opacity = vfx_opacity.clamp(0.10, 0.80);
        self.vfx_settings.focus_mode = focus_mode;
        if let Some(wings) = show_wings_aura {
            self.vfx_settings.show_wings_aura = wings;
        }
        if let Some(hk) = boss_key_hotkey {
            let trimmed = hk.trim();
            if !trimmed.is_empty() {
                self.vfx_settings.boss_key_hotkey = trimmed.to_string();
            }
        }
        self.bump_revision();
    }

    pub fn toggle_environment(&mut self) -> bool {
        self.environment.visible = !self.environment.visible;
        self.bump_revision();
        self.environment.visible
    }

    pub fn equip_item(&mut self, instance_id: &str) -> Result<(), String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm trong túi đồ".to_string());
        };

        let item_id = self.player.inventory[idx].item_id.clone();
        let Some(def) = self.items_map.get(&item_id).cloned() else {
            return Err("Dữ liệu vật phẩm không hợp lệ".to_string());
        };

        // V6.0: Reborn characters keep effective progression level so high-tier gear remains equippable
        let eff_level = self.effective_progression_level();
        if eff_level < def.req_level {
            return Err(format!(
                "Yêu cầu cấp {} để mặc {} (hiện tại Lv.{})",
                def.req_level, def.name, self.player.level
            ));
        }

        // Enforce Advanced Class exclusive gear requirement
        if let Some(ref adv_req) = def.advanced_class_req {
            if self.player.advanced_class.as_deref() != Some(adv_req.as_str()) {
                let adv_name = self
                    .advanced_classes_map
                    .get(adv_req)
                    .map(|a| a.name.clone())
                    .unwrap_or_else(|| adv_req.clone());
                return Err(format!(
                    "{} chỉ dành riêng cho Class Cao Cấp: {}!",
                    def.name, adv_name
                ));
            }
        }

        let inv_item = self.player.inventory.remove(idx);
        let previous = self.player.equipment.get_mut(def.slot).replace(inv_item);
        if let Some(prev_item) = previous {
            self.player.inventory.push(prev_item);
        }

        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = self.player.current_hp.min(max_hp);
        self.bump_revision();
        Ok(())
    }

    pub fn unequip_slot(&mut self, slot: EquipSlot) -> Result<(), String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let taken = self.player.equipment.get_mut(slot).take();
        if let Some(item) = taken {
            self.player.inventory.push(item);
            let max_hp = self.derived_stats().max_hp;
            self.player.current_hp = self.player.current_hp.min(max_hp);
            self.bump_revision();
            Ok(())
        } else {
            Err("Ô trang bị đang trống".to_string())
        }
    }

    pub fn enhance_item(&mut self, instance_id: &str) -> Result<(u8, bool), String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        let Some(cost) = self.enhance_cost(&self.player.inventory[idx]) else {
            return Err(format!(
                "Trang bị đã đạt cường hóa tối đa (+{})",
                self.catalog.balance.enhance.max_level
            ));
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để cường hóa", cost - self.player.gold));
        }
        let next_lv = self.player.inventory[idx].enhance_level + 1;
        let pity = self.player.inventory[idx].enhance_pity;
        let rate = self.enhance_success_rate_for(next_lv, pity);
        self.player.gold -= cost;
        self.record_bounty_progress(BountyKind::EnhanceGear, 1);

        let success = rate >= 0.999 || rand::thread_rng().gen::<f32>() < rate;
        if success {
            self.player.inventory[idx].enhance_level = next_lv;
            self.player.inventory[idx].enhance_pity = 0;
        } else {
            self.player.inventory[idx].enhance_pity = pity.saturating_add(1);
        }
        let lv_now = self.player.inventory[idx].enhance_level;
        self.bump_revision();
        Ok((lv_now, success))
    }

    pub fn enhance_equipped(&mut self, slot: EquipSlot) -> Result<(u8, bool), String> {
        let Some(item_clone) = self.player.equipment.get(slot).clone() else {
            return Err("Ô trang bị đang trống".to_string());
        };
        let Some(cost) = self.enhance_cost(&item_clone) else {
            return Err(format!(
                "Trang bị đã đạt cường hóa tối đa (+{})",
                self.catalog.balance.enhance.max_level
            ));
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để cường hóa", cost - self.player.gold));
        }
        let next_lv = item_clone.enhance_level + 1;
        let pity = item_clone.enhance_pity;
        let rate = self.enhance_success_rate_for(next_lv, pity);
        self.player.gold -= cost;
        self.record_bounty_progress(BountyKind::EnhanceGear, 1);

        let success = rate >= 0.999 || rand::thread_rng().gen::<f32>() < rate;
        if let Some(eq) = self.player.equipment.get_mut(slot) {
            if success {
                eq.enhance_level = next_lv;
                eq.enhance_pity = 0;
            } else {
                eq.enhance_pity = pity.saturating_add(1);
            }
            let lv_now = eq.enhance_level;
            self.bump_revision();
            return Ok((lv_now, success));
        }
        Err("Không thể cường hóa".to_string())
    }

    pub fn reforge_item(&mut self, instance_id: &str) -> Result<(), String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        let Some(cost) = self.reforge_cost(&self.player.inventory[idx]) else {
            return Err("Chỉ có thể Tẩy dòng trang bị bậc Xanh dương (Rare) trở lên".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để Tẩy dòng", cost - self.player.gold));
        }
        let item_id = self.player.inventory[idx].item_id.clone();
        let (rarity, is_weapon, wtype) = self
            .items_map
            .get(&item_id)
            .map(|d| (d.rarity, d.slot == EquipSlot::Weapon, d.weapon_type))
            .ok_or_else(|| "Dữ liệu vật phẩm không hợp lệ".to_string())?;
        self.player.gold -= cost;
        self.player.inventory[idx].affixes = Self::roll_affixes(rarity);
        if is_weapon {
            self.player.inventory[idx].weapon_passive = Some(Self::roll_weapon_passive(wtype));
        }
        self.bump_revision();
        Ok(())
    }

    pub fn reforge_equipped(&mut self, slot: EquipSlot) -> Result<(), String> {
        let Some(item_clone) = self.player.equipment.get(slot).clone() else {
            return Err("Ô trang bị đang trống".to_string());
        };
        let Some(cost) = self.reforge_cost(&item_clone) else {
            return Err("Chỉ có thể Tẩy dòng trang bị bậc Xanh dương (Rare) trở lên".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để Tẩy dòng", cost - self.player.gold));
        }
        let (rarity, is_weapon, wtype) = self
            .items_map
            .get(&item_clone.item_id)
            .map(|d| (d.rarity, d.slot == EquipSlot::Weapon, d.weapon_type))
            .ok_or_else(|| "Dữ liệu vật phẩm không hợp lệ".to_string())?;
        self.player.gold -= cost;
        if let Some(eq) = self.player.equipment.get_mut(slot) {
            eq.affixes = Self::roll_affixes(rarity);
            if is_weapon {
                eq.weapon_passive = Some(Self::roll_weapon_passive(wtype));
            }
            self.bump_revision();
            return Ok(());
        }
        Err("Không thể tẩy dòng".to_string())
    }

    pub fn skill_upgrade_gold_cost(&self, current_level: u8) -> u64 {
        let cfg = &self.catalog.balance.upgrades;
        let lv = current_level.max(1) as f64;
        (cfg.skill_base_gold * cfg.skill_gold_growth.powf(lv - 1.0)).round() as u64
    }

    pub fn upgrade_skill(&mut self, skill_id: &str, use_gold: bool) -> Result<u8, String> {
        if !self.skills_map.contains_key(skill_id) {
            return Err("Kỹ năng không tồn tại".to_string());
        }
        let max_lv = self.catalog.balance.upgrades.max_skill_level;
        let cur_lv = self
            .player
            .skill_levels
            .get(skill_id)
            .copied()
            .unwrap_or(1)
            .clamp(1, max_lv);
        if cur_lv >= max_lv {
            return Err(format!("Kỹ năng đã đạt cấp tối đa (Lv.{max_lv})"));
        }

        if use_gold {
            let cost = self.skill_upgrade_gold_cost(cur_lv);
            if self.player.gold < cost {
                return Err(format!("Cần {} Vàng để nâng cấp kỹ năng", cost));
            }
            self.player.gold -= cost;
        } else {
            if self.player.skill_points == 0 {
                return Err("Không đủ Điểm Kỹ Năng (SP)! Hãy lên cấp hoặc dùng Vàng.".to_string());
            }
            self.player.skill_points -= 1;
        }

        let next_lv = cur_lv + 1;
        self.player.skill_levels.insert(skill_id.to_string(), next_lv);
        self.bump_revision();
        Ok(next_lv)
    }

    pub fn talent_upgrade_gold_cost(&self, current_rank: u8) -> u64 {
        let cfg = &self.catalog.balance.upgrades;
        (cfg.talent_base_gold * cfg.talent_gold_growth.powi(current_rank as i32)).round() as u64
    }

    pub fn upgrade_talent(&mut self, branch: TalentBranch, use_gold: bool) -> Result<u8, String> {
        let cur = match branch {
            TalentBranch::Might => self.player.talents.might,
            TalentBranch::Vitality => self.player.talents.vitality,
            TalentBranch::Fortune => self.player.talents.fortune,
            TalentBranch::Agility => self.player.talents.agility,
        };
        let max_rank = self.catalog.balance.upgrades.max_talent_level;
        if cur >= max_rank {
            return Err(format!("Thiên phú đã đạt tối đa ({max_rank}/{max_rank})"));
        }

        if use_gold {
            let cost = self.talent_upgrade_gold_cost(cur);
            if self.player.gold < cost {
                return Err(format!("Cần {} Vàng để nâng Thiên phú", cost));
            }
            self.player.gold -= cost;
        } else {
            if self.player.skill_points == 0 {
                return Err("Không đủ Điểm Kỹ Năng (SP)!".to_string());
            }
            self.player.skill_points -= 1;
        }

        let next = cur + 1;
        match branch {
            TalentBranch::Might => self.player.talents.might = next,
            TalentBranch::Vitality => self.player.talents.vitality = next,
            TalentBranch::Fortune => self.player.talents.fortune = next,
            TalentBranch::Agility => self.player.talents.agility = next,
        }
        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = self.player.current_hp.min(max_hp);
        self.bump_revision();
        Ok(next)
    }

    pub fn toggle_lock_item(&mut self, instance_id: &str) -> Result<bool, String> {
        let Some(item) = self
            .player
            .inventory
            .iter_mut()
            .find(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        item.locked = !item.locked;
        let locked = item.locked;
        self.bump_revision();
        Ok(locked)
    }

    pub fn sell_item(&mut self, instance_id: &str) -> Result<u64, String> {
        let Some(idx) = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
        else {
            return Err("Không tìm thấy vật phẩm".to_string());
        };
        if self.player.inventory[idx].locked {
            return Err("Vật phẩm đang khóa! Hãy mở khóa trước khi bán.".to_string());
        }
        let item = self.player.inventory.remove(idx);
        let value = self.item_sell_price(&item);
        self.player.gold += value;
        self.bump_revision();
        Ok(value)
    }

    pub fn sell_by_rarity(&mut self, rarity: ItemRarity) -> (usize, u64) {
        let mut count = 0usize;
        let mut gained = 0u64;
        let mut remaining = Vec::with_capacity(self.player.inventory.len());

        let old_inv = std::mem::take(&mut self.player.inventory);
        for item in old_inv {
            let item_rarity = self
                .items_map
                .get(&item.item_id)
                .map(|d| d.rarity)
                .unwrap_or(ItemRarity::Common);
            if !item.locked && item_rarity == rarity {
                gained += self.item_sell_price(&item);
                count += 1;
            } else {
                remaining.push(item);
            }
        }
        self.player.inventory = remaining;
        self.player.gold += gained;
        if count > 0 {
            self.bump_revision();
        }
        (count, gained)
    }

    pub fn sell_selected_items(&mut self, instance_ids: &[String]) -> (usize, u64) {
        let id_set: HashSet<&str> = instance_ids.iter().map(|s| s.as_str()).collect();
        let mut count = 0usize;
        let mut gained = 0u64;
        let mut remaining = Vec::with_capacity(self.player.inventory.len());

        let old_inv = std::mem::take(&mut self.player.inventory);
        for item in old_inv {
            if !item.locked && id_set.contains(item.instance_id.as_str()) {
                gained += self.item_sell_price(&item);
                count += 1;
            } else {
                remaining.push(item);
            }
        }
        self.player.inventory = remaining;
        self.player.gold += gained;
        if count > 0 {
            self.bump_revision();
        }
        (count, gained)
    }

    pub fn expand_inventory(&mut self) -> Result<usize, String> {
        let Some(cost) = self.inventory_expand_cost() else {
            return Err("Kho đã đạt sức chứa tối đa (100 ô)".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mở rộng kho", cost));
        }
        self.player.gold -= cost;
        self.player.inventory_capacity =
            (self.player.inventory_capacity + INV_EXPAND_STEP).min(MAX_INV_CAPACITY);
        self.bump_revision();
        Ok(self.player.inventory_capacity)
    }

    pub fn buy_shop_offer(&mut self, offer_id: &str) -> Result<(), String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let Some(idx) = self.shop_offers.iter().position(|o| o.offer_id == offer_id) else {
            return Err("Món hàng không tồn tại".to_string());
        };
        if self.shop_offers[idx].sold {
            return Err("Món hàng đã được mua".to_string());
        }
        let price = self.shop_offers[idx].price;
        if self.player.gold < price {
            return Err(format!("Thiếu {} Vàng", price - self.player.gold));
        }
        self.player.gold -= price;
        self.shop_offers[idx].sold = true;
        let bought = self.shop_offers[idx].item.clone();
        self.player.inventory.push(bought);
        self.bump_revision();
        Ok(())
    }

    pub fn refresh_shop(&mut self) -> Result<(), String> {
        let cost = self.shop_refresh_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để làm mới Cửa Hàng", cost));
        }
        self.player.gold -= cost;
        self.roll_shop_offers();
        Ok(())
    }

    pub fn upgrade_shop(&mut self) -> Result<u32, String> {
        let Some(cost) = self.shop_upgrade_cost() else {
            return Err("Cửa Hàng đã đạt cấp tối đa (Lv.10)".to_string());
        };
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để nâng cấp Cửa Hàng", cost));
        }
        self.player.gold -= cost;
        self.shop_level += 1;
        self.roll_shop_offers();
        Ok(self.shop_level)
    }

    pub fn buy_small_potion(&mut self) -> Result<u32, String> {
        let cost = self.shop_small_potion_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Bình Máu Nhỏ", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.small_potions =
            self.player.consumables.small_potions.saturating_add(1);
        self.bump_revision();
        Ok(self.player.consumables.small_potions)
    }

    pub fn buy_large_potion(&mut self) -> Result<u32, String> {
        let cost = self.shop_large_potion_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Bình Máu Lớn", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.large_potions =
            self.player.consumables.large_potions.saturating_add(1);
        self.bump_revision();
        Ok(self.player.consumables.large_potions)
    }

    pub fn buy_potion(&mut self) -> Result<(), String> {
        self.buy_small_potion()?;
        Ok(())
    }

    pub fn buy_buff(&mut self) -> Result<(), String> {
        let cost = self.shop_buff_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Thuốc Cuồng Lực", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.atk_buff_remaining_ms = ELIXIR_DURATION_MS; // 5 minutes (+25% ATK)
        self.player.buff_remaining_ms = ELIXIR_DURATION_MS;
        self.bump_revision();
        Ok(())
    }

    pub fn buy_luck_buff(&mut self) -> Result<(), String> {
        let cost = self.shop_luck_buff_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mua Thuốc May Mắn", cost));
        }
        self.player.gold -= cost;
        self.player.consumables.luck_buff_remaining_ms = ELIXIR_DURATION_MS; // 5 minutes (+30% MF)
        self.bump_revision();
        Ok(())
    }

    pub fn buy_mystery_box(&mut self, class_focused: bool) -> Result<String, String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy mở rộng kho hoặc bán bớt đồ.".to_string());
        }
        let cost = self.shop_mystery_box_cost();
        if self.player.gold < cost {
            return Err(format!("Cần {} Vàng để mở Rương Bí Ẩn", cost));
        }
        self.player.gold -= cost;
        self.grant_mystery_box_item(class_focused)
    }

    pub(crate) fn grant_mystery_box_item(&mut self, class_focused: bool) -> Result<String, String> {
        // V6.0: Mystery Box is strictly capped at Epic — Legendary & Mythic are Dungeon-exclusive!
        let lv = (self.shop_level.saturating_sub(1)) as f32;
        let w_epi = (11.0 + lv * 3.6).min(42.0);
        let w_rar = (38.0 + lv * 2.2).min(55.0);
        let w_unc = (100.0 - w_epi - w_rar).max(12.0);
        let total = w_epi + w_rar + w_unc;
        let mut roll = rand::thread_rng().gen_range(0.0..total);
        let rarity = if roll < w_epi {
            ItemRarity::Epic
        } else {
            roll -= w_epi;
            if roll < w_rar {
                ItemRarity::Rare
            } else {
                ItemRarity::Uncommon
            }
        };

        let prefer = if class_focused {
            Some(self.player.class_id.as_str())
        } else {
            None
        };
        let item_id = self
            .pick_item_id_for_rarity_filtered(rarity, prefer, false)
            .ok_or_else(|| "Không tìm thấy trang bị phù hợp".to_string())?;
        let item_name = self
            .items_map
            .get(&item_id)
            .map(|d| d.name.clone())
            .unwrap_or_else(|| item_id.clone());
        let rolled = self.create_inventory_item(&item_id);
        let mut label = item_name.clone();
        self.add_item_or_salvage(rolled, &mut label);
        self.bump_revision();
        Ok(label)
    }

    // ========================================================================
    // Bounty Board (Always maintains 3 active random bounties)
    // ========================================================================

    pub fn ensure_bounties(&mut self) {
        let before = self.player.bounties.len();
        self.player.bounties.retain(|b| !b.claimed);
        while self.player.bounties.len() < 3 {
            let b = self.generate_random_bounty();
            self.player.bounties.push(b);
        }
        if self.player.bounties.len() != before {
            self.bump_revision();
        }
    }

    fn generate_random_bounty(&mut self) -> BountyQuest {
        let mut rng = rand::thread_rng();
        let existing_kinds: HashSet<u8> = self
            .player
            .bounties
            .iter()
            .map(|b| match b.kind {
                BountyKind::KillMonsters => 0,
                BountyKind::KillElites => 1,
                BountyKind::KillBoss => 2,
                BountyKind::EnhanceGear => 3,
                BountyKind::DealCrits => 4,
            })
            .collect();

        let candidates = [
            (0u8, BountyKind::KillMonsters),
            (1u8, BountyKind::KillElites),
            (2u8, BountyKind::KillBoss),
            (3u8, BountyKind::EnhanceGear),
            (4u8, BountyKind::DealCrits),
        ];
        let available: Vec<BountyKind> = candidates
            .iter()
            .filter(|(code, _)| !existing_kinds.contains(code))
            .map(|(_, k)| *k)
            .collect();
        let kind = if available.is_empty() {
            BountyKind::KillMonsters
        } else {
            available[rng.gen_range(0..available.len())]
        };

        let lv = self.player.level.max(1) as u64;
        let seq = self.next_bounty_seq;
        self.next_bounty_seq += 1;

        match kind {
            BountyKind::KillMonsters => {
                let gold = 140 + lv * 35;
                BountyQuest {
                    id: format!("bty_{seq}"),
                    kind,
                    title: "Hạ gục 25 quái vật".to_string(),
                    progress: 0,
                    target: 25,
                    reward_kind: BountyRewardKind::Gold,
                    reward_amount: gold,
                    reward_label: format!("+{gold} Vàng"),
                    claimed: false,
                }
            }
            BountyKind::KillElites => BountyQuest {
                id: format!("bty_{seq}"),
                kind,
                title: "Hạ 3 Quái Tinh Anh".to_string(),
                progress: 0,
                target: 3,
                reward_kind: BountyRewardKind::Potions,
                reward_amount: 3,
                reward_label: "+3 Bình Máu Lớn".to_string(),
                claimed: false,
            },
            BountyKind::KillBoss => BountyQuest {
                id: format!("bty_{seq}"),
                kind,
                title: "Đánh bại 1 Boss Thế Giới".to_string(),
                progress: 0,
                target: 1,
                reward_kind: BountyRewardKind::MysteryBox,
                reward_amount: 1,
                reward_label: "1 Rương Bí Ẩn (Theo Class)".to_string(),
                claimed: false,
            },
            BountyKind::EnhanceGear => {
                let gold = 180 + lv * 40;
                BountyQuest {
                    id: format!("bty_{seq}"),
                    kind,
                    title: "Cường hóa trang bị 2 lần".to_string(),
                    progress: 0,
                    target: 2,
                    reward_kind: BountyRewardKind::Gold,
                    reward_amount: gold,
                    reward_label: format!("+{gold} Vàng"),
                    claimed: false,
                }
            }
            BountyKind::DealCrits => BountyQuest {
                id: format!("bty_{seq}"),
                kind,
                title: "Gây 30 đòn Chí mạng".to_string(),
                progress: 0,
                target: 30,
                reward_kind: BountyRewardKind::Potions,
                reward_amount: 4,
                reward_label: "+4 Bình Máu Nhỏ".to_string(),
                claimed: false,
            },
        }
    }

    pub(crate) fn record_bounty_progress(&mut self, kind: BountyKind, delta: u32) {
        let mut changed = false;
        for b in &mut self.player.bounties {
            if !b.claimed && b.kind == kind && b.progress < b.target {
                b.progress = (b.progress + delta).min(b.target);
                changed = true;
            }
        }
        if changed {
            self.bump_revision();
        }
    }

    pub fn claim_bounty(&mut self, bounty_id: &str) -> Result<String, String> {
        let Some(idx) = self.player.bounties.iter().position(|b| b.id == bounty_id) else {
            return Err("Nhiệm vụ không tồn tại".to_string());
        };
        if self.player.bounties[idx].progress < self.player.bounties[idx].target {
            return Err("Nhiệm vụ chưa hoàn thành!".to_string());
        }
        let b = self.player.bounties.remove(idx);
        let msg = match b.reward_kind {
            BountyRewardKind::Gold => {
                self.player.gold += b.reward_amount;
                format!("Nhận thưởng +{} Vàng!", b.reward_amount)
            }
            BountyRewardKind::Potions => {
                if b.kind == BountyKind::KillElites {
                    self.player.consumables.large_potions += b.reward_amount as u32;
                    format!("Nhận +{} Bình Máu Lớn!", b.reward_amount)
                } else {
                    self.player.consumables.small_potions += b.reward_amount as u32;
                    format!("Nhận +{} Bình Máu Nhỏ!", b.reward_amount)
                }
            }
            BountyRewardKind::MysteryBox => {
                let item_label = self.grant_mystery_box_item(true)?;
                format!("Mở Rương Truy Nã: {item_label}!")
            }
        };
        self.ensure_bounties();
        self.bump_revision();
        Ok(msg)
    }

    pub fn select_zone(&mut self, zone_id: &str) -> Result<(), String> {
        let Some(zone) = self.zones_map.get(zone_id).cloned() else {
            return Err("Bản đồ không tồn tại".to_string());
        };
        self.ensure_campaign_initialized();
        if !self.is_zone_unlocked(&zone.id) {
            return Err(format!(
                "Chưa mở khóa {}! Hoàn thành chuỗi nhiệm vụ chính tuyến bản đồ trước để mở Cổng Dịch Chuyển.",
                zone.name
            ));
        }
        if self.effective_progression_level() < zone.min_level {
            return Err(format!(
                "Cần cấp {} để vào {}",
                zone.min_level, zone.name
            ));
        }
        let leaving_dungeon = self.active_dungeon.is_some();
        if leaving_dungeon {
            self.active_dungeon = None;
        }
        if self.active_zone_id != zone.id || leaving_dungeon {
            self.active_zone_id = zone.id;
            self.monsters.clear();
            self.ground_traps.clear();
            self.loots.clear();
            self.spawn_timer_ms = 500;
            self.sync_active_story_quest();
            self.spawn_monster();
            self.spawn_monster();
            self.bump_revision();
        }
        Ok(())
    }

}
