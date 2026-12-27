use super::*;

pub const OFFLINE_MIN_MS: u64 = 10 * 60 * 1000; // 10 minutes
pub const OFFLINE_MAX_MS: u64 = 12 * 60 * 60 * 1000; // 12 hours
pub const PET_SKILL_COOLDOWN_MS: u32 = 8_000; // 8 seconds
pub const PET_MAGNET_INTERVAL_MS: u32 = 1_200; // 1.2 seconds

impl GameEngine {
    // ========================================================================
    // 1. Salvage & Target Weapon Crafting
    // ========================================================================

    pub fn roll_sockets_for_item(tier: u8, rarity: ItemRarity) -> u8 {
        if tier < 3 && !matches!(rarity, ItemRarity::Legendary | ItemRarity::Mythic) {
            return 0;
        }
        let mut rng = rand::thread_rng();
        match (tier, rarity) {
            (_, ItemRarity::Mythic) => 3,
            (_, ItemRarity::Legendary) => rng.gen_range(2..=3),
            (5, _) => rng.gen_range(2..=3),
            (4, _) => rng.gen_range(2..=3),
            _ => rng.gen_range(1..=2),
        }
    }

    pub fn salvage_value(&self, item: &InventoryItem) -> u64 {
        let (rarity, tier) = self
            .items_map
            .get(&item.item_id)
            .map(|d| (d.rarity, d.tier.max(1)))
            .unwrap_or((ItemRarity::Common, 1));
        let base: u64 = match rarity {
            ItemRarity::Common => 3,
            ItemRarity::Uncommon => 8,
            ItemRarity::Rare => 22,
            ItemRarity::Epic => 58,
            ItemRarity::Legendary => 160,
            ItemRarity::Mythic => 380,
        };
        let tier_mult = 1.0 + 0.25 * ((tier.saturating_sub(1)) as f64);
        let enh_bonus = (item.enhance_level as u64) * 4;
        ((base as f64) * tier_mult).round() as u64 + enh_bonus
    }

    pub fn salvage_item(&mut self, instance_id: &str) -> Result<String, String> {
        let idx = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
            .ok_or_else(|| "Không tìm thấy vật phẩm trong kho".to_string())?;
        if self.player.inventory[idx].locked {
            return Err("Vật phẩm đang bị khóa! Mở khóa trước khi phân giải.".to_string());
        }
        let item = self.player.inventory.remove(idx);
        // Safely recover any socketed gems back to gem bag
        for g in &item.socketed_gems {
            self.add_gem(g.kind, g.grade, 1);
        }
        let essence = self.salvage_value(&item);
        let name = self
            .items_map
            .get(&item.item_id)
            .map(|d| d.name.clone())
            .unwrap_or_else(|| item.item_id.clone());
        self.player.forge_essence = self.player.forge_essence.saturating_add(essence);
        self.bump_revision();
        Ok(format!("🔨 Phân giải {name} nhận +{essence} Tinh Chất Rèn!"))
    }

    pub fn salvage_by_rarity(&mut self, rarity: ItemRarity) -> String {
        let mut salvaged = 0u32;
        let mut total_essence = 0u64;
        let mut recovered_gems: Vec<SocketedGem> = Vec::new();
        let old_inv = std::mem::take(&mut self.player.inventory);
        let mut kept = Vec::with_capacity(old_inv.len());

        for item in old_inv {
            let item_rarity = self
                .items_map
                .get(&item.item_id)
                .map(|d| d.rarity)
                .unwrap_or(ItemRarity::Common);
            if !item.locked && item_rarity == rarity {
                salvaged += 1;
                total_essence = total_essence.saturating_add(self.salvage_value(&item));
                recovered_gems.extend(item.socketed_gems);
            } else {
                kept.push(item);
            }
        }
        self.player.inventory = kept;
        for g in recovered_gems {
            self.add_gem(g.kind, g.grade, 1);
        }
        if salvaged > 0 {
            self.player.forge_essence = self.player.forge_essence.saturating_add(total_essence);
            self.bump_revision();
            format!("🔨 Phân giải {salvaged} món nhận +{total_essence} Tinh Chất Rèn!")
        } else {
            "Không có trang bị mở khóa nào thuộc bậc này để phân giải.".to_string()
        }
    }

    pub fn target_craft_costs(&self) -> (u64, u64) {
        let eff_lv = self.player.level + self.player.rebirth_count * 50;
        let tier = if eff_lv >= 50 {
            5u64
        } else if eff_lv >= 35 {
            4
        } else if eff_lv >= 20 {
            3
        } else if eff_lv >= 10 {
            2
        } else {
            1
        };
        let essence_cost = 45 + tier * 25;
        let gold_cost = 250 + tier * 280;
        (essence_cost, gold_cost)
    }

