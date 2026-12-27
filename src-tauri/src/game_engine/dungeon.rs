use super::*;
use crate::models::{ActiveDungeonState, DungeonKind, StoryQuestDef, StoryQuestKind};

pub const DUNGEON_KEY_REGEN_MS: u32 = 900_000; // +1 key every 15 minutes
pub const GOLD_VAULT_DURATION_MS: u32 = 60_000; // 60 seconds

impl GameEngine {
    // ========================================================================
    // CAMPAIGN PROGRESSION & MAIN STORY QUESTS (8 Maps)
    // ========================================================================

    pub(crate) fn ensure_campaign_initialized(&mut self) {
        if self.player.campaign.unlocked_zones.is_empty() {
            self.player
                .campaign
                .unlocked_zones
                .push("slime_forest".to_string());
        }
        // Backward-compatibility migration: keep any zone already reachable by legacy player level unlocked
        for z in &self.catalog.zones {
            if self.player.level >= z.min_level
                && !self
                    .player
                    .campaign
                    .unlocked_zones
                    .iter()
                    .any(|id| id == &z.id)
            {
                self.player.campaign.unlocked_zones.push(z.id.clone());
            }
        }
        if !self
            .player
            .campaign
            .unlocked_zones
            .iter()
            .any(|id| id == &self.active_zone_id)
        {
            self.player
                .campaign
                .unlocked_zones
                .push(self.active_zone_id.clone());
        }

        self.sync_active_story_quest();
    }

    /// Ensures `active_quest_id` points to the current uncompleted story stage for `active_zone_id`.
    pub(crate) fn sync_active_story_quest(&mut self) {
        let next_q = self
            .catalog
            .quests
            .iter()
            .filter(|q| q.zone_id == self.active_zone_id)
            .filter(|q| {
                !self
                    .player
                    .campaign
                    .completed_quest_ids
                    .iter()
                    .any(|cid| cid == &q.id)
            })
            .min_by_key(|q| q.stage)
            .map(|q| q.id.clone());
        self.player.campaign.active_quest_id = next_q;
    }

    pub fn is_zone_unlocked(&self, zone_id: &str) -> bool {
        self.player
            .campaign
            .unlocked_zones
            .iter()
            .any(|id| id == zone_id)
    }

    /// True when the active zone has a `next_zone_id` AND that next zone is unlocked (either via
    /// completing Stage 3 Gatekeeper Boss or already unlocked), lighting up the right-edge Portal!
    pub fn portal_status(&self) -> (bool, Option<String>) {
        if self.active_dungeon.is_some() {
            return (false, None);
        }
        let Some(zone) = self.zones_map.get(&self.active_zone_id) else {
            return (false, None);
        };
        let Some(ref next_id) = zone.next_zone_id else {
            return (false, None);
        };
        if self.is_zone_unlocked(next_id) {
            let name = self
                .zones_map
                .get(next_id)
                .map(|z| z.name.clone())
                .unwrap_or_else(|| next_id.clone());
            (true, Some(name))
        } else {
            (false, None)
        }
    }