    /// Target Craft: Forges an exact `WeaponType` with high Epic/Legendary odds (never Mythic).
    pub fn craft_target_weapon(&mut self, weapon_type: WeaponType) -> Result<String, String> {
        if self.player.inventory.len() >= self.player.inventory_capacity {
            return Err("Kho đồ đã đầy! Hãy bán hoặc phân giải bớt trước khi đúc.".to_string());
        }
        let (essence_cost, gold_cost) = self.target_craft_costs();
        if self.player.forge_essence < essence_cost {
            return Err(format!(
                "Cần {essence_cost} Tinh Chất Rèn (hiện có {}).",
                self.player.forge_essence
            ));
        }
        if self.player.gold < gold_cost {
            return Err(format!(
                "Cần {gold_cost} Vàng để đúc vũ khí (hiện có {}).",
                self.player.gold
            ));
        }

        let max_req = (self.player.level + self.player.rebirth_count * 50 + 10).max(15);
        // Roll rarity: Rare / Epic / Legendary (Shop Lv boosts Legendary odds up to 24%)
        let leg_chance = (0.10 + (self.shop_level.saturating_sub(1) as f32) * 0.015).min(0.24);
        let epic_chance = 0.62;
        let roll: f32 = rand::thread_rng().gen();
        let desired_rarity = if roll < leg_chance {
            ItemRarity::Legendary
        } else if roll < leg_chance + epic_chance {
            ItemRarity::Epic
        } else {
            ItemRarity::Rare
        };

        let matching: Vec<&ItemDef> = self
            .catalog
            .items
            .iter()
            .filter(|d| {
                d.slot == EquipSlot::Weapon
                    && d.weapon_type == Some(weapon_type)
                    && d.rarity != ItemRarity::Mythic
                    && d.advanced_class_req.is_none()
                    && d.req_level <= max_req
            })
            .collect();

        let fallback_all: Vec<&ItemDef> = if matching.is_empty() {
            self.catalog
                .items
                .iter()
                .filter(|d| {
                    d.slot == EquipSlot::Weapon
                        && d.weapon_type == Some(weapon_type)
                        && d.rarity != ItemRarity::Mythic
                        && d.advanced_class_req.is_none()
                })
                .collect()
        } else {
            matching
        };

        if fallback_all.is_empty() {
            return Err(format!("Không có bản thiết kế cho {}", weapon_type.label()));
        }

        let rarity_pool: Vec<&ItemDef> = fallback_all
            .iter()
            .copied()
            .filter(|d| d.rarity == desired_rarity)
            .collect();
        let pool = if !rarity_pool.is_empty() {
            rarity_pool
        } else {
            // Prefer highest available rarity <= desired
            let epic_or_rare: Vec<&ItemDef> = fallback_all
                .iter()
                .copied()
                .filter(|d| matches!(d.rarity, ItemRarity::Legendary | ItemRarity::Epic | ItemRarity::Rare))
                .collect();
            if !epic_or_rare.is_empty() {
                epic_or_rare
            } else {
                fallback_all
            }
        };

        let chosen = pool[rand::thread_rng().gen_range(0..pool.len())];
        let chosen_id = chosen.id.clone();
        let chosen_name = chosen.name.clone();
        let chosen_rarity = chosen.rarity;

        self.player.forge_essence -= essence_cost;
        self.player.gold -= gold_cost;
        let item = self.create_inventory_item(&chosen_id);
        self.player.inventory.push(item);
        self.check_and_unlock_titles();
        self.bump_revision();
        Ok(format!(
            "⚒ Đúc thành công {} [{:?}] ({chosen_name})!",
            weapon_type.label(),
            chosen_rarity
        ))
    }

    // ========================================================================
    // 2. Elemental Gem Socketing & Fusion (Grade 1 -> Grade 5)
    // ========================================================================

    pub fn add_gem(&mut self, kind: GemKind, grade: u8, count: u32) {
        if count == 0 {
            return;
        }
        let g = grade.clamp(1, 5);
        if g > self.player.highest_gem_grade {
            self.player.highest_gem_grade = g;
        }
        if let Some(stack) = self
            .player
            .gems
            .iter_mut()
            .find(|s| s.kind == kind && s.grade == g)
        {
            stack.count = stack.count.saturating_add(count);
        } else {
            self.player.gems.push(GemStack {
                kind,
                grade: g,
                count,
            });
        }
        self.player
            .gems
            .sort_by_key(|s| (s.kind as u8, std::cmp::Reverse(s.grade)));
    }

    fn consume_gem(&mut self, kind: GemKind, grade: u8, count: u32) -> bool {
        if let Some(idx) = self
            .player
            .gems
            .iter()
            .position(|s| s.kind == kind && s.grade == grade && s.count >= count)
        {
            self.player.gems[idx].count -= count;
            if self.player.gems[idx].count == 0 {
                self.player.gems.remove(idx);
            }
            true
        } else {
            false
        }
    }

    pub fn drop_random_gem(&mut self, max_grade: u8) -> (GemKind, u8) {
        let mut rng = rand::thread_rng();
        let kinds = [
            GemKind::Ruby,
            GemKind::Sapphire,
            GemKind::Topaz,
            GemKind::Emerald,
            GemKind::Amethyst,
        ];
        let kind = kinds[rng.gen_range(0..kinds.len())];
        let top = max_grade.clamp(1, 5);
        let grade = if top == 1 {
            1
        } else {
            // Bias towards grade 1-2 with rare higher drops
            let r: f32 = rng.gen();
            if r < 0.62 {
                1
            } else if r < 0.88 || top < 3 {
                2.min(top)
            } else {
                3.min(top)
            }
        };
        self.add_gem(kind, grade, 1);
        (kind, grade)
    }

    pub fn socket_gem(
        &mut self,
        instance_id: Option<&str>,
        slot: Option<EquipSlot>,
        kind: GemKind,
        grade: u8,
    ) -> Result<String, String> {
        let g = grade.clamp(1, 5);
        let has_gem = self
            .player
            .gems
            .iter()
            .any(|s| s.kind == kind && s.grade == g && s.count >= 1);
        if !has_gem {
            return Err(format!("Không có {} Cấp {g} trong túi Ngọc.", kind.label()));
        }

        let target_tier_rarity = |items_map: &HashMap<String, ItemDef>, item: &InventoryItem| {
            items_map
                .get(&item.item_id)
                .map(|d| (d.tier, d.rarity, d.name.clone()))
                .unwrap_or((1, ItemRarity::Common, item.item_id.clone()))
        };

        let item_name = if let Some(eq_slot) = slot {
            let item = self
                .player
                .equipment
                .get_mut(eq_slot)
                .as_mut()
                .ok_or_else(|| "Ô trang bị đang trống".to_string())?;
            let (tier, rarity, name) = target_tier_rarity(&self.items_map, item);
            if item.max_sockets == 0 && (tier >= 3 || matches!(rarity, ItemRarity::Legendary | ItemRarity::Mythic)) {
                item.max_sockets = Self::roll_sockets_for_item(tier, rarity).max(1);
            }
            if item.max_sockets == 0 {
                return Err("Chỉ trang bị Tier III trở lên mới có lỗ khảm ngọc!".to_string());
            }
            if item.socketed_gems.len() >= item.max_sockets as usize {
                return Err("Trang bị đã khảm đầy lỗ ngọc! Hãy gỡ bớt trước.".to_string());
            }
            item.socketed_gems.push(SocketedGem { kind, grade: g });
            name
        } else if let Some(id) = instance_id {
            let idx = self
                .player
                .inventory
                .iter()
                .position(|i| i.instance_id == id)
                .ok_or_else(|| "Không tìm thấy vật phẩm trong kho".to_string())?;
            let (tier, rarity, name) = target_tier_rarity(&self.items_map, &self.player.inventory[idx]);
            let item = &mut self.player.inventory[idx];
            if item.max_sockets == 0 && (tier >= 3 || matches!(rarity, ItemRarity::Legendary | ItemRarity::Mythic)) {
                item.max_sockets = Self::roll_sockets_for_item(tier, rarity).max(1);
            }
            if item.max_sockets == 0 {
                return Err("Chỉ trang bị Tier III trở lên mới có lỗ khảm ngọc!".to_string());
            }
            if item.socketed_gems.len() >= item.max_sockets as usize {
                return Err("Trang bị đã khảm đầy lỗ ngọc! Hãy gỡ bớt trước.".to_string());
            }
            item.socketed_gems.push(SocketedGem { kind, grade: g });
            name
        } else {
            return Err("Chưa chọn trang bị để khảm ngọc.".to_string());
        };

        self.consume_gem(kind, g, 1);
        let stats = self.derived_stats();
        self.player.current_hp = self.player.current_hp.min(stats.max_hp);
        self.check_and_unlock_titles();
        self.bump_revision();
        Ok(format!("💎 Đã khảm {} Cấp {g} vào {item_name}!", kind.label()))
    }

    pub fn unsocket_gem(
        &mut self,
        instance_id: Option<&str>,
        slot: Option<EquipSlot>,
        socket_idx: usize,
    ) -> Result<String, String> {
        let removed = if let Some(eq_slot) = slot {
            let item = self
                .player
                .equipment
                .get_mut(eq_slot)
                .as_mut()
                .ok_or_else(|| "Ô trang bị đang trống".to_string())?;
            if socket_idx >= item.socketed_gems.len() {
                return Err("Vị trí lỗ ngọc không hợp lệ".to_string());
            }
            item.socketed_gems.remove(socket_idx)
        } else if let Some(id) = instance_id {
            let item = self
                .player
                .inventory
                .iter_mut()
                .find(|i| i.instance_id == id)
                .ok_or_else(|| "Không tìm thấy vật phẩm".to_string())?;
            if socket_idx >= item.socketed_gems.len() {
                return Err("Vị trí lỗ ngọc không hợp lệ".to_string());
            }
            item.socketed_gems.remove(socket_idx)
        } else {
            return Err("Chưa chọn trang bị".to_string());
        };

        self.add_gem(removed.kind, removed.grade, 1);
        let stats = self.derived_stats();
        self.player.current_hp = self.player.current_hp.min(stats.max_hp);
        self.bump_revision();
        Ok(format!(
            "💎 Đã gỡ {} Cấp {} về túi Ngọc.",
            removed.kind.label(),
            removed.grade
        ))
    }

    pub fn fuse_gems(&mut self, kind: GemKind, grade: u8) -> Result<String, String> {
        if !(1..=4).contains(&grade) {
            return Err("Ngọc Cấp 5 đã đạt cấp tối đa!".to_string());
        }
        let gold_cost = 120u64 * (grade as u64) * (grade as u64);
        if self.player.gold < gold_cost {
            return Err(format!("Cần {gold_cost} Vàng để ghép Ngọc."));
        }
        if !self.consume_gem(kind, grade, 3) {
            return Err(format!(
                "Cần 3 viên {} Cấp {grade} để ghép lên Cấp {}!",
                kind.label(),
                grade + 1
            ));
        }
        self.player.gold -= gold_cost;
        let next_grade = grade + 1;
        self.add_gem(kind, next_grade, 1);
        self.check_and_unlock_titles();
        self.bump_revision();
        Ok(format!(
            "✨ Ghép thành công {} Cấp {next_grade}!",
            kind.label()
        ))
    }

    // ========================================================================
    // 3. Evolving Pets (4 Species x 3 Stages + Auto-Loot Magnet + 8s Skill)
    // ========================================================================

    pub fn pet_exp_curve(level: u32) -> u64 {
        let lv = level.max(1).min(80);
        (65.0 * 1.105_f64.powi((lv - 1) as i32)).round() as u64
    }

    pub fn ensure_pets_initialized(&mut self) {
        for def in &self.catalog.pets {
            if !self.player.pets.iter().any(|p| p.id == def.id) {
                self.player.pets.push(PetProgress {
                    id: def.id.clone(),
                    unlocked: def.unlock_gold == 0,
                    level: 1,
                    exp: 0,
                    exp_to_next: Self::pet_exp_curve(1),
                });
            }
        }
        if self.player.active_pet_id.is_none() {
            if let Some(first_unlocked) = self.player.pets.iter().find(|p| p.unlocked) {
                self.player.active_pet_id = Some(first_unlocked.id.clone());
            }
        }
    }

    pub fn unlock_pet(&mut self, pet_id: &str) -> Result<String, String> {
        let def = self
            .pets_map
            .get(pet_id)
            .cloned()
            .ok_or_else(|| "Không tìm thấy loài Thú Cưng này".to_string())?;
        self.ensure_pets_initialized();
        let entry = self
            .player
            .pets
            .iter_mut()
            .find(|p| p.id == pet_id)
            .ok_or_else(|| "Dữ liệu Thú Cưng không hợp lệ".to_string())?;
        if entry.unlocked {
            return Err("Bạn đã sở hữu Thú Cưng này rồi!".to_string());
        }
        if self.player.gold < def.unlock_gold {
            return Err(format!("Cần {} Vàng để mở khóa {}.", def.unlock_gold, def.name));
        }
        self.player.gold -= def.unlock_gold;
        entry.unlocked = true;
        self.player.active_pet_id = Some(def.id.clone());
        self.bump_revision();
        Ok(format!("🐾 Đã mở khóa & triệu hồi {}!", def.name))
    }