    /// Advances into the next campaign zone through the glowing Taskbar Portal!
    pub fn enter_portal(&mut self) -> Result<String, String> {
        if self.active_dungeon.is_some() {
            return Err("Hãy rời Hầm Ngục trước khi qua cổng!".to_string());
        }
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return Err("Không tìm thấy bản đồ hiện tại".to_string());
        };
        let Some(next_id) = zone.next_zone_id else {
            return Err("Bạn đã ở bản đồ cuối cùng của chiến dịch!".to_string());
        };
        if !self.is_zone_unlocked(&next_id) {
            return Err("Hãy hoàn thành Boss Trấn Ải bản đồ này để mở Cổng Dịch Chuyển!".to_string());
        }
        self.select_zone(&next_id)?;
        let next_name = self
            .zones_map
            .get(&next_id)
            .map(|z| z.name.clone())
            .unwrap_or(next_id);
        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: format!("🌀 ĐÃ TIẾN VÀO: {}!", next_name.to_uppercase()),
            color: "#38bdf8".to_string(),
        });
        Ok(next_name)
    }

    pub(crate) fn record_campaign_kill(&mut self, killed_boss: bool, killed_x: f32) {
        if self.active_dungeon.is_some() {
            return;
        }
        let Some(active_qid) = self.player.campaign.active_quest_id.clone() else {
            return;
        };
        let Some(quest) = self
            .catalog
            .quests
            .iter()
            .find(|q| q.id == active_qid)
            .cloned()
        else {
            return;
        };
        if quest.zone_id != self.active_zone_id {
            return;
        }

        let increment = match quest.kind {
            StoryQuestKind::KillZoneMonsters => 1,
            StoryQuestKind::CollectQuestRelic => {
                // 55% relic drop rate (100% on boss) so relic collection feels rewarding & snappy
                if killed_boss || rand::thread_rng().gen::<f32>() < 0.55 {
                    if let Some(ref rname) = quest.relic_name {
                        self.pending_events.push(CombatEvent::QuestBanner {
                            x: killed_x,
                            label: format!("✦ +1 {rname}"),
                            color: "#a7f3d0".to_string(),
                        });
                    }
                    1
                } else {
                    0
                }
            }
            StoryQuestKind::DefeatZoneBoss => {
                if killed_boss {
                    1
                } else {
                    0
                }
            }
        };

        if increment == 0 {
            return;
        }

        let entry = self
            .player
            .campaign
            .quest_progress
            .entry(quest.id.clone())
            .or_insert(0);
        *entry = (*entry + increment).min(quest.target);
        let progress_now = *entry;

        if progress_now >= quest.target {
            self.complete_story_quest(&quest);
        } else {
            self.bump_revision();
        }
    }

    fn complete_story_quest(&mut self, quest: &StoryQuestDef) {
        if !self
            .player
            .campaign
            .completed_quest_ids
            .iter()
            .any(|id| id == &quest.id)
        {
            self.player
                .campaign
                .completed_quest_ids
                .push(quest.id.clone());
        }

        self.player.gold = self.player.gold.saturating_add(quest.reward_gold);
        self.grant_exp(quest.reward_exp);
        if quest.reward_keys > 0 {
            self.player.dungeon.dungeon_keys = (self.player.dungeon.dungeon_keys
                + quest.reward_keys)
                .min(self.player.dungeon.max_dungeon_keys);
        }

        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: format!(
                "📜 HOÀN THÀNH: {} (+{}🪙{})",
                quest.title,
                quest.reward_gold,
                if quest.reward_keys > 0 {
                    format!(" +{}🔑", quest.reward_keys)
                } else {
                    String::new()
                }
            ),
            color: "#facc15".to_string(),
        });

        if let Some(ref unlock_id) = quest.unlocks_zone_id {
            if !self.is_zone_unlocked(unlock_id) {
                self.player.campaign.unlocked_zones.push(unlock_id.clone());
            }
            let next_name = self
                .zones_map
                .get(unlock_id)
                .map(|z| z.name.clone())
                .unwrap_or_else(|| unlock_id.clone());
            self.pending_events.push(CombatEvent::PortalOpened {
                x: (self.playfield_width - 42.0).max(160.0),
                target_zone_name: next_name,
            });
        }

        self.sync_active_story_quest();
        self.bump_revision();
    }

    // ========================================================================
    // INSTANCED PLAYER DUNGEONS (Endless Tower, Gold Vault, Boss Rush)
    // ========================================================================

    pub(crate) fn tick_dungeon_key_regen(&mut self, dt_ms: u32) {
        let d = &mut self.player.dungeon;
        if d.dungeon_keys >= d.max_dungeon_keys {
            d.key_regen_remaining_ms = DUNGEON_KEY_REGEN_MS;
            return;
        }
        if d.key_regen_remaining_ms > dt_ms {
            d.key_regen_remaining_ms -= dt_ms;
        } else {
            d.dungeon_keys = (d.dungeon_keys + 1).min(d.max_dungeon_keys);
            d.key_regen_remaining_ms = DUNGEON_KEY_REGEN_MS;
            self.bump_revision();
        }
    }

    pub fn dungeon_key_shop_cost(&self) -> u64 {
        220 + (self.player.level as u64) * 35
    }

    pub fn buy_dungeon_key(&mut self) -> Result<String, String> {
        if self.player.dungeon.dungeon_keys >= self.player.dungeon.max_dungeon_keys {
            return Err("Chìa Khóa Hầm Ngục đã đầy tối đa!".to_string());
        }
        let cost = self.dungeon_key_shop_cost();
        if self.player.gold < cost {
            return Err(format!("Thiếu {} Vàng để mua Chìa Khóa", cost - self.player.gold));
        }
        self.player.gold -= cost;
        self.player.dungeon.dungeon_keys += 1;
        self.bump_revision();
        Ok("🔑 Đã mua +1 Chìa Khóa Hầm Ngục!".to_string())
    }

    /// Returns `(hp_mult, atk_mult, legendary_chance, mythic_chance, shard_min, shard_max)` for Dungeon Tier 1..=5.
    pub fn dungeon_tier_profile(tier: u8) -> (f32, f32, f32, f32, u32, u32) {
        match tier.clamp(1, 5) {
            1 => (2.5, 1.8, 0.015, 0.0, 0, 0),
            2 => (5.0, 2.8, 0.035, 0.0, 0, 0),
            3 => (10.0, 4.5, 0.070, 0.0, 0, 0),
            4 => (22.0, 7.5, 0.120, 0.0015, 1, 2),
            _ => (50.0, 12.0, 0.200, 0.0050, 3, 5),
        }
    }

    pub fn has_epic_plus10_gear(&self) -> bool {
        let count = self
            .player
            .equipment
            .iter()
            .filter(|item| {
                let is_epic_plus = self
                    .items_map
                    .get(&item.item_id)
                    .map(|d| {
                        matches!(
                            d.rarity,
                            ItemRarity::Epic | ItemRarity::Legendary | ItemRarity::Mythic
                        )
                    })
                    .unwrap_or(false);
                is_epic_plus && item.enhance_level >= 10
            })
            .count();
        count >= 4
    }

    pub fn validate_dungeon_tier_entry(&self, tier: u8) -> Result<(), String> {
        let t = tier.clamp(1, 5);
        let eff_lv = self.effective_progression_level();
        match t {
            1 => {
                if eff_lv < 20 {
                    return Err(format!(
                        "Hầm Ngục Tier I yêu cầu Lv.20+ (hiện tại Lv.{})!",
                        self.player.level
                    ));
                }
            }
            2 => {
                if eff_lv < 35 {
                    return Err(format!(
                        "Hầm Ngục Tier II yêu cầu Lv.35+ (hiện tại Lv.{})!",
                        self.player.level
                    ));
                }
            }
            3 => {
                if eff_lv < 50 {
                    return Err(format!(
                        "Hầm Ngục Tier III yêu cầu Lv.50+ (hiện tại Lv.{})!",
                        self.player.level
                    ));
                }
                if self.player.rebirth_count == 0 && !self.has_epic_plus10_gear() {
                    return Err(
                        "Tier III yêu cầu đã Trọng Sinh 1+ HOẶC mặc ít nhất 4 món Epic+ cường hóa +10!"
                            .to_string(),
                    );
                }
            }
            4 => {
                if self.player.rebirth_count < 1 || eff_lv < 65 {
                    return Err(
                        "Hầm Ngục Tier IV yêu cầu Trọng Sinh 1+ (cấp tiến trình 65+)!".to_string(),
                    );
                }
            }
            _ => {
                if self.player.rebirth_count < 2 || eff_lv < 80 {
                    return Err(
                        "Hầm Ngục Tier V (Địa Ngục) yêu cầu Trọng Sinh 2+ (cấp tiến trình 80+)!"
                            .to_string(),
                    );
                }
            }
        }
        Ok(())
    }

    pub fn enter_dungeon(&mut self, kind: DungeonKind, tier: u8) -> Result<String, String> {
        if self.active_dungeon.is_some() {
            return Err("Bạn đang ở trong một Hầm Ngục rồi!".to_string());
        }
        let tier = tier.clamp(1, 5);
        self.validate_dungeon_tier_entry(tier)?;

        if self.player.dungeon.dungeon_keys == 0 {
            return Err(
                "Hết Chìa Khóa Hầm Ngục! Chờ hồi (15 phút), hạ Boss hoặc mua trong Cửa Hàng."
                    .to_string(),
            );
        }
        self.player.dungeon.dungeon_keys -= 1;

        let tier_roman = match tier {
            1 => "I",
            2 => "II",
            3 => "III",
            4 => "IV",
            _ => "V (Địa Ngục)",
        };

        let (name, floor, total_waves, time_limit) = match kind {
            DungeonKind::EndlessTower => {
                let start_floor = (self.player.dungeon.highest_tower_floor + 1).max(1);
                (
                    format!("Tháp Vô Tận • Tier {tier_roman}"),
                    start_floor,
                    3,
                    None,
                )
            }
            DungeonKind::GoldVault => (
                format!("Kho Báu Cổ Đại • Tier {tier_roman}"),
                1,
                1,
                Some(GOLD_VAULT_DURATION_MS),
            ),
            DungeonKind::BossRush => (
                format!("Đấu Trường Boss • Tier {tier_roman}"),
                1,
                4,
                None,
            ),
        };

        let return_zone_id = self.active_zone_id.clone();
        self.active_dungeon = Some(ActiveDungeonState {
            kind,
            tier,
            name: name.clone(),
            floor,
            wave: 1,
            total_waves,
            time_remaining_ms: time_limit,
            enemies_killed: 0,
            gold_earned: 0,
            return_zone_id,
        });

        // Clear outdoor field & restore Hero cleanly at left entrance
        self.monsters.clear();
        self.summons.clear();
        self.loots.clear();
        self.ground_traps.clear();
        self.player.respawn_remaining_ms = 0;
        let max_hp = self.derived_stats().max_hp;
        self.player.current_hp = max_hp;
        self.player.x = 120.0;

        self.spawn_dungeon_wave();
        self.pending_events.push(CombatEvent::QuestBanner {
            x: self.player.x,
            label: format!("🏰 VÀO HẦM NGỤC: {}!", name.to_uppercase()),
            color: if tier >= 5 {
                "#ef4444".to_string()
            } else {
                "#c084fc".to_string()
            },
        });
        self.bump_revision();
        Ok(format!("Đã tiến vào {name}!"))
    }

    pub fn exit_dungeon(&mut self, banner_msg: Option<String>) {
        let Some(d) = self.active_dungeon.take() else {
            return;
        };
        self.active_zone_id = d.return_zone_id;
        self.monsters.clear();
        self.summons.clear();
        self.ground_traps.clear();
        self.player.x = 160.0;
        let max_hp = self.derived_stats().max_hp;
        if self.player.current_hp <= 0 {
            self.player.current_hp = max_hp;
        }
        self.spawn_monster();
        self.spawn_monster();
        if let Some(msg) = banner_msg {
            self.pending_events.push(CombatEvent::QuestBanner {
                x: self.player.x,
                label: msg,
                color: "#38bdf8".to_string(),
            });
        }
        self.bump_revision();
    }

    pub(crate) fn tick_dungeon(&mut self, dt_ms: u32) {
        let Some(ref mut d) = self.active_dungeon else {
            return;
        };
        let kind = d.kind;
        let tier = d.tier;

        // Handle timed dungeons (Gold Vault 60s countdown)
        if let Some(ref mut rem) = d.time_remaining_ms {
            if *rem > dt_ms {
                *rem -= dt_ms;
            } else {
                *rem = 0;
                let earned = d.gold_earned;
                let killed = d.enemies_killed;
                self.player.dungeon.total_clears += 1;
                let reward_note = self.grant_dungeon_completion_chest(tier, killed >= 6);
                self.exit_dungeon(Some(format!(
                    "💰 HẾT GIỜ KHO BÁU! Hạ {killed} mục tiêu • +{earned}🪙{reward_note}"
                )));
                return;
            }
        }

        // Keep Gold Vault densely packed with Treasure Goblins & Mimics!
        if kind == DungeonKind::GoldVault {
            if self.monsters.len() < 5 {
                if self.spawn_timer_ms > dt_ms {
                    self.spawn_timer_ms -= dt_ms;
                } else {
                    self.spawn_gold_vault_mob();
                    self.spawn_timer_ms = 1100;
                }
            }
            return;
        }

        // Wave-based Dungeons (Endless Tower & Boss Rush): advance when all monsters cleared
        if self.monsters.is_empty() {
            self.advance_dungeon_wave();
        }
    }

    fn apply_tier_modifiers_to_last_monster(&mut self, tier: u8, is_boss: bool) {
        let Some(m) = self.monsters.last_mut() else {
            return;
        };
        // Tier IV+ monsters carry TWO distinct Elite traits for real endgame pressure!
        if tier >= 4 {
            let all = [
                EliteTrait::Armored,
                EliteTrait::Enraged,
                EliteTrait::Vampiric,
                EliteTrait::Swift,
            ];
            let mut rng = rand::thread_rng();
            let first = m
                .elite_trait
                .unwrap_or_else(|| all[rng.gen_range(0..all.len())]);
            let second_pool: Vec<EliteTrait> =
                all.iter().copied().filter(|&t| t != first).collect();
            let second = second_pool[rng.gen_range(0..second_pool.len())];
            m.is_elite = m.is_elite || !m.is_boss;
            m.elite_trait = Some(first);
            m.secondary_trait = Some(second);
            match second {
                EliteTrait::Armored => m.def = ((m.def as f32) * 1.45).round() as i32,
                EliteTrait::Enraged => m.atk = ((m.atk as f32) * 1.25).round() as i32,
                EliteTrait::Swift => m.move_speed *= 1.25,
                EliteTrait::Vampiric => {}
            }
        }
        // Tier V (Địa Ngục) Bosses unlock 3-Phase Hellfire mechanics
        if tier >= 5 && is_boss {
            m.is_tier5_boss = true;
        }
    }

    fn spawn_gold_vault_mob(&mut self) {
        let tier = self.active_dungeon.as_ref().map(|d| d.tier).unwrap_or(1);
        let (hp_m, atk_m, _, _, _, _) = Self::dungeon_tier_profile(tier);
        let mut rng = rand::thread_rng();
        let def_id = if rng.gen::<f32>() < 0.55 {
            "treasure_goblin"
        } else {
            "chest_mimic"
        };
        let Some(mut def) = self.monsters_map.get(def_id).cloned() else {
            return;
        };
        let lv = self.effective_progression_level().max(20);
        def.level = lv;
        def.max_hp = ((def.max_hp as f32) * (1.0 + (lv as f32 - 1.0) * 0.14) * hp_m).round() as i32;
        def.atk = ((def.atk as f32) * (1.0 + (lv as f32 - 1.0) * 0.10) * atk_m).round() as i32;
        def.def = ((def.def as f32) * (1.0 + (lv as f32 - 1.0) * 0.12) * (1.0 + (tier as f32 - 1.0) * 0.35))
            .round() as i32;
        let gold_tier_mult = 1.0 + (tier as f32 - 1.0) * 0.65;
        def.gold_min =
            (def.gold_min as f32 * (1.0 + (lv as f32) * 0.16) * gold_tier_mult).round() as u64;
        def.gold_max =
            (def.gold_max as f32 * (1.0 + (lv as f32) * 0.16) * gold_tier_mult).round() as u64;
        self.spawn_monster_from_def(def, tier >= 4, false, None);
        self.apply_tier_modifiers_to_last_monster(tier, false);
    }

    fn spawn_dungeon_wave(&mut self) {
        let Some(d) = self.active_dungeon.clone() else {
            return;
        };
        let (hp_m, atk_m, _, _, _, _) = Self::dungeon_tier_profile(d.tier);
        let def_m = 1.0 + (d.tier.saturating_sub(1) as f32) * 0.45;
        match d.kind {
            DungeonKind::GoldVault => {
                for _ in 0..4 {
                    self.spawn_gold_vault_mob();
                }
            }
            DungeonKind::EndlessTower => {
                let floor = d.floor.max(1);
                let scale_mult = 1.0 + ((floor - 1) as f32) * 0.28;
                let normal_pool: Vec<MonsterDef> = self
                    .catalog
                    .monsters
                    .iter()
                    .filter(|m| !m.is_boss && m.behavior != MonsterBehavior::Treasure)
                    .cloned()
                    .collect();
                let boss_pool: Vec<MonsterDef> = self
                    .catalog
                    .monsters
                    .iter()
                    .filter(|m| m.is_boss)
                    .cloned()
                    .collect();

                if d.wave < d.total_waves {
                    let count = if d.wave == 1 { 3 } else { 4 };
                    for i in 0..count {
                        if normal_pool.is_empty() {
                            break;
                        }
                        let idx = ((floor as usize * 3 + i + d.wave as usize) % normal_pool.len())
                            .min(normal_pool.len() - 1);
                        let mut def = normal_pool[idx].clone();
                        def.level = 15 + floor * 2 + (d.tier as u32) * 10;
                        def.max_hp = ((85.0 * scale_mult * hp_m) as i32).max(120);
                        def.atk = ((12.0 * scale_mult * atk_m) as i32).max(12);
                        def.def = ((4.0 * scale_mult * def_m) as i32).max(4);
                        let is_elite = (d.wave == 2 && i == 0) || d.tier >= 4;
                        self.spawn_monster_from_def(def, is_elite, false, None);
                        self.apply_tier_modifiers_to_last_monster(d.tier, false);
                    }
                } else if !boss_pool.is_empty() {
                    let idx = ((floor - 1) as usize) % boss_pool.len();
                    let mut boss = boss_pool[idx].clone();
                    boss.name = format!("{} [Tầng {} • T{}]", boss.name, floor, d.tier);
                    boss.level = 20 + floor * 3 + (d.tier as u32) * 12;
                    boss.max_hp = ((240.0 * scale_mult * hp_m * self.coop_party_scale.max(1.0)) as i32).max(380);
                    boss.atk = ((16.0 * scale_mult * atk_m) as i32).max(18);
                    boss.def = ((7.0 * scale_mult * def_m) as i32).max(8);
                    self.spawn_monster_from_def(boss, false, false, None);
                    self.apply_tier_modifiers_to_last_monster(d.tier, true);
                }
            }
            DungeonKind::BossRush => {
                let rush_ids = [
                    "slime_king",
                    "crystal_dragon",
                    "leviathan",
                    "magma_overlord",
                ];
                let idx = ((d.wave.saturating_sub(1)) as usize).min(rush_ids.len() - 1);
                if let Some(mut boss) = self.monsters_map.get(rush_ids[idx]).cloned() {
                    let lv = self.effective_progression_level().max(20);
                    let wave_mult = 0.72 + (d.wave as f32) * 0.22;
                    boss.name = format!("{} [T{}]", boss.name, d.tier);
                    boss.level = lv + d.wave * 2;
                    boss.max_hp = ((190.0
                        * (1.0 + lv as f32 * 0.16)
                        * wave_mult
                        * hp_m
                        * self.coop_party_scale.max(1.0)) as i32)
                        .max(450);
                    boss.atk =
                        ((14.0 * (1.0 + lv as f32 * 0.14) * wave_mult * atk_m) as i32).max(20);
                    boss.def =
                        ((6.0 * (1.0 + lv as f32 * 0.12) * wave_mult * def_m) as i32).max(8);
                    self.spawn_monster_from_def(boss, false, false, None);
                    self.apply_tier_modifiers_to_last_monster(d.tier, true);
                }
            }
        }
    }

    pub fn enter_coop_dungeon(
        &mut self,
        kind: DungeonKind,
        tier: u8,
        party_size: usize,
    ) -> Result<String, String> {
        let clamped_party = party_size.clamp(1, 4);
        self.coop_party_scale = 1.0 + 0.70 * ((clamped_party.saturating_sub(1)) as f32);
        // Co-op host/members share entry without double-blocking keys if already in party
        let had_zero_keys = self.player.dungeon.dungeon_keys == 0;
        if had_zero_keys {
            self.player.dungeon.dungeon_keys = 1;
        }
        let res = self.enter_dungeon(kind, tier);
        if res.is_err() && had_zero_keys {
            self.player.dungeon.dungeon_keys = 0;
            self.coop_party_scale = 1.0;
        }
        res
    }

    fn advance_dungeon_wave(&mut self) {
        let Some(mut d) = self.active_dungeon.clone() else {
            return;
        };

        if d.wave < d.total_waves {
            d.wave += 1;
            self.active_dungeon = Some(d.clone());
            self.pending_events.push(CombatEvent::QuestBanner {
                x: self.player.x,
                label: format!("⚔ {} — ĐỢT {}/{}", d.name.to_uppercase(), d.wave, d.total_waves),
                color: "#38bdf8".to_string(),
            });
            self.spawn_dungeon_wave();
            self.bump_revision();
            return;
        }

        // Cleared all waves of current floor/dungeon!
        let tier = d.tier;
        if tier >= 5 {
            self.player.tier5_clears = self.player.tier5_clears.saturating_add(1);
        }
        let tier_gold_mult = 1.0 + (tier.saturating_sub(1) as f32) * 0.75;
        match d.kind {
            DungeonKind::EndlessTower => {
                let cleared_floor = d.floor;
                if cleared_floor > self.player.dungeon.highest_tower_floor {
                    self.player.dungeon.highest_tower_floor = cleared_floor;
                }
                self.player.dungeon.total_clears += 1;
                let bonus_gold =
                    ((180 * (cleared_floor as u64) + 80) as f32 * tier_gold_mult).round() as u64;
                let bonus_exp =
                    ((220 * (cleared_floor as u64) + 100) as f32 * tier_gold_mult).round() as u64;
                self.player.gold = self.player.gold.saturating_add(bonus_gold);
                self.grant_exp(bonus_exp);

                // Heal 35% HP between tower floors & roll Dungeon Tier completion chest!
                let max_hp = self.derived_stats().max_hp;
                self.player.current_hp =
                    (self.player.current_hp + (max_hp as f32 * 0.35).round() as i32).min(max_hp);
                let chest_note = self.grant_dungeon_completion_chest(tier, true);

                d.floor += 1;
                d.wave = 1;
                d.gold_earned = d.gold_earned.saturating_add(bonus_gold);
                self.active_dungeon = Some(d.clone());
                self.pending_events.push(CombatEvent::QuestBanner {
                    x: self.player.x,
                    label: format!(
                        "🏆 VƯỢT TẦNG {cleared_floor}! (+{bonus_gold}🪙{chest_note}) → TẦNG {}",
                        d.floor
                    ),
                    color: "#facc15".to_string(),
                });
                self.check_and_unlock_titles();
                self.spawn_dungeon_wave();
                self.bump_revision();
            }
            DungeonKind::BossRush => {
                self.player.dungeon.total_clears += 1;
                let bonus_gold = ((650 + (self.player.level as u64) * 95) as f32 * tier_gold_mult)
                    .round() as u64;
                let bonus_exp = ((800 + (self.player.level as u64) * 120) as f32 * tier_gold_mult)
                    .round() as u64;
                self.player.gold = self.player.gold.saturating_add(bonus_gold);
                self.grant_exp(bonus_exp);
                let chest_note = self.grant_dungeon_completion_chest(tier, true);
                self.coop_party_scale = 1.0;
                self.check_and_unlock_titles();
                self.exit_dungeon(Some(format!(
                    "👑 CHINH PHỤC ĐẤU TRƯỜNG BOSS T{tier}! (+{bonus_gold}🪙{chest_note})"
                )));
            }
            DungeonKind::GoldVault => {
                self.coop_party_scale = 1.0;
                self.check_and_unlock_titles();
                self.exit_dungeon(Some("💰 Hoàn tất Kho Báu Cổ Đại!".to_string()));
            }
        }
    }

    /// V6.0 Exclusive Legendary / Mythic & Relic Shard reward roller for Dungeon completion chests & Final Bosses.
    pub(crate) fn roll_dungeon_tier_rarity(tier: u8, mf_bonus: f32) -> ItemRarity {
        let (_, _, leg_base, myth_base, _, _) = Self::dungeon_tier_profile(tier);
        let mf_mult = 1.0 + (mf_bonus * 0.25).min(0.45);
        let myth_chance = myth_base * mf_mult;
        let leg_chance = leg_base * mf_mult;
        let epic_chance = (0.30 + (tier as f32) * 0.08).min(0.62);

        let roll: f32 = rand::thread_rng().gen();
        if myth_chance > 0.0 && roll < myth_chance {
            ItemRarity::Mythic
        } else if roll < myth_chance + leg_chance {
            ItemRarity::Legendary
        } else if roll < myth_chance + leg_chance + epic_chance {
            ItemRarity::Epic
        } else {
            ItemRarity::Rare
        }
    }

    pub(crate) fn grant_dungeon_completion_chest(
        &mut self,
        tier: u8,
        roll_gear: bool,
    ) -> String {
        let mut parts: Vec<String> = Vec::new();
        let (_, _, _, _, s_min, s_max) = Self::dungeon_tier_profile(tier);
        if s_max > 0 {
            let shards = rand::thread_rng().gen_range(s_min..=s_max);
            self.player.relic_shards = self.player.relic_shards.saturating_add(shards);
            parts.push(format!("+{shards}🔮"));
        }

        // V7.0: Dungeon clears always drop an Elemental Gem (higher Tiers drop higher grades)
        let max_gem_grade = ((tier + 1) / 2).clamp(1, 3);
        let (gk, gg) = self.drop_random_gem(max_gem_grade);
        parts.push(format!("+💎{} Lv.{gg}", gk.label()));

        if roll_gear {
            let mf = self.derived_stats().magic_find;
            let rarity = Self::roll_dungeon_tier_rarity(tier, mf);
            if let Some(item_id) = self.pick_item_id_for_rarity_with_context(rarity, true) {
                let item = self.create_inventory_item(&item_id);
                let (name, actual_rarity) = self
                    .items_map
                    .get(&item_id)
                    .map(|d| (d.name.clone(), d.rarity))
                    .unwrap_or_else(|| (item_id.clone(), rarity));
                let mut label = name;
                self.add_item_or_salvage(item, &mut label);
                let tag = match actual_rarity {
                    ItemRarity::Mythic => "🔴THẦN THOẠI ",
                    ItemRarity::Legendary => "🟠HUYỀN THOẠI ",
                    ItemRarity::Epic => "🟣",
                    _ => "🔵",
                };
                parts.push(format!("{tag}{label}"));
            }
        }

        self.check_and_unlock_titles();

        if parts.is_empty() {
            String::new()
        } else {
            format!(" • {}", parts.join(" "))
        }
    }
}