    pub fn equip_pet(&mut self, pet_id: Option<&str>) -> Result<String, String> {
        self.ensure_pets_initialized();
        match pet_id {
            None | Some("") => {
                self.player.active_pet_id = None;
                self.bump_revision();
                Ok("Đã cất Thú Cưng.".to_string())
            }
            Some(id) => {
                let unlocked = self
                    .player
                    .pets
                    .iter()
                    .find(|p| p.id == id)
                    .map(|p| p.unlocked)
                    .unwrap_or(false);
                if !unlocked {
                    return Err("Hãy mở khóa Thú Cưng này trước!".to_string());
                }
                let name = self
                    .pets_map
                    .get(id)
                    .map(|d| d.name.clone())
                    .unwrap_or_else(|| id.to_string());
                self.player.active_pet_id = Some(id.to_string());
                self.bump_revision();
                Ok(format!("🐾 {} đang đồng hành cùng bạn!", name))
            }
        }
    }

    fn grant_pet_exp(&mut self, pet_id: &str, amount: u64) -> Option<(u32, u8, bool)> {
        let pet = self.player.pets.iter_mut().find(|p| p.id == pet_id && p.unlocked)?;
        let prev_stage = pet.stage();
        pet.exp = pet.exp.saturating_add(amount);
        while pet.level < 80 && pet.exp >= pet.exp_to_next {
            pet.exp -= pet.exp_to_next;
            pet.level += 1;
            pet.exp_to_next = Self::pet_exp_curve(pet.level);
        }
        let new_stage = pet.stage();
        let evolved = new_stage > prev_stage;
        let new_lv = pet.level;
        if evolved {
            let pet_name = self
                .pets_map
                .get(pet_id)
                .and_then(|d| d.stage_names.get((new_stage - 1) as usize).cloned())
                .unwrap_or_else(|| pet_id.to_string());
            self.pending_events.push(CombatEvent::QuestBanner {
                x: self.pet_x,
                label: format!("🌟 THÚ CƯNG TIẾN HÓA CẤP {new_stage}/8: {pet_name}!"),
                color: "#2dd4bf".to_string(),
            });
        }
        Some((new_lv, new_stage, evolved))
    }

    pub fn feed_pet(&mut self, pet_id: &str, instance_id: &str) -> Result<String, String> {
        self.ensure_pets_initialized();
        if !self.player.pets.iter().any(|p| p.id == pet_id && p.unlocked) {
            return Err("Thú Cưng chưa được mở khóa!".to_string());
        }
        let idx = self
            .player
            .inventory
            .iter()
            .position(|i| i.instance_id == instance_id)
            .ok_or_else(|| "Không tìm thấy vật phẩm trong kho".to_string())?;
        if self.player.inventory[idx].locked {
            return Err("Vật phẩm đang khóa!".to_string());
        }
        let (rarity, tier) = self
            .items_map
            .get(&self.player.inventory[idx].item_id)
            .map(|d| (d.rarity, d.tier.max(1)))
            .unwrap_or((ItemRarity::Common, 1));
        if !matches!(rarity, ItemRarity::Common | ItemRarity::Uncommon) {
            return Err("Chỉ dùng trang bị Trắng (Common) / Xanh lá (Uncommon) để cho Pet ăn!".to_string());
        }
        let item = self.player.inventory.remove(idx);
        for g in &item.socketed_gems {
            self.add_gem(g.kind, g.grade, 1);
        }
        let exp_gain = match rarity {
            ItemRarity::Common => 28 * (tier as u64),
            _ => 68 * (tier as u64),
        };
        let (lv, stage, evolved) = self
            .grant_pet_exp(pet_id, exp_gain)
            .ok_or_else(|| "Không thể tăng EXP cho Pet".to_string())?;
        self.check_and_unlock_titles();
        self.bump_revision();
        if evolved {
            Ok(format!("🌟 Pet ăn ngon (+{exp_gain} EXP) và TIẾN HÓA GĐ {stage}/8 (Lv.{lv})!"))
        } else {
            Ok(format!("🍖 Cho Pet ăn +{exp_gain} EXP (Lv.{lv} • GĐ {stage}/8)!"))
        }
    }

    pub fn feed_pet_surplus(&mut self, pet_id: &str) -> Result<String, String> {
        self.ensure_pets_initialized();
        if !self.player.pets.iter().any(|p| p.id == pet_id && p.unlocked) {
            return Err("Thú Cưng chưa được mở khóa!".to_string());
        }
        let mut fed = 0u32;
        let mut total_exp = 0u64;
        let mut kept = Vec::with_capacity(self.player.inventory.len());
        let mut recovered_gems = Vec::new();
        for item in self.player.inventory.drain(..) {
            let (rarity, tier) = self
                .items_map
                .get(&item.item_id)
                .map(|d| (d.rarity, d.tier.max(1)))
                .unwrap_or((ItemRarity::Common, 1));
            if !item.locked && matches!(rarity, ItemRarity::Common | ItemRarity::Uncommon) {
                fed += 1;
                total_exp += match rarity {
                    ItemRarity::Common => 28 * (tier as u64),
                    _ => 68 * (tier as u64),
                };
                recovered_gems.extend(item.socketed_gems);
            } else {
                kept.push(item);
            }
        }
        self.player.inventory = kept;
        for g in recovered_gems {
            self.add_gem(g.kind, g.grade, 1);
        }
        if fed == 0 {
            return Err("Không có đồ Trắng/Xanh lá dư thừa để cho Pet ăn.".to_string());
        }
        let (lv, stage, evolved) = self
            .grant_pet_exp(pet_id, total_exp)
            .ok_or_else(|| "Lỗi tăng EXP Pet".to_string())?;
        self.check_and_unlock_titles();
        self.bump_revision();
        if evolved {
            Ok(format!(
                "🌟 Cho ăn {fed} món (+{total_exp} EXP) — TIẾN HÓA GĐ {stage}/8 (Lv.{lv})!"
            ))
        } else {
            Ok(format!("🍖 Cho Pet ăn {fed} món (+{total_exp} EXP • Lv.{lv} GĐ {stage}/8)!"))
        }
    }

    /// Feed Forge Essence directly to a Pet for faster 8-stage evolution (15 Essence = +280 EXP).
    pub fn feed_pet_essence(&mut self, pet_id: &str, essence_amount: u64) -> Result<String, String> {
        self.ensure_pets_initialized();
        if !self.player.pets.iter().any(|p| p.id == pet_id && p.unlocked) {
            return Err("Thú Cưng chưa được mở khóa!".to_string());
        }
        let cost = essence_amount.clamp(5, 500);
        if self.player.forge_essence < cost {
            return Err(format!(
                "Cần {cost} Tinh Chất Rèn để nuôi Pet (hiện có {}).",
                self.player.forge_essence
            ));
        }
        self.player.forge_essence -= cost;
        let exp_gain = cost.saturating_mul(22);
        let (lv, stage, evolved) = self
            .grant_pet_exp(pet_id, exp_gain)
            .ok_or_else(|| "Lỗi tăng EXP Pet".to_string())?;
        self.check_and_unlock_titles();
        self.bump_revision();
        if evolved {
            Ok(format!(
                "🌟 Nuôi Pet bằng {cost}⚒ (+{exp_gain} EXP) — TIẾN HÓA GĐ {stage}/8 (Lv.{lv})!"
            ))
        } else {
            Ok(format!(
                "✨ Nuôi Pet bằng {cost}⚒ (+{exp_gain} EXP • Lv.{lv} GĐ {stage}/8)!"
            ))
        }
    }

    pub(crate) fn tick_pet(&mut self, dt_ms: u32, stats: &DerivedStats) {
        let Some(active_id) = self.player.active_pet_id.clone() else {
            return;
        };
        let Some(pet_prog) = self
            .player
            .pets
            .iter()
            .find(|p| p.id == active_id && p.unlocked)
            .cloned()
        else {
            return;
        };
        let Some(pet_def) = self.pets_map.get(&active_id).cloned() else {
            return;
        };

        // Smoothly follow behind hero
        let desired_x = match self.player.facing {
            Facing::Right => (self.player.x - 34.0).max(28.0),
            Facing::Left => (self.player.x + 34.0).min((self.playfield_width - 28.0).max(80.0)),
        };
        let dx = desired_x - self.pet_x;
        if dx.abs() > 2.0 {
            let step = (dx.abs()).min(115.0 * (dt_ms as f32 / 1000.0));
            self.pet_x += dx.signum() * step;
            self.pet_facing = if dx >= 0.0 { Facing::Right } else { Facing::Left };
        } else {
            self.pet_facing = self.player.facing;
        }

        // Auto-magnet: collect dropped gold & loots across entire Taskbar every 1.2s
        self.pet_magnet_accum_ms = self.pet_magnet_accum_ms.saturating_add(dt_ms);
        if self.pet_magnet_accum_ms >= PET_MAGNET_INTERVAL_MS {
            self.pet_magnet_accum_ms = 0;
            if let Some(first_uid) = self.loots.first().map(|l| l.uid) {
                self.pickup_loot(first_uid);
            }
        }

        // Support skill every 8 seconds
        self.pet_skill_cd_ms = self.pet_skill_cd_ms.saturating_sub(dt_ms);
        if self.pet_skill_cd_ms == 0 && !self.monsters.is_empty() && self.player.respawn_remaining_ms == 0 {
            self.pet_skill_cd_ms = PET_SKILL_COOLDOWN_MS;
            let stage_mult = 1.0 + 0.18 * (pet_prog.stage().saturating_sub(1) as f32);
            let lv_mult = 1.0 + 0.02 * (pet_prog.level.saturating_sub(1) as f32);
            if let Some(target_idx) = self
                .monsters
                .iter()
                .enumerate()
                .min_by(|(_, a), (_, b)| {
                    (a.x - self.pet_x)
                        .abs()
                        .partial_cmp(&(b.x - self.pet_x).abs())
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .map(|(i, _)| i)
            {
                let target_x = self.monsters[target_idx].x;
                let target_uid = self.monsters[target_idx].uid;
                let raw = (stats.atk as f32) * pet_def.skill_mult * stage_mult * lv_mult;

                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: format!("pet_{}", pet_def.id),
                    vfx_type: pet_def.skill_vfx.clone(),
                    caster_x: self.pet_x,
                    target_x,
                    is_ultimate: false,
                    label: format!("🐾 {}", pet_def.skill_name),
                });

                if pet_def.element == Element::Ice {
                    self.monsters[target_idx].slow_ms = self.monsters[target_idx].slow_ms.max(2500);
                }

                self.deal_damage_to_monster_with_element(
                    target_uid,
                    raw,
                    stats.crit_rate * 0.5,
                    stats.crit_damage,
                    0.0,
                    false,
                    false,
                    false,
                    Some(pet_def.element),
                );
            }
        }
    }

    // ========================================================================
    // 4. Bestiary (Monster Codex) & Titles (14 Achievements)
    // ========================================================================

    pub fn bestiary_milestones_for(is_boss: bool) -> [u32; 3] {
        if is_boss {
            [5, 20, 50]
        } else {
            [50, 250, 1000]
        }
    }

    pub fn bestiary_tier_for(&self, monster_def_id: &str) -> u8 {
        let count = *self.player.bestiary.get(monster_def_id).unwrap_or(&0);
        let is_boss = self
            .monsters_map
            .get(monster_def_id)
            .map(|m| m.is_boss)
            .unwrap_or(false);
        let [m1, m2, m3] = Self::bestiary_milestones_for(is_boss);
        if count >= m3 {
            3
        } else if count >= m2 {
            2
        } else if count >= m1 {
            1
        } else {
            0
        }
    }

    pub fn bestiary_damage_bonus(&self, monster_def_id: &str) -> f32 {
        match self.bestiary_tier_for(monster_def_id) {
            3 => 0.15,
            2 => 0.10,
            1 => 0.05,
            _ => 0.0,
        }
    }

    pub(crate) fn record_bestiary_kill(&mut self, monster_def_id: &str, is_boss: bool) {
        let entry = self
            .player
            .bestiary
            .entry(monster_def_id.to_string())
            .or_insert(0);
        *entry = entry.saturating_add(1);
        let kills = *entry;
        if is_boss {
            self.player.boss_kills = self.player.boss_kills.saturating_add(1);
        }

        let new_tier = self.bestiary_tier_for(monster_def_id);
        let prev_claimed = *self
            .player
            .bestiary_claimed_tiers
            .get(monster_def_id)
            .unwrap_or(&0);
        if new_tier > prev_claimed {
            let gained = (new_tier - prev_claimed) as u32;
            self.player
                .bestiary_claimed_tiers
                .insert(monster_def_id.to_string(), new_tier);
            self.player.breakthrough_points = self
                .player
                .breakthrough_points
                .saturating_add(gained);
            let mname = self
                .monsters_map
                .get(monster_def_id)
                .map(|m| m.name.clone())
                .unwrap_or_else(|| monster_def_id.to_string());
            let pct = (new_tier as u32) * 5;
            self.pending_events.push(CombatEvent::QuestBanner {
                x: self.player.x,
                label: format!("📖 SỔ TAY: {mname} ({kills}) → +{pct}% DMG & +{gained} Đột Phá!"),
                color: "#fbbf24".to_string(),
            });
            self.bump_revision();
        }
        self.check_and_unlock_titles();
    }

    pub fn check_and_unlock_titles(&mut self) {
        let has_mythic = self.player.equipment.iter().any(|i| {
            self.items_map
                .get(&i.item_id)
                .map(|d| d.rarity == ItemRarity::Mythic)
                .unwrap_or(false)
        }) || self.player.inventory.iter().any(|i| {
            self.items_map
                .get(&i.item_id)
                .map(|d| d.rarity == ItemRarity::Mythic)
                .unwrap_or(false)
        });
        let pet_max_lv = self
            .player
            .pets
            .iter()
            .filter(|p| p.unlocked)
            .map(|p| p.level as u64)
            .max()
            .unwrap_or(0);
        let bestiary_milestones: u64 = self
            .player
            .bestiary_claimed_tiers
            .values()
            .map(|v| *v as u64)
            .sum();

        let titles = self.catalog.titles.clone();
        let mut newly_unlocked = Vec::new();
        for t in &titles {
            if self.player.unlocked_titles.contains(&t.id) {
                continue;
            }
            let current: u64 = match t.condition_kind.as_str() {
                "total_kills" => self.player.total_kills,
                "boss_kills" => self.player.boss_kills as u64,
                "tier5_clears" => self.player.tier5_clears as u64,
                "pvp_wins" => self.player.pvp_record.wins as u64,
                "has_mythic" => u64::from(has_mythic),
                "gold_held" => self.player.gold,
                "rebirth_count" => self.player.rebirth_count as u64,
                "has_advanced_class" => u64::from(self.player.advanced_class.is_some()),
                "pet_max_level" => pet_max_lv,
                "gem_max_grade" => self.player.highest_gem_grade as u64,
                "pomodoro_sessions" => self.player.pomodoro.completed_sessions as u64,
                "tower_floor" => self.player.dungeon.highest_tower_floor as u64,
                "bestiary_milestones" => bestiary_milestones,
                "ghost_wins" => self.player.ghost_wins as u64,
                _ => 0,
            };
            if current >= t.condition_target {
                self.player.unlocked_titles.push(t.id.clone());
                newly_unlocked.push((t.name.clone(), t.color.clone()));
            }
        }
        if !newly_unlocked.is_empty() {
            for (name, color) in newly_unlocked {
                self.pending_events.push(CombatEvent::QuestBanner {
                    x: self.player.x,
                    label: format!("🏅 MỞ KHÓA DANH HIỆU: [{name}]!"),
                    color,
                });
            }
            self.bump_revision();
        }
        self.check_and_unlock_wings();
    }

    /// V7.2: Automatically unlocks pixel-art wings (0..=63 from `wings_sheet.png`, 8 rows x 8 cols)
    /// as the hero hits power & progression milestones.
    pub fn check_and_unlock_wings(&mut self) {
        let stats = self.derived_stats();
        let mut to_unlock: Vec<u8> = Vec::new();

        // Starter milestone: Lv.10+ or unlocked Map 2+ -> Col 0 across starter elemental rows
        if self.player.level >= 10
            || self.player.rebirth_count > 0
            || self.player.campaign.unlocked_zones.len() >= 2
        {
            to_unlock.extend_from_slice(&[0, 8, 16, 24, 32]);
        }

        // Power Tier 1: Weapon +12 OR Set 4pc active -> Col 1 + Demon/Void starter
        if stats.equipped_weapon_enhance >= 12 || stats.has_set4_bonus {
            to_unlock.extend_from_slice(&[1, 9, 17, 25, 33, 40, 48]);
        }

        // Power Tier 2: Rebirth 1+ -> Mid-tier Wings (Cols 2..3 across Rows 0..6)
        if self.player.rebirth_count >= 1 {
            for row in 0..7u8 {
                to_unlock.push(row * 8 + 2);
                to_unlock.push(row * 8 + 3);
            }
        }

        // Power Tier 3: Advanced Class ascension -> Class-affinity Wings (Cols 4..5)
        if let Some(ref adv) = self.player.advanced_class {
            let rows: &[u8] = match adv.as_str() {
                "paladin" => &[0, 3],
                "berserker" => &[1, 5],
                "sniper" => &[3, 2],
                "shadow_hunter" => &[6, 4],
                "archmage" => &[1, 2, 3],
                "necromancer" => &[5, 6],
                "phantom_blade" => &[6, 3],
                "venom_lord" => &[4, 5],
                "ancient_overlord" => &[6, 7],
                "spirit_master" => &[0, 4],
                _ => &[0, 1],
            };
            for &r in rows {
                to_unlock.push(r * 8 + 4);
                to_unlock.push(r * 8 + 5);
            }
        }

        // Power Tier 4: Legendary gear OR Rebirth 2+ -> High-tier Wings (Cols 5..6 + Mythic starter)
        if stats.has_legendary_gear || self.player.rebirth_count >= 2 {
            for row in 0..7u8 {
                to_unlock.push(row * 8 + 5);
                to_unlock.push(row * 8 + 6);
            }
            to_unlock.extend_from_slice(&[56, 57, 58, 59]);
        }

        // Power Tier 5: Mythic gear, PvP Relic, or Tier V Hell clear -> Ultimate Col 7 & Row 7 Mythic Wings
        if stats.has_mythic_gear || stats.has_relic || self.player.tier5_clears > 0 {
            for row in 0..8u8 {
                to_unlock.push(row * 8 + 7);
            }
            to_unlock.extend_from_slice(&[60, 61, 62, 63]);
        }

        let mut added = 0u32;
        for wid in to_unlock {
            if wid < 64 && !self.player.unlocked_wings.contains(&wid) {
                self.player.unlocked_wings.push(wid);
                added += 1;
            }
        }
        if added > 0 {
            self.player.unlocked_wings.sort_unstable();
            self.bump_revision();
        }
    }

    pub fn equip_wing(&mut self, wing_id: Option<u8>) -> Result<String, String> {
        self.check_and_unlock_wings();
        match wing_id {
            None => {
                self.player.equipped_wing_id = None;
                self.bump_revision();
                Ok("🪽 Đã chuyển Cánh về chế độ Tự động theo sức mạnh!".to_string())
            }
            Some(wid) => {
                if wid >= 64 {
                    return Err("Mã Cánh không hợp lệ!".to_string());
                }
                if !self.player.unlocked_wings.contains(&wid) {
                    return Err("Đôi cánh này chưa được mở khóa! Hãy đạt mốc sức mạnh cao hơn.".to_string());
                }
                self.player.equipped_wing_id = Some(wid);
                self.bump_revision();
                let row = wid / 8;
                let col = wid % 8;
                let theme = match row {
                    0 => "Thiên Thần",
                    1 => "Hỏa Phượng",
                    2 => "Băng Tuyết",
                    3 => "Lôi Phong",
                    4 => "Thiên Nhiên",
                    5 => "Ác Quỷ",
                    6 => "Hư Không",
                    _ => "Thần Thoại",
                };
                Ok(format!("🪽 Đã trang bị Cánh {theme} #{col}!"))
            }
        }
    }

    pub fn equip_title(&mut self, title_id: Option<&str>) -> Result<String, String> {
        match title_id {
            None | Some("") => {
                self.player.equipped_title = None;
                self.bump_revision();
                Ok("Đã tháo Danh hiệu.".to_string())
            }
            Some(id) => {
                if !self.player.unlocked_titles.iter().any(|t| t == id) {
                    return Err("Danh hiệu này chưa được mở khóa!".to_string());
                }
                let name = self
                    .titles_map
                    .get(id)
                    .map(|t| t.name.clone())
                    .unwrap_or_else(|| id.to_string());
                self.player.equipped_title = Some(id.to_string());
                self.bump_revision();
                Ok(format!("🏅 Đã trang bị Danh hiệu [{name}]!"))
            }
        }
    }

    // ========================================================================
    // 5. Offline Progress (10 min - 12 hours) & Pomodoro Focus Raid (25m / 50m)
    // ========================================================================

    pub fn compute_offline_reward(&self, elapsed_ms: u64) -> Option<OfflineRewardSummary> {
        if elapsed_ms < OFFLINE_MIN_MS {
            return None;
        }
        let capped_ms = elapsed_ms.min(OFFLINE_MAX_MS);
        let elapsed_seconds = capped_ms / 1000;
        let minutes = (elapsed_seconds as f64) / 60.0;

        let zone = self
            .zones_map
            .get(&self.active_zone_id)
            .or_else(|| self.catalog.zones.first())?;
        let stats = self.derived_stats();

        let mut avg_exp = 24.0_f64;
        let mut avg_gold = 12.0_f64;
        if !zone.monster_ids.is_empty() {
            let mut sum_e = 0.0;
            let mut sum_g = 0.0;
            let mut cnt = 0.0;
            for mid in &zone.monster_ids {
                if let Some(m) = self.monsters_map.get(mid) {
                    if !m.is_boss {
                        sum_e += m.exp_reward as f64;
                        sum_g += ((m.gold_min + m.gold_max) as f64) * 0.5;
                        cnt += 1.0;
                    }
                }
            }
            if cnt > 0.0 {
                avg_exp = sum_e / cnt;
                avg_gold = sum_g / cnt;
            }
        }

        // Conservative idle kill rate (~4.5 to 9 kills/min depending on speed) at 55% offline efficiency
        let kills_per_min = (4.5 * (stats.speed as f64).clamp(0.7, 2.2)).clamp(3.0, 9.5);
        let kills_estimated = (kills_per_min * minutes * 0.55).round().max(1.0) as u32;
        let bal = &self.catalog.balance.combat_balance;
        let gold = ((kills_estimated as f64)
            * avg_gold
            * (zone.gold_multiplier as f64)
            * (bal.normal_gold_scale as f64)
            * (1.0 + stats.gold_find as f64))
            .round()
            .max(10.0) as u64;
        let exp = ((kills_estimated as f64)
            * avg_exp
            * (zone.exp_multiplier as f64)
            * (bal.normal_exp_scale as f64)
            * (1.0 + stats.exp_bonus as f64))
            .round()
            .max(15.0) as u64;

        Some(OfflineRewardSummary {
            elapsed_seconds,
            gold,
            exp,
            kills_estimated,
            zone_name: zone.name.clone(),
        })
    }

    pub fn claim_offline_reward(&mut self) -> Result<String, String> {
        let reward = self
            .pending_offline_reward
            .take()
            .ok_or_else(|| "Không có thu hoạch ngoại tuyến đang chờ.".to_string())?;
        self.player.gold = self.player.gold.saturating_add(reward.gold);
        self.grant_exp(reward.exp);
        self.check_and_unlock_titles();
        self.bump_revision();
        let mins = reward.elapsed_seconds / 60;
        Ok(format!(
            "🌙 Nhận Thu Hoạch {mins}p ngoại tuyến: +{}🪙 +{} EXP!",
            reward.gold, reward.exp
        ))
    }

    pub fn start_pomodoro(&mut self, minutes: u32) -> Result<String, String> {
        let clamped_min = if minutes >= 45 { 50 } else { 25 };
        let dur_ms = clamped_min * 60 * 1000;
        self.player.pomodoro.active = true;
        self.player.pomodoro.duration_ms = dur_ms;
        self.player.pomodoro.remaining_ms = dur_ms;
        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: format!("⏱ POMODORO RAID {clamped_min}p BẮT ĐẦU! (×2 EXP & Vàng)"),
            color: "#34d399".to_string(),
        });
        self.bump_revision();
        Ok(format!("⏱ Đã bật Hầm Ngục Tập Trung {clamped_min} phút (×2 EXP & Vàng)!"))
    }

    pub fn stop_pomodoro(&mut self) {
        if self.player.pomodoro.active {
            self.player.pomodoro.active = false;
            self.player.pomodoro.remaining_ms = 0;
            self.bump_revision();
        }
    }

    pub(crate) fn tick_pomodoro(&mut self, dt_ms: u32) {
        if !self.player.pomodoro.active {
            return;
        }
        self.player.pomodoro.remaining_ms = self.player.pomodoro.remaining_ms.saturating_sub(dt_ms);
        if self.player.pomodoro.remaining_ms == 0 {
            self.complete_pomodoro_session();
        }
    }

    pub fn complete_pomodoro_session(&mut self) {
        let is_long = self.player.pomodoro.duration_ms >= 45 * 60 * 1000;
        self.player.pomodoro.active = false;
        self.player.pomodoro.remaining_ms = 0;
        self.player.pomodoro.completed_sessions =
            self.player.pomodoro.completed_sessions.saturating_add(1);

        let mult = if is_long { 2u64 } else { 1u64 };
        let gold = (320 + (self.player.level as u64) * 35) * mult;
        let essence = 40 * mult;
        let keys = mult as u32;
        self.player.gold = self.player.gold.saturating_add(gold);
        self.player.forge_essence = self.player.forge_essence.saturating_add(essence);
        self.player.dungeon.dungeon_keys = (self.player.dungeon.dungeon_keys + keys)
            .min(self.player.dungeon.max_dungeon_keys);
        let (gem_kind, gem_grade) = self.drop_random_gem(if is_long { 3 } else { 2 });

        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: format!(
                "🎁 RƯƠNG TẬP TRUNG! +{gold}🪙 +{essence} Tinh Chất +{keys}🔑 +💎{} Lv.{gem_grade}",
                gem_kind.label()
            ),
            color: "#34d399".to_string(),
        });
        self.check_and_unlock_titles();
        self.bump_revision();
    }

    // ========================================================================
    // 6. Anti-Dupe LAN Trade Atomic Execution
    // ========================================================================

    pub fn validate_trade_item(&self, instance_id: &str) -> Result<InventoryItem, String> {
        let item = self
            .player
            .inventory
            .iter()
            .find(|i| i.instance_id == instance_id)
            .ok_or_else(|| "Vật phẩm không tồn tại trong kho đồ!".to_string())?;
        if item.locked {
            return Err("Không thể giao dịch vật phẩm đang bị Khóa!".to_string());
        }
        Ok(item.clone())
    }

    /// Atomic trade commit with strict anti-dupe verification:
    /// verifies EVERY outgoing item & gold amount exist BEFORE mutating anything,
    /// then mints brand-new local `instance_id`s for all incoming items.
    pub fn commit_lan_trade(
        &mut self,
        outgoing_ids: &[String],
        outgoing_gold: u64,
        incoming_items: Vec<InventoryItem>,
        incoming_gold: u64,
    ) -> Result<String, String> {
        if self.player.gold < outgoing_gold {
            return Err("Không đủ Vàng để hoàn tất giao dịch!".to_string());
        }
        // Check duplicates in outgoing list
        let mut seen = HashSet::new();
        for id in outgoing_ids {
            if !seen.insert(id.as_str()) {
                return Err("Phát hiện vật phẩm trùng lặp trong giao dịch (anti-dupe)!".to_string());
            }
            let item = self
                .player
                .inventory
                .iter()
                .find(|i| &i.instance_id == id)
                .ok_or_else(|| "Vật phẩm giao dịch không còn trong kho!".to_string())?;
            if item.locked {
                return Err("Vật phẩm bị khóa không thể giao dịch!".to_string());
            }
        }

        let resulting_count = self
            .player
            .inventory
            .len()
            .saturating_sub(outgoing_ids.len())
            + incoming_items.len();
        if resulting_count > self.player.inventory_capacity {
            return Err("Kho đồ không đủ chỗ chứa vật phẩm nhận được!".to_string());
        }

        // Atomic commit
        self.player.gold -= outgoing_gold;
        self.player
            .inventory
            .retain(|i| !seen.contains(i.instance_id.as_str()));

        let mut received_count = 0usize;
        for mut item in incoming_items {
            if !self.items_map.contains_key(&item.item_id) {
                continue;
            }
            let seq = self.next_item_seq;
            self.next_item_seq += 1;
            item.instance_id = format!("itm_{seq}");
            item.locked = false;
            self.player.inventory.push(item);
            received_count += 1;
        }
        self.player.gold = self.player.gold.saturating_add(incoming_gold);
        self.check_and_unlock_titles();
        self.bump_revision();
        Ok(format!(
            "🤝 Giao dịch LAN thành công! Nhận {received_count} trang bị & +{incoming_gold}🪙"
        ))
    }

    pub fn apply_ghost_match_result(&mut self, won: bool) {
        if won {
            self.player.ghost_wins = self.player.ghost_wins.saturating_add(1);
            let gold = 90 + (self.player.level as u64) * 18;
            let honor = 12u32;
            self.player.gold = self.player.gold.saturating_add(gold);
            self.player.pvp_honor = self.player.pvp_honor.saturating_add(honor);
            self.pending_events.push(CombatEvent::QuestBanner {
                x: self.player.x,
                label: format!("👻 THẮNG BÓNG MA! +{gold}🪙 +{honor}🏅"),
                color: "#e879f9".to_string(),
            });
            self.check_and_unlock_titles();
        } else {
            let gold = 30 + (self.player.level as u64) * 6;
            self.player.gold = self.player.gold.saturating_add(gold);
        }
        self.bump_revision();
    }
}
