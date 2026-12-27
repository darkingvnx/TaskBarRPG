use super::*;

impl GameEngine {
    // ========================================================================
    // Main Simulation Tick (30Hz)
    // ========================================================================

    pub fn tick(&mut self, dt_ms: u32) {
        if self.paused {
            return;
        }
        let dt_sec = dt_ms as f32 / 1000.0;

        self.hero_attack_cd_ms = self.hero_attack_cd_ms.saturating_sub(dt_ms);
        self.hero_attack_anim_ms = self.hero_attack_anim_ms.saturating_sub(dt_ms);
        self.hero_hit_flash_ms = self.hero_hit_flash_ms.saturating_sub(dt_ms);
        self.in_combat_ms = self.in_combat_ms.saturating_sub(dt_ms);
        self.skill_gcd_ms = self.skill_gcd_ms.saturating_sub(dt_ms);
        self.player.buff_remaining_ms = self.player.buff_remaining_ms.saturating_sub(dt_ms);
        self.player.consumables.potion_cooldown_ms = self
            .player
            .consumables
            .potion_cooldown_ms
            .saturating_sub(dt_ms);
        self.player.consumables.atk_buff_remaining_ms = self
            .player
            .consumables
            .atk_buff_remaining_ms
            .saturating_sub(dt_ms);
        self.player.consumables.luck_buff_remaining_ms = self
            .player
            .consumables
            .luck_buff_remaining_ms
            .saturating_sub(dt_ms);
        self.player.ultimate_cooldown_ms =
            self.player.ultimate_cooldown_ms.saturating_sub(dt_ms);
        self.player.undying_cooldown_ms = self.player.undying_cooldown_ms.saturating_sub(dt_ms);
        self.player.undying_active_ms = self.player.undying_active_ms.saturating_sub(dt_ms);

        for cd in self.skill_cooldowns.values_mut() {
            *cd = cd.saturating_sub(dt_ms);
        }

        // Shop 10-minute auto-refresh timer
        if self.shop_refresh_remaining_ms > dt_ms {
            self.shop_refresh_remaining_ms -= dt_ms;
        } else {
            self.roll_shop_offers();
        }

        // Real-time Threat Level timer (+1 every 5 minutes, max 10)
        if self.threat_level < MAX_THREAT_LEVEL {
            if self.threat_timer_ms > dt_ms {
                self.threat_timer_ms -= dt_ms;
            } else {
                self.threat_level = (self.threat_level + 1).min(MAX_THREAT_LEVEL);
                self.threat_timer_ms = THREAT_STEP_INTERVAL_MS;
            }
        } else {
            self.threat_timer_ms = 0;
        }

        // V5.0 Dungeon Key auto-regeneration (+1 key every 15 minutes)
        self.tick_dungeon_key_regen(dt_ms);
        // V7.0 Pomodoro Focus Raid countdown & auto Treasure Chest reward
        self.tick_pomodoro(dt_ms);

        // World Boss 15-minute auto-spawn timer (paused inside instanced Dungeons)
        if self.active_dungeon.is_none() {
            let has_boss = self.monsters.iter().any(|m| m.is_boss);
            if !has_boss {
                if self.boss_spawn_remaining_ms > dt_ms {
                    self.boss_spawn_remaining_ms -= dt_ms;
                } else {
                    let _ = self.summon_world_boss();
                }
            }
        }

        // Handle Hero 5-second Death / Respawn countdown
        if self.player.respawn_remaining_ms > 0 {
            self.player.respawn_remaining_ms =
                self.player.respawn_remaining_ms.saturating_sub(dt_ms);
            self.player.anim_state = HeroAnimState::Idle;
            if self.player.respawn_remaining_ms == 0 {
                let stats = self.derived_stats();
                self.player.current_hp = stats.max_hp;
                self.player.x = 140.0;
                self.in_combat_ms = 0;
                // Push monsters back so hero spawns in a safe pocket
                let max_x = (self.playfield_width - 48.0).max(200.0);
                for m in &mut self.monsters {
                    if (m.x - self.player.x).abs() < 150.0 {
                        m.x = (self.player.x + 220.0).min(max_x);
                    }
                }
                self.pending_events
                    .push(CombatEvent::HeroRespawned { x: self.player.x });
            }
            self.tick_loot_auto_pickup(dt_ms);
            return;
        }

        // 0. Auto-drink HP Potion when Hero drops below 35% HP (10s cooldown)
        self.try_auto_drink_potion();

        // 1. Spawn outdoor monsters OR tick active Instanced Dungeon
        if self.active_dungeon.is_some() {
            self.tick_dungeon(dt_ms);
        } else {
            self.tick_spawner(dt_ms);
        }

        // 2. Hero combat & skill rotation
        self.tick_hero(dt_sec);

        // 2b. V7.0 Companion Pet movement, auto-loot magnet & 8s support skill
        let pet_stats = self.derived_stats();
        self.tick_pet(dt_ms, &pet_stats);

        // 3. Autonomous Summoner minions
        self.tick_summons(dt_ms, dt_sec);

        // 4. Monster AI (melee, ranged, flying, splitter, treasure goblin, elite, boss, casting)
        self.tick_monsters(dt_ms, dt_sec);

        // 4b. Active ground traps DoT
        self.tick_ground_traps(dt_ms);

        // 4c. Biome Environmental Burn (e.g., Golden Desert / Volcanic Citadel heat, mitigated by Fire Resist)
        if self.active_dungeon.is_none() && self.in_combat_ms > 0 {
            self.biome_burn_accum_ms += dt_ms;
            if self.biome_burn_accum_ms >= 3000 {
                self.biome_burn_accum_ms = 0;
                if let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() {
                    if zone.biome_effect.burn_hp_pct > 0.0 {
                        let stats = self.derived_stats();
                        let res = zone
                            .biome_effect
                            .resist_element
                            .and_then(|el| stats.element_resists.get(el.as_str()).copied())
                            .unwrap_or(0.0);
                        let raw_burn = (stats.max_hp as f32)
                            * zone.biome_effect.burn_hp_pct
                            * (1.0 - res).max(0.15);
                        let burn_dmg = raw_burn.round().max(1.0) as i32;
                        self.player.current_hp = (self.player.current_hp - burn_dmg).max(1);
                        self.pending_events.push(CombatEvent::Damage {
                            target_uid: None,
                            x: self.player.x,
                            amount: burn_dmg,
                            is_crit: false,
                            is_player_hit: true,
                            from_click: false,
                        });
                    }
                }
            }
        }

        // 5. Loot auto-pickup
        self.tick_loot_auto_pickup(dt_ms);

        // 6. Rebalanced HP Regen: very slow in combat so players must gear up, faster out of combat
        self.hero_regen_accum_ms += dt_ms;
        if self.hero_regen_accum_ms >= 2000 {
            self.hero_regen_accum_ms = 0;
            let max_hp = self.derived_stats().max_hp;
            if self.player.current_hp < max_hp {
                let mut regen = if self.in_combat_ms > 0 {
                    ((max_hp as f32) * 0.008).round().max(1.0) as i32
                } else {
                    ((max_hp as f32) * 0.06).round().max(3.0) as i32
                };
                // Spirit Master passive: +2.5% Max HP/sec (+5% per 2s) while summons are active
                if self.player.advanced_class.as_deref() == Some("spirit_master")
                    && !self.summons.is_empty()
                {
                    regen += ((max_hp as f32) * 0.05).round().max(4.0) as i32;
                }
                self.player.current_hp = (self.player.current_hp + regen).min(max_hp);
            }
        }
    }

    fn try_auto_drink_potion(&mut self) {
        if self.player.respawn_remaining_ms > 0 || self.player.consumables.potion_cooldown_ms > 0 {
            return;
        }
        let max_hp = self.derived_stats().max_hp;
        if max_hp <= 0 || self.player.current_hp * 100 >= max_hp * 35 {
            return;
        }
        let use_large = if self.player.current_hp * 100 <= max_hp * 20 {
            self.player.consumables.large_potions > 0
        } else {
            self.player.consumables.small_potions == 0 && self.player.consumables.large_potions > 0
        };

        if use_large && self.player.consumables.large_potions > 0 {
            self.player.consumables.large_potions -= 1;
            self.player.consumables.potion_cooldown_ms = AUTO_POTION_COOLDOWN_MS;
            let heal = ((max_hp as f32) * 0.75).round().max(45.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(max_hp);
            self.bump_revision();
            self.pending_events.push(CombatEvent::AutoPotion {
                heal,
                x: self.player.x,
                label: format!("🧪 Tự uống Bình Lớn (+{heal} HP)"),
            });
        } else if self.player.consumables.small_potions > 0 {
            self.player.consumables.small_potions -= 1;
            self.player.consumables.potion_cooldown_ms = AUTO_POTION_COOLDOWN_MS;
            let heal = ((max_hp as f32) * 0.40).round().max(25.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(max_hp);
            self.bump_revision();
            self.pending_events.push(CombatEvent::AutoPotion {
                heal,
                x: self.player.x,
                label: format!("🧪 Tự uống Bình Nhỏ (+{heal} HP)"),
            });
        }
    }

    fn tick_spawner(&mut self, dt_ms: u32) {
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return;
        };
        let non_boss_count = self.monsters.iter().filter(|m| !m.is_boss).count();
        if non_boss_count >= zone.max_monsters {
            self.spawn_timer_ms = zone.spawn_interval_ms;
            return;
        }
        if self.spawn_timer_ms > dt_ms {
            self.spawn_timer_ms -= dt_ms;
        } else {
            self.spawn_monster();
            self.spawn_timer_ms = zone.spawn_interval_ms;
        }
    }

    fn time_phase_monster_mult(&self) -> f32 {
        match Self::current_time_phase().id.as_str() {
            "elite_wave" => 1.25,
            "blood_moon" => 1.50,
            _ => 1.0,
        }
    }

    pub(crate) fn spawn_monster(&mut self) {
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return;
        };
        let non_boss_count = self.monsters.iter().filter(|m| !m.is_boss).count();
        if non_boss_count >= zone.max_monsters || zone.monster_ids.is_empty() {
            return;
        }

        let phase = Self::current_time_phase();
        let mut rng = rand::thread_rng();

        // Roll Treasure Goblin spawn (base 3%, x3 = 9% during 12:00-13:59 Treasure Hunt!)
        let goblin_chance = if phase.id == "treasure_hunt" {
            0.09
        } else {
            0.03
        };
        let has_goblin = self
            .monsters
            .iter()
            .any(|m| m.behavior == MonsterBehavior::Treasure);

        if !has_goblin && rng.gen::<f32>() < goblin_chance {
            if let Some(gob) = self.monsters_map.get("treasure_goblin").cloned() {
                self.spawn_monster_from_def(gob, false, false, None);
                return;
            }
        }

        let candidates: Vec<&MonsterDef> = zone
            .monster_ids
            .iter()
            .filter_map(|id| self.monsters_map.get(id))
            .collect();
        if candidates.is_empty() {
            return;
        }

        let total_weight: u32 = candidates.iter().map(|m| m.spawn_weight.max(1)).sum();
        let mut roll = rng.gen_range(0..total_weight);
        let mut chosen = candidates[0].clone();
        for c in candidates {
            let w = c.spawn_weight.max(1);
            if roll < w {
                chosen = c.clone();
                break;
            }
            roll -= w;
        }

        // 15% Elite chance (x2 = 30% during 14:00-17:59 Elite Wave)
        let elite_chance = if phase.id == "elite_wave" { 0.30 } else { 0.15 };
        let is_elite = !chosen.is_boss && rng.gen::<f32>() < elite_chance;
        self.spawn_monster_from_def(chosen, is_elite, false, None);
    }

    pub fn summon_world_boss(&mut self) -> Result<(), String> {
        if self.monsters.iter().any(|m| m.is_boss) {
            return Err("Boss Thế Giới đang hiện diện trên Taskbar!".to_string());
        }
        let Some(zone) = self.zones_map.get(&self.active_zone_id).cloned() else {
            return Err("Không tìm thấy khu vực hiện tại".to_string());
        };
        let Some(boss_def) = self.monsters_map.get(&zone.boss_id).cloned() else {
            return Err("Không tìm thấy dữ liệu Boss cho khu vực này".to_string());
        };
        let boss_name = boss_def.name.clone();
        let spawn_x = self.spawn_monster_from_def(boss_def, false, false, None);
        self.boss_spawn_remaining_ms = BOSS_SPAWN_INTERVAL_MS;
        self.pending_events.push(CombatEvent::BossSpawned {
            name: boss_name,
            x: spawn_x,
        });
        Ok(())
    }

    pub(crate) fn spawn_monster_from_def(
        &mut self,
        def: MonsterDef,
        is_elite: bool,
        is_mini_split: bool,
        forced_x: Option<f32>,
    ) -> f32 {
        let mut rng = rand::thread_rng();
        let min_x = 64.0_f32;
        let max_x = (self.playfield_width - 64.0).max(220.0);

        let spawn_x = forced_x.unwrap_or_else(|| {
            let mut sx = rng.gen_range(min_x..=max_x);
            if (sx - self.player.x).abs() < 160.0 {
                if self.player.x < self.playfield_width * 0.5 {
                    sx = (self.player.x + rng.gen_range(180.0..320.0)).min(max_x);
                } else {
                    sx = (self.player.x - rng.gen_range(180.0..320.0)).max(min_x);
                }
            }
            sx
        });

        let threat_hp = 1.0 + 0.15 * (self.threat_level as f32);
        let threat_atk = 1.0 + 0.12 * (self.threat_level as f32);
        let phase_mult = self.time_phase_monster_mult();

        let (biome_atk_mult, biome_def_mult) = if self.active_dungeon.is_none() {
            self.zones_map
                .get(&self.active_zone_id)
                .map(|z| {
                    (
                        1.0 + z.biome_effect.monster_atk_bonus.max(0.0),
                        1.0 + z.biome_effect.monster_def_bonus.max(0.0),
                    )
                })
                .unwrap_or((1.0, 1.0))
        } else {
            (1.0, 1.0)
        };

        let mut hp = ((def.max_hp as f32) * threat_hp * phase_mult).round() as i32;
        let mut atk = ((def.atk as f32) * threat_atk * phase_mult * biome_atk_mult).round() as i32;
        let mut mdef = ((def.def as f32) * biome_def_mult).round() as i32;
        let mut speed = def.move_speed;
        let mut cd = def.attack_cooldown_ms;
        let mut scale = def.scale;
        let mut name = def.name.clone();
        let mut trait_opt = None;

        // v3.4 World Boss Power Buff: 3.5x Base HP, 2.0x Base ATK, fortified DEF!
        if def.is_boss {
            hp = ((hp as f32) * 3.5).round() as i32;
            atk = ((atk as f32) * 2.0).round() as i32;
            mdef = ((mdef as f32) * 1.65).round() as i32 + 12;
        }

        // Scale Treasure Goblin HP modestly with current zone level so it takes real hits to kill
        if def.behavior == MonsterBehavior::Treasure {
            let zone_lvl = self
                .zones_map
                .get(&self.active_zone_id)
                .map(|z| z.recommended_level)
                .unwrap_or(1);
            hp = ((def.max_hp as f32) * (1.0 + (zone_lvl as f32) * 0.45) * threat_hp).round() as i32;
        }

        if is_elite {
            scale *= 1.3;
            hp = ((hp as f32) * 1.55).round() as i32;
            atk = ((atk as f32) * 1.35).round() as i32;
            let traits = [
                EliteTrait::Armored,
                EliteTrait::Enraged,
                EliteTrait::Vampiric,
                EliteTrait::Swift,
            ];
            let tr = traits[rng.gen_range(0..traits.len())];
            trait_opt = Some(tr);
            let prefix = match tr {
                EliteTrait::Armored => {
                    hp = ((hp as f32) * 1.25).round() as i32;
                    mdef = ((mdef as f32) * 1.65).round() as i32 + 4;
                    "[Giáp Sắt]"
                }
                EliteTrait::Enraged => {
                    atk = ((atk as f32) * 1.45).round() as i32;
                    "[Cuồng Nộ]"
                }
                EliteTrait::Vampiric => "[Hút Máu]",
                EliteTrait::Swift => {
                    speed *= 1.45;
                    cd = ((cd as f32) * 0.72).round().max(520.0) as u32;
                    "[Thần Tốc]"
                }
            };
            name = format!("★ {prefix} {}", def.name);
        } else if is_mini_split {
            scale *= 0.72;
            hp = ((hp as f32) * 0.36).round().max(15.0) as i32;
            atk = ((atk as f32) * 0.65).round().max(3.0) as i32;
            speed *= 1.2;
            name = format!("{} (Nhỏ)", def.name);
        }

        let y_offset = if def.behavior == MonsterBehavior::Flying {
            18.0
        } else {
            0.0
        };
        let escape_remaining_ms = if def.behavior == MonsterBehavior::Treasure {
            Some(TREASURE_GOBLIN_ESCAPE_MS)
        } else {
            None
        };

        let uid = self.alloc_uid();
        let facing = if spawn_x >= self.player.x {
            Facing::Left
        } else {
            Facing::Right
        };

        let assigned_skills = self.assign_monster_skills(&def, is_elite, is_mini_split, trait_opt);
        let init_skill_cd = if def.is_boss {
            rng.gen_range(2600..=3800)
        } else if is_elite {
            rng.gen_range(3400..=5000)
        } else {
            rng.gen_range(5200..=8000)
        };

        self.monsters.push(MonsterInstance {
            uid,
            def_id: def.id,
            name,
            sprite_key: def.sprite_key,
            element: def.element,
            behavior: def.behavior,
            tint: def.tint,
            scale,
            y_offset,
            level: def.level,
            x: spawn_x,
            facing,
            hp: hp.max(10),
            max_hp: hp.max(10),
            shield_hp: 0,
            max_shield_hp: 0,
            atk: atk.max(1),
            def: mdef,
            move_speed: speed,
            attack_range: def.attack_range,
            attack_cooldown_ms: cd,
            cooldown_remaining_ms: cd / 2,
            hit_flash_ms: 0,
            state: if def.behavior == MonsterBehavior::Treasure {
                MonsterState::Flee
            } else {
                MonsterState::Chase
            },
            is_boss: def.is_boss,
            boss_phase: 0,
            boss_enraged: false,
            is_tier5_boss: false,
            is_elite,
            elite_trait: trait_opt,
            secondary_trait: None,
            escape_remaining_ms,
            is_mini_split,
            skills: assigned_skills,
            skill_cooldown_ms: init_skill_cd,
            casting_skill_id: None,
            casting_skill_name: None,
            casting_skill_kind: None,
            casting_color: None,
            casting_remaining_ms: 0,
            casting_total_ms: 0,
            casting_target_x: spawn_x,
            slow_ms: 0,
            poison_ms: 0,
            poison_dps: 0,
            poison_accum_ms: 0,
            bleed_ms: 0,
            bleed_stacks: 0,
            bleed_dps: 0,
            bleed_accum_ms: 0,
            armor_break_ms: 0,
        });

        spawn_x
    }

    /// Assigns tiered monster skills from `monster_skills.json`:
    /// - World Boss: 10 random skills (prioritizing biome element + guaranteed `boss_ultimate`)
    /// - Elite: 3-4 skills (biome element + EliteTrait affinity)
    /// - Normal: 1-2 skills (lightweight signature biome skill)
    pub(crate) fn assign_monster_skills(
        &self,
        def: &MonsterDef,
        is_elite: bool,
        is_mini_split: bool,
        trait_opt: Option<EliteTrait>,
    ) -> Vec<String> {
        if def.behavior == MonsterBehavior::Treasure || self.catalog.monster_skills.is_empty() {
            return Vec::new();
        }
        let mut rng = rand::thread_rng();
        let mut chosen: Vec<String> = Vec::new();
        let mut used: HashSet<String> = HashSet::new();

        let push_unique = |id: &str, out: &mut Vec<String>, set: &mut HashSet<String>| {
            if set.insert(id.to_string()) {
                out.push(id.to_string());
            }
        };

        let trait_str = trait_opt.map(|t| match t {
            EliteTrait::Armored => "armored",
            EliteTrait::Enraged => "enraged",
            EliteTrait::Vampiric => "vampiric",
            EliteTrait::Swift => "swift",
        });

        if def.is_boss {
            // 1. Guarantee 1 matching-element Boss Ultimate (or any Boss Ultimate)
            let mut ults: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| s.kind == MonsterSkillKind::BossUltimate && s.element == def.element)
                .collect();
            if ults.is_empty() {
                ults = self
                    .catalog
                    .monster_skills
                    .iter()
                    .filter(|s| s.kind == MonsterSkillKind::BossUltimate)
                    .collect();
            }
            if !ults.is_empty() {
                let pick = ults[rng.gen_range(0..ults.len())];
                push_unique(&pick.id, &mut chosen, &mut used);
            }

            // 2. Prioritize matching biome element skills
            let mut same_elem: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && s.element == def.element)
                .collect();
            while !same_elem.is_empty() && chosen.len() < 10 {
                let idx = rng.gen_range(0..same_elem.len());
                let sk = same_elem.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }

            // 3. Fill remaining slots up to 10 from the wider non-boss_only skill pool
            let mut others: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && !used.contains(&s.id))
                .collect();
            while !others.is_empty() && chosen.len() < 10 {
                let idx = rng.gen_range(0..others.len());
                let sk = others.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }
        } else if is_elite {
            let target_count = rng.gen_range(3..=4);

            // 1 biome-element skill first
            let elem_pool: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && s.element == def.element)
                .collect();
            if !elem_pool.is_empty() {
                let sk = elem_pool[rng.gen_range(0..elem_pool.len())];
                push_unique(&sk.id, &mut chosen, &mut used);
            }

            // 2-3 skills matching Elite trait affinity
            if let Some(t_name) = trait_str {
                let mut trait_pool: Vec<&MonsterSkillDef> = self
                    .catalog
                    .monster_skills
                    .iter()
                    .filter(|s| {
                        !s.boss_only
                            && !used.contains(&s.id)
                            && s.trait_affinity.as_deref() == Some(t_name)
                    })
                    .collect();
                while !trait_pool.is_empty() && chosen.len() < target_count {
                    let idx = rng.gen_range(0..trait_pool.len());
                    let sk = trait_pool.swap_remove(idx);
                    push_unique(&sk.id, &mut chosen, &mut used);
                }
            }

            // Fallback fill from element / general pool
            let mut fallback: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| !s.boss_only && !used.contains(&s.id))
                .collect();
            while !fallback.is_empty() && chosen.len() < target_count {
                let idx = rng.gen_range(0..fallback.len());
                let sk = fallback.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }
        } else {
            // Normal monster: 1-2 lightweight biome skills (mini-split gets 1)
            let target_count = if is_mini_split { 1 } else { rng.gen_range(1..=2) };
            let mut pool: Vec<&MonsterSkillDef> = self
                .catalog
                .monster_skills
                .iter()
                .filter(|s| {
                    !s.boss_only
                        && s.element == def.element
                        && !matches!(s.kind, MonsterSkillKind::Summon | MonsterSkillKind::BossUltimate)
                })
                .collect();
            if pool.is_empty() {
                pool = self
                    .catalog
                    .monster_skills
                    .iter()
                    .filter(|s| {
                        !s.boss_only
                            && !matches!(s.kind, MonsterSkillKind::Summon | MonsterSkillKind::BossUltimate)
                    })
                    .collect();
            }
            while !pool.is_empty() && chosen.len() < target_count {
                let idx = rng.gen_range(0..pool.len());
                let sk = pool.swap_remove(idx);
                push_unique(&sk.id, &mut chosen, &mut used);
            }
        }

        chosen
    }

    fn tick_hero(&mut self, dt_sec: f32) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let stats = self.derived_stats();
        let move_speed = BASE_HERO_MOVE_SPEED * stats.speed;

        // Prioritize Treasure Goblin if nearby so hero actively chases it, otherwise closest monster
        let target_idx = self
            .monsters
            .iter()
            .enumerate()
            .min_by(|(_, a), (_, b)| {
                let da = (a.x - self.player.x).abs()
                    - if a.behavior == MonsterBehavior::Treasure {
                        180.0
                    } else {
                        0.0
                    };
                let db = (b.x - self.player.x).abs()
                    - if b.behavior == MonsterBehavior::Treasure {
                        180.0
                    } else {
                        0.0
                    };
                da.total_cmp(&db)
            })
            .map(|(i, _)| i);

        if let Some(idx) = target_idx {
            let target_uid = self.monsters[idx].uid;
            let target_x = self.monsters[idx].x;
            let dx = target_x - self.player.x;
            self.player.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            if self.player.rage >= 100.0
                && self.player.ultimate_cooldown_ms == 0
                && self.player.auto_ultimate
                && self.skill_gcd_ms == 0
            {
                let _ = self.cast_ultimate();
                return;
            }

            if self.skill_gcd_ms == 0 {
                if let Some(skill_id) = self.pick_ready_active_skill(dx.abs(), stats.attack_range) {
                    self.execute_skill(&skill_id, Some(target_uid), false);
                    return;
                }
            }

            if dx.abs() > stats.attack_range {
                let dir = dx.signum();
                self.player.x = (self.player.x + dir * move_speed * dt_sec).clamp(min_x, max_x);
                self.player.anim_state = if self.hero_attack_anim_ms > 0 {
                    HeroAnimState::Attack
                } else {
                    HeroAnimState::Run
                };
            } else if self.hero_attack_cd_ms == 0 {
                self.perform_hero_attack(target_uid, false);
            } else {
                self.player.anim_state = if self.hero_attack_anim_ms > 0 {
                    HeroAnimState::Attack
                } else {
                    HeroAnimState::Idle
                };
            }
        } else {
            let dx = self.patrol_target_x - self.player.x;
            if dx.abs() < 12.0 {
                let mut rng = rand::thread_rng();
                self.patrol_target_x = rng.gen_range(min_x..=max_x);
                self.player.anim_state = HeroAnimState::Idle;
            } else {
                self.player.facing = if dx >= 0.0 {
                    Facing::Right
                } else {
                    Facing::Left
                };
                self.player.x =
                    (self.player.x + dx.signum() * (move_speed * 0.65) * dt_sec)
                        .clamp(min_x, max_x);
                self.player.anim_state = HeroAnimState::Run;
            }
        }
    }

    fn pick_ready_active_skill(&mut self, target_dist: f32, class_range: f32) -> Option<String> {
        let loadout = self.active_loadout();
        let count = loadout.active_skills.len();
        if count == 0 {
            return None;
        }
        for step in 0..count {
            let idx = (self.skill_rotation_idx + step) % count;
            let skill_id = &loadout.active_skills[idx];
            let cd = self.skill_cooldowns.get(skill_id).copied().unwrap_or(0);
            if cd > 0 {
                continue;
            }
            let Some(skill_def) = self.skills_map.get(skill_id) else {
                continue;
            };
            let is_summon = skill_def.summon_kind.is_some();
            if is_summon {
                let max_sum = self.max_active_summons();
                let same_kind_count = self
                    .summons
                    .iter()
                    .filter(|s| Some(s.kind.as_str()) == skill_def.summon_kind.as_deref())
                    .count();
                if self.summons.len() >= max_sum || same_kind_count >= 2 {
                    continue;
                }
            } else {
                let cast_range = class_range.max(skill_def.aoe_radius) + 32.0;
                if target_dist > cast_range {
                    continue;
                }
            }

            self.skill_rotation_idx = (idx + 1) % count;
            return Some(skill_id.clone());
        }
        None
    }

    pub(crate) fn execute_skill(&mut self, skill_id: &str, target_uid: Option<u64>, is_ultimate_cast: bool) {
        let Some(skill) = self.skills_map.get(skill_id).cloned() else {
            return;
        };

        let stats = self.derived_stats();
        let caster_x = self.player.x;
        self.in_combat_ms = 5000;

        let primary_pos = target_uid
            .and_then(|uid| self.monsters.iter().position(|m| m.uid == uid))
            .or_else(|| {
                self.monsters
                    .iter()
                    .enumerate()
                    .min_by(|(_, a), (_, b)| {
                        (a.x - caster_x).abs().total_cmp(&(b.x - caster_x).abs())
                    })
                    .map(|(i, _)| i)
            });

        let target_x = primary_pos
            .map(|p| self.monsters[p].x)
            .unwrap_or_else(|| {
                let offset = if self.player.facing == Facing::Right {
                    60.0
                } else {
                    -60.0
                };
                (caster_x + offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0))
            });

        self.player.facing = if target_x >= caster_x {
            Facing::Right
        } else {
            Facing::Left
        };
        self.player.anim_state = HeroAnimState::Attack;
        self.hero_attack_anim_ms = HERO_ATTACK_ANIM_MS + if is_ultimate_cast { 140 } else { 0 };
        self.skill_gcd_ms = 680;

        if (skill.id == "assassin_shadow_strike" || skill.vfx_type == "shadow_strike")
            && primary_pos.is_some()
        {
            let dash_offset = if target_x >= caster_x { -28.0 } else { 28.0 };
            self.player.x =
                (target_x + dash_offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0));
        }

        // v3.4 Skill Level (Lv.1..=5: +15% DMG, -5% CD per level) & Weapon-Skill Synergy (-40% if mismatched)
        let skill_lv = self
            .player
            .skill_levels
            .get(&skill.id)
            .copied()
            .unwrap_or(1)
            .clamp(1, MAX_SKILL_LEVEL);
        let lv_dmg_mult = 1.0 + 0.15 * ((skill_lv - 1) as f32);
        let lv_cd_mult = (1.0 - 0.05 * ((skill_lv - 1) as f32)).max(0.70);

        let skill_weapon_matched = if skill.preferred_weapons.is_empty() {
            true
        } else {
            stats
                .equipped_weapon_type
                .map(|wt| skill.preferred_weapons.contains(&wt))
                .unwrap_or(false)
        };
        let weapon_synergy_mult = if !stats.weapon_compatible {
            0.75 // Wrong class already took -65% ATK; also disables skill resonance
        } else if skill_weapon_matched {
            1.0
        } else {
            0.60 // -40% skill effectiveness when weapon doesn't match skill's preferred_weapons
        };
        let ult_mult = if is_ultimate_cast || skill.is_ultimate {
            stats.ult_damage_mult
        } else {
            1.0
        };
        let eff_damage_mult =
            skill.damage_mult * lv_dmg_mult * weapon_synergy_mult * ult_mult * stats.skill_damage_mult;
        let mut eff_heal_pct = skill.heal_percent * if skill_weapon_matched { 1.0 } else { 0.60 };
        // Paladin passive: +4% Max HP holy heal whenever casting any skill
        if self.player.advanced_class.as_deref() == Some("paladin") {
            eff_heal_pct += 0.04;
        }

        // Apply cooldown scaled by SPD, Cooldown Reduction affix, and Skill Level
        if !is_ultimate_cast && skill.cooldown_ms > 0 {
            let cdr_mult = 1.0 - stats.cdr;
            let scaled_cd = ((skill.cooldown_ms as f32) * cdr_mult * lv_cd_mult / stats.speed)
                .round()
                .max(750.0) as u32;
            self.skill_cooldowns.insert(skill.id.clone(), scaled_cd);
            self.player.rage = (self.player.rage + skill.rage_gain * RAGE_GAIN_MULT).min(100.0);
        }

        if eff_heal_pct > 0.0 {
            let heal = ((stats.max_hp as f32) * eff_heal_pct).round().max(5.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(stats.max_hp);
            for s in &mut self.summons {
                let s_heal = ((s.max_hp as f32) * eff_heal_pct).round().max(4.0) as i32;
                s.hp = (s.hp + s_heal).min(s.max_hp);
            }
        }

        if let Some(ref kind) = skill.summon_kind {
            let is_ancient_overlord =
                self.player.advanced_class.as_deref() == Some("ancient_overlord");
            if kind == "all" {
                self.spawn_summon("wolf", true);
                self.spawn_summon("spirit", true);
                self.spawn_summon("golem", true);
                if is_ancient_overlord {
                    self.spawn_summon("golem", true);
                }
            } else {
                self.spawn_summon(kind, is_ancient_overlord && kind == "golem");
                // Ancient Overlord Twin Titans: Golem summons spawn a second Boss Golem!
                if is_ancient_overlord && kind == "golem" {
                    self.spawn_summon("golem", true);
                }
            }
        }

        self.pending_events.push(CombatEvent::SkillCast {
            skill_id: skill.id.clone(),
            vfx_type: skill.vfx_type.clone(),
            caster_x,
            target_x,
            is_ultimate: is_ultimate_cast || skill.is_ultimate,
            label: skill.name.clone(),
        });

        if eff_damage_mult > 0.0 && !self.monsters.is_empty() {
            let center_x = if skill.vfx_type == "whirlwind" || skill.vfx_type == "holy_aura" {
                self.player.x
            } else {
                target_x
            };

            let target_uids: Vec<u64> = if skill.aoe_radius >= 5000.0 {
                self.monsters.iter().map(|m| m.uid).collect()
            } else {
                let mut list: Vec<u64> = self
                    .monsters
                    .iter()
                    .filter(|m| (m.x - center_x).abs() <= skill.aoe_radius)
                    .map(|m| m.uid)
                    .collect();
                if list.is_empty() {
                    if let Some(p) = primary_pos {
                        list.push(self.monsters[p].uid);
                    }
                }
                list
            };

            let knockback = skill.vfx_type == "shield_bash" || skill.vfx_type == "ice_arrow";

            for _ in 0..skill.hits.max(1) {
                for uid in &target_uids {
                    self.deal_damage_to_monster_with_element(
                        *uid,
                        stats.atk as f32 * eff_damage_mult,
                        stats.crit_rate,
                        stats.crit_damage,
                        stats.lifesteal,
                        skill.guaranteed_crit,
                        false,
                        knockback,
                        Some(skill.element),
                    );
                }
            }

            // Mythic AstralEcho: 25% chance on active skill cast to echo at 50% damage!
            if !is_ultimate_cast
                && stats
                    .active_mythic_passives
                    .contains(&MythicPassive::AstralEcho)
                && rand::thread_rng().gen::<f32>() < 0.25
            {
                for uid in &target_uids {
                    self.deal_damage_to_monster_with_element(
                        *uid,
                        stats.atk as f32 * eff_damage_mult * 0.50,
                        stats.crit_rate,
                        stats.crit_damage,
                        stats.lifesteal * 0.5,
                        false,
                        false,
                        false,
                        Some(skill.element),
                    );
                }
            }
        }
    }

    fn spawn_summon(&mut self, kind: &str, empowered: bool) {
        let stats = self.derived_stats();
        let mult = if empowered { 1.35 } else { 1.0 };
        let max_sum = self.max_active_summons();

        while self.summons.len() >= max_sum {
            self.summons.remove(0);
        }

        let (name, hp_mult, atk_mult, speed, range, cd_ms, life_ms) =
            if let Some(sdef) = self.catalog.balance.summons.get(kind) {
                (
                    sdef.name.clone(),
                    sdef.hp_mult,
                    sdef.atk_mult,
                    sdef.move_speed,
                    sdef.attack_range,
                    sdef.attack_cooldown_ms,
                    sdef.life_ms,
                )
            } else {
                ("Sói Bóng Đêm".to_string(), 0.75, 0.82, 108.0, 34.0, 760, 16000)
            };

        let mut rng = rand::thread_rng();
        let offset = rng.gen_range(-34.0..=34.0);
        let spawn_x =
            (self.player.x + offset).clamp(48.0, (self.playfield_width - 48.0).max(160.0));
        let uid = self.alloc_uid();
        let max_hp = ((stats.max_hp as f32) * hp_mult * mult * stats.summon_hp_mult)
            .round()
            .max(35.0) as i32;
        let atk = ((stats.atk as f32) * atk_mult * mult * stats.summon_atk_mult)
            .round()
            .max(5.0) as i32;
        let eff_cd = ((cd_ms as f32) / stats.summon_speed_mult)
            .round()
            .max(380.0) as u32;
        let eff_speed = speed * (1.0 + (stats.summon_speed_mult - 1.0) * 0.5);

        self.summons.push(SummonInstance {
            uid,
            kind: kind.to_string(),
            name,
            x: spawn_x,
            facing: self.player.facing,
            hp: max_hp,
            max_hp,
            atk,
            move_speed: eff_speed,
            attack_range: range,
            attack_cooldown_ms: eff_cd,
            cooldown_remaining_ms: 280,
            remaining_life_ms: life_ms,
            max_life_ms: life_ms,
            anim_state: HeroAnimState::Idle,
        });
    }

    fn tick_summons(&mut self, dt_ms: u32, dt_sec: f32) {
        if self.summons.is_empty() {
            return;
        }
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_x = self.player.x;
        let stats = self.derived_stats();
        let summon_ls = stats.lifesteal * self.catalog.balance.combat_balance.summon_lifesteal_ratio;

        struct SummonAttack {
            kind: String,
            caster_x: f32,
            target_uid: u64,
            target_x: f32,
            atk: i32,
        }
        let mut pending_attacks: Vec<SummonAttack> = Vec::new();

        for (i, s) in self.summons.iter_mut().enumerate() {
            s.remaining_life_ms = s.remaining_life_ms.saturating_sub(dt_ms);
            s.cooldown_remaining_ms = s.cooldown_remaining_ms.saturating_sub(dt_ms);

            let target_opt = if self.monsters.is_empty() {
                None
            } else {
                self.monsters
                    .iter()
                    .min_by(|a, b| (a.x - s.x).abs().total_cmp(&(b.x - s.x).abs()))
                    .map(|m| (m.uid, m.x))
            };

            if let Some((target_uid, target_x)) = target_opt {
                let dx = target_x - s.x;
                s.facing = if dx >= 0.0 {
                    Facing::Right
                } else {
                    Facing::Left
                };

                if dx.abs() > s.attack_range {
                    s.x = (s.x + dx.signum() * s.move_speed * dt_sec).clamp(min_x, max_x);
                    s.anim_state = HeroAnimState::Run;
                } else if s.cooldown_remaining_ms == 0 {
                    s.cooldown_remaining_ms = s.attack_cooldown_ms;
                    s.anim_state = HeroAnimState::Attack;
                    pending_attacks.push(SummonAttack {
                        kind: s.kind.clone(),
                        caster_x: s.x,
                        target_uid,
                        target_x,
                        atk: s.atk,
                    });
                } else {
                    s.anim_state = HeroAnimState::Idle;
                }
            } else {
                let slot_offset = ((i as f32) - 1.0) * 28.0 - 24.0;
                let follow_x = (hero_x + slot_offset).clamp(min_x, max_x);
                let dx = follow_x - s.x;
                if dx.abs() > 8.0 {
                    s.facing = if dx >= 0.0 {
                        Facing::Right
                    } else {
                        Facing::Left
                    };
                    s.x = (s.x + dx.signum() * s.move_speed * 0.85 * dt_sec).clamp(min_x, max_x);
                    s.anim_state = HeroAnimState::Run;
                } else {
                    s.anim_state = HeroAnimState::Idle;
                }
            }
        }

        self.summons.retain(|s| s.remaining_life_ms > 0 && s.hp > 0);

        for atk in pending_attacks {
            if atk.kind == "spirit" {
                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "spirit_bolt".to_string(),
                    vfx_type: "fireball".to_string(),
                    caster_x: atk.caster_x,
                    target_x: atk.target_x,
                    is_ultimate: false,
                    label: String::new(),
                });
            } else if atk.kind == "golem" {
                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "golem_slam".to_string(),
                    vfx_type: "shield_bash".to_string(),
                    caster_x: atk.caster_x,
                    target_x: atk.target_x,
                    is_ultimate: false,
                    label: String::new(),
                });
                let nearby: Vec<u64> = self
                    .monsters
                    .iter()
                    .filter(|m| (m.x - atk.target_x).abs() <= 72.0)
                    .map(|m| m.uid)
                    .collect();
                for uid in nearby {
                    self.deal_damage_to_monster(
                        uid,
                        atk.atk as f32,
                        stats.crit_rate * 0.7,
                        stats.crit_damage,
                        summon_ls,
                        false,
                        false,
                        false,
                    );
                }
                continue;
            }

            self.deal_damage_to_monster(
                atk.target_uid,
                atk.atk as f32,
                stats.crit_rate * 0.8,
                stats.crit_damage,
                summon_ls,
                false,
                false,
                false,
            );
        }
    }

    fn perform_hero_attack(&mut self, target_uid: u64, force_click_crit: bool) {
        let Some(pos) = self.monsters.iter().position(|m| m.uid == target_uid) else {
            return;
        };

        let stats = self.derived_stats();
        let mx = self.monsters[pos].x;
        let caster_x = self.player.x;
        self.in_combat_ms = 5000;

        self.player.facing = if mx >= caster_x {
            Facing::Right
        } else {
            Facing::Left
        };
        self.player.anim_state = HeroAnimState::Attack;
        self.hero_attack_anim_ms = HERO_ATTACK_ANIM_MS;

        if force_click_crit {
            self.player.total_clicks += 1;
            self.player.rage = (self.player.rage + 10.0 * RAGE_GAIN_MULT).min(100.0);
        } else {
            let scaled_cd = ((BASE_HERO_ATTACK_COOLDOWN_MS as f32) / stats.speed)
                .round()
                .max(320.0) as u32;
            self.hero_attack_cd_ms = scaled_cd;
            self.player.rage = (self.player.rage + 8.0 * RAGE_GAIN_MULT).min(100.0);

            let basic_vfx = match self.player.class_id.as_str() {
                "archer" => Some("arrow_pierce"),
                "mage" => Some("arcane_bolt"),
                "summoner" => Some("soul_bolt"),
                _ => None,
            };
            if let Some(vfx) = basic_vfx {
                self.pending_events.push(CombatEvent::SkillCast {
                    skill_id: "basic_attack".to_string(),
                    vfx_type: vfx.to_string(),
                    caster_x,
                    target_x: mx,
                    is_ultimate: false,
                    label: String::new(),
                });
            }
        }

        let mult = if force_click_crit { 1.15 } else { 1.0 };
        self.deal_damage_to_monster(
            target_uid,
            stats.atk as f32 * mult,
            stats.crit_rate,
            stats.crit_damage,
            stats.lifesteal,
            force_click_crit,
            force_click_crit,
            false,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn deal_damage_to_monster(
        &mut self,
        target_uid: u64,
        raw_atk: f32,
        crit_rate: f32,
        crit_damage: f32,
        lifesteal: f32,
        force_crit: bool,
        from_click: bool,
        knockback: bool,
    ) {
        self.deal_damage_to_monster_with_element(
            target_uid,
            raw_atk,
            crit_rate,
            crit_damage,
            lifesteal,
            force_crit,
            from_click,
            knockback,
            None,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn deal_damage_to_monster_with_element(
        &mut self,
        target_uid: u64,
        raw_atk: f32,
        crit_rate: f32,
        crit_damage: f32,
        lifesteal: f32,
        force_crit: bool,
        from_click: bool,
        knockback: bool,
        atk_element: Option<crate::models::Element>,
    ) {
        let Some(pos) = self.monsters.iter().position(|m| m.uid == target_uid) else {
            return;
        };

        let stats = self.derived_stats();
        let mut rng = rand::thread_rng();
        let is_crit = force_crit || rng.gen::<f32>() < crit_rate;
        let mut eff_def = self.monsters[pos].def as f32;
        if self.monsters[pos].armor_break_ms > 0 {
            eff_def *= 0.75; // -25% DEF from Armor Break passive
        }
        eff_def *= 1.0 - stats.armor_pen;
        let base_dmg = (raw_atk - eff_def * 0.45).max(raw_atk * 0.25);
        let variance = rng.gen_range(0.92..=1.08);
        let crit_mult = if is_crit { crit_damage } else { 1.0 };
        let eff_el = atk_element.unwrap_or(stats.attack_element);
        let def_el = crate::models::Element::from_str_lossy(&self.monsters[pos].element);
        let elem_mult = crate::models::Element::counter_multiplier(eff_el, def_el);

        // V6.0 Mythic Executioner: +35% DMG vs targets below 35% HP
        let exec_mult = if stats
            .active_mythic_passives
            .contains(&MythicPassive::Executioner)
            && self.monsters[pos].hp * 100 <= self.monsters[pos].max_hp.max(1) * 35
        {
            1.35
        } else {
            1.0
        };
        // V6.0 Venom Lord Toxic Detonate: +35% bonus poison detonation on Crit vs poisoned foes
        let venom_mult = if is_crit
            && self.player.advanced_class.as_deref() == Some("venom_lord")
            && self.monsters[pos].poison_ms > 0
        {
            1.35
        } else {
            1.0
        };
        // V7.0 Bestiary damage bonus (+5% / +10% / +15%) + Ruby Gem Fire bonus
        let bestiary_mult = 1.0 + self.bestiary_damage_bonus(&self.monsters[pos].def_id);
        let ruby_mult = 1.0 + stats.gem_fire_bonus;
        let mut damage = (base_dmg
            * variance
            * crit_mult
            * elem_mult
            * exec_mult
            * venom_mult
            * bestiary_mult
            * ruby_mult)
            .round()
            .max(1.0) as i32;

        // V6.0 Phantom Blade passive: 22% chance for a shadow double-strike (+65% instant bonus damage)
        if self.player.advanced_class.as_deref() == Some("phantom_blade") && rng.gen::<f32>() < 0.22
        {
            damage = ((damage as f32) * 1.65).round() as i32;
        }

        if is_crit {
            self.record_bounty_progress(BountyKind::DealCrits, 1);
            // V6.0 Mythic CritUltCdr: every Crit reduces Ultimate cooldown by 1 second!
            if stats
                .active_mythic_passives
                .contains(&MythicPassive::CritUltCdr)
            {
                self.player.ultimate_cooldown_ms =
                    self.player.ultimate_cooldown_ms.saturating_sub(1000);
            }
        }

        // Apply Lifesteal affix healing
        if lifesteal > 0.0 && self.player.respawn_remaining_ms == 0 {
            let heal = ((damage as f32) * lifesteal).round() as i32;
            if heal > 0 {
                self.player.current_hp = (self.player.current_hp + heal).min(stats.max_hp);
            }
        }

        let mx = self.monsters[pos].x;
        let mut remaining_dmg = damage;
        if self.monsters[pos].shield_hp > 0 {
            let absorbed = remaining_dmg.min(self.monsters[pos].shield_hp);
            self.monsters[pos].shield_hp -= absorbed;
            remaining_dmg -= absorbed;
            if self.monsters[pos].shield_hp == 0 {
                self.monsters[pos].max_shield_hp = 0;
            }
        }
        self.monsters[pos].hp -= remaining_dmg;
        self.monsters[pos].hit_flash_ms = 80;

        // Shadow Hunter & Venom Lord automatic poison application
        if matches!(
            self.player.advanced_class.as_deref(),
            Some("shadow_hunter" | "venom_lord")
        ) && rng.gen::<f32>() < 0.30
        {
            self.monsters[pos].poison_ms = 3500;
            self.monsters[pos].poison_dps =
                ((stats.atk as f32) * 0.30).round().max(4.0) as i32;
        }

        // Trigger Weapon Passive (Rare+ weapons when compatible with Class!) + V7.0 Gem Procs
        let mut chain_lightning_arc: Option<(u64, f32, i32)> = None;
        if stats.gem_ice_slow > 0.0 && rng.gen::<f32>() < stats.gem_ice_slow.min(0.45) {
            self.monsters[pos].slow_ms = self.monsters[pos].slow_ms.max(2600);
        }
        if stats.gem_poison_dot > 0.0 && rng.gen::<f32>() < stats.gem_poison_dot.min(0.45) {
            self.monsters[pos].poison_ms = self.monsters[pos].poison_ms.max(3000);
            let gem_dps = ((stats.atk as f32) * (0.18 + stats.gem_poison_dot)).round().max(3.0) as i32;
            self.monsters[pos].poison_dps = self.monsters[pos].poison_dps.max(gem_dps);
        }
        if stats.gem_lightning_chain > 0.0 && rng.gen::<f32>() < stats.gem_lightning_chain.min(0.40) {
            let cur_uid = self.monsters[pos].uid;
            if let Some(other) = self
                .monsters
                .iter()
                .filter(|m| m.uid != cur_uid && (m.x - mx).abs() <= 200.0)
                .min_by(|a, b| {
                    (a.x - mx)
                        .abs()
                        .partial_cmp(&(b.x - mx).abs())
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
            {
                let arc_dmg = ((damage as f32) * 0.45).round().max(2.0) as i32;
                chain_lightning_arc = Some((other.uid, other.x, arc_dmg));
            }
        }
        if stats.weapon_compatible {
            if let Some(passive) = stats.equipped_weapon_passive {
                match passive {
                    WeaponPassive::BloodCrit => {
                        if is_crit && self.player.respawn_remaining_ms == 0 {
                            let heal = ((stats.max_hp as f32) * 0.04).round().max(4.0) as i32;
                            self.player.current_hp =
                                (self.player.current_hp + heal).min(stats.max_hp);
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: mx,
                                target_x: self.player.x,
                                label: format!("+{heal} HP"),
                            });
                        }
                    }
                    WeaponPassive::FrostStrike => {
                        if rng.gen::<f32>() < 0.36 {
                            self.monsters[pos].slow_ms = 3200;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: "❄ Làm chậm".to_string(),
                            });
                        }
                    }
                    WeaponPassive::VenomEdge => {
                        if rng.gen::<f32>() < 0.36 {
                            self.monsters[pos].poison_ms = 3500;
                            self.monsters[pos].poison_dps =
                                ((stats.atk as f32) * 0.28).round().max(3.0) as i32;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: "☠ Trúng độc".to_string(),
                            });
                        }
                    }
                    WeaponPassive::ArmorBreak => {
                        if rng.gen::<f32>() < 0.36 {
                            self.monsters[pos].armor_break_ms = 4000;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: "🛡 Phá giáp".to_string(),
                            });
                        }
                    }
                    WeaponPassive::BleedSlash => {
                        if rng.gen::<f32>() < 0.40 {
                            let next_stacks = (self.monsters[pos].bleed_stacks + 1).min(5);
                            self.monsters[pos].bleed_stacks = next_stacks;
                            self.monsters[pos].bleed_ms = 4000;
                            self.monsters[pos].bleed_dps =
                                ((stats.atk as f32) * 0.16 * (next_stacks as f32))
                                    .round()
                                    .max(3.0) as i32;
                            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                                passive,
                                from_x: self.player.x,
                                target_x: mx,
                                label: format!("🩸 Chảy máu x{next_stacks}"),
                            });
                        }
                    }
                    WeaponPassive::ChainLightning => {
                        if rng.gen::<f32>() < 0.34 {
                            if let Some(other) = self
                                .monsters
                                .iter()
                                .filter(|m| m.uid != target_uid && (m.x - mx).abs() <= 170.0)
                                .min_by(|a, b| (a.x - mx).abs().total_cmp(&(b.x - mx).abs()))
                            {
                                let arc_dmg = ((damage as f32) * 0.45).round().max(2.0) as i32;
                                chain_lightning_arc = Some((other.uid, other.x, arc_dmg));
                            }
                        }
                    }
                }
            }
        }

        // World bosses resist knockback
        if !self.monsters[pos].is_boss {
            let push_dist = if knockback {
                28.0
            } else if is_crit {
                9.0
            } else {
                4.5
            };
            let push = if mx >= self.player.x {
                push_dist
            } else {
                -push_dist
            };
            let max_x = (self.playfield_width - 48.0).max(160.0);
            self.monsters[pos].x = (mx + push).clamp(48.0, max_x);
        }

        self.pending_events.push(CombatEvent::Damage {
            target_uid: Some(target_uid),
            x: mx,
            amount: damage,
            is_crit,
            is_player_hit: false,
            from_click,
        });

        // Check World Boss 2-Phase (or Tier V Dungeon 3-Phase!) Combat Transitions
        let mut boss_phase1_summon: Option<f32> = None;
        if self.monsters[pos].hp > 0 && self.monsters[pos].is_boss {
            let max_hp = self.monsters[pos].max_hp.max(1);
            let cur_hp = self.monsters[pos].hp;
            let bname = self.monsters[pos].name.clone();
            let bx = self.monsters[pos].x;

            if self.monsters[pos].is_tier5_boss {
                // Tier V Hellfire 3-Phase Boss: <65% Shield+Adds, <40% Enrage+Shield, <15% Hellfire Berserk
                if self.monsters[pos].boss_phase < 1 && cur_hp * 100 <= max_hp * 65 {
                    let shield_amt = ((max_hp as f32) * 0.15).round().max(60.0) as i32;
                    self.monsters[pos].boss_phase = 1;
                    self.monsters[pos].shield_hp = self.monsters[pos].shield_hp.max(shield_amt);
                    self.monsters[pos].max_shield_hp =
                        self.monsters[pos].max_shield_hp.max(shield_amt);
                    boss_phase1_summon = Some(bx);
                    self.pending_events.push(CombatEvent::BossPhase {
                        name: bname.clone(),
                        phase: 1,
                        x: bx,
                        label: "🛡 ĐỊA NGỤC PHASE 1 (<65%): KHIÊN 15% & TRIỆU HỒI!".to_string(),
                    });
                }
                if self.monsters[pos].boss_phase < 2 && cur_hp * 100 <= max_hp * 40 {
                    let shield_amt = ((max_hp as f32) * 0.20).round().max(80.0) as i32;
                    self.monsters[pos].boss_phase = 2;
                    self.monsters[pos].boss_enraged = true;
                    self.monsters[pos].shield_hp = self.monsters[pos].shield_hp.max(shield_amt);
                    self.monsters[pos].max_shield_hp =
                        self.monsters[pos].max_shield_hp.max(shield_amt);
                    self.monsters[pos].atk =
                        ((self.monsters[pos].atk as f32) * 1.25).round().max(5.0) as i32;
                    self.pending_events.push(CombatEvent::BossPhase {
                        name: bname.clone(),
                        phase: 2,
                        x: bx,
                        label: "🔥 ĐỊA NGỤC PHASE 2 (<40%): KHIÊN 20% + CUỒNG NỘ!".to_string(),
                    });
                }
                if self.monsters[pos].boss_phase < 3 && cur_hp * 100 <= max_hp * 15 {
                    self.monsters[pos].boss_phase = 3;
                    self.monsters[pos].boss_enraged = true;
                    self.monsters[pos].atk =
                        ((self.monsters[pos].atk as f32) * 1.35).round().max(5.0) as i32;
                    self.monsters[pos].attack_cooldown_ms =
                        ((self.monsters[pos].attack_cooldown_ms as f32) / 1.50)
                            .round()
                            .max(420.0) as u32;
                    self.pending_events.push(CombatEvent::BossPhase {
                        name: bname,
                        phase: 3,
                        x: bx,
                        label: "☠ ĐỊA NGỤC PHASE 3 (<15%): HỦY DIỆT TỐI THƯỢNG!".to_string(),
                    });
                }
            } else {
                // Standard World Boss 2-Phase (<50% & <25%)
                if self.monsters[pos].boss_phase < 1 && cur_hp * 100 <= max_hp * 50 {
                    let shield_amt = ((max_hp as f32) * 0.15).round().max(40.0) as i32;
                    self.monsters[pos].boss_phase = 1;
                    self.monsters[pos].shield_hp = self.monsters[pos].shield_hp.max(shield_amt);
                    self.monsters[pos].max_shield_hp =
                        self.monsters[pos].max_shield_hp.max(shield_amt);
                    boss_phase1_summon = Some(bx);
                    self.pending_events.push(CombatEvent::BossPhase {
                        name: bname.clone(),
                        phase: 1,
                        x: bx,
                        label: "🛡 PHASE 2 (<50%): KHIÊN 15% HP & TRIỆU HỒI!".to_string(),
                    });
                }
                if self.monsters[pos].boss_phase < 2 && cur_hp * 100 <= max_hp * 25 {
                    self.monsters[pos].boss_phase = 2;
                    self.monsters[pos].boss_enraged = true;
                    self.monsters[pos].atk =
                        ((self.monsters[pos].atk as f32) * 1.25).round().max(5.0) as i32;
                    self.monsters[pos].attack_cooldown_ms =
                        ((self.monsters[pos].attack_cooldown_ms as f32) / 1.40)
                            .round()
                            .max(460.0) as u32;
                    self.pending_events.push(CombatEvent::BossPhase {
                        name: bname,
                        phase: 2,
                        x: bx,
                        label: "🔥 CUỒNG NỘ (<25%): +40% TỐC ĐÁNH +25% ATK!".to_string(),
                    });
                }
            }
        }

        if self.monsters[pos].hp <= 0 {
            let dead = self.monsters.remove(pos);
            self.handle_monster_killed(dead);
        }

        // Summon 2 support minions on Boss Phase 1 transition
        if let Some(bx) = boss_phase1_summon {
            let zone_mon_id = self
                .zones_map
                .get(&self.active_zone_id)
                .and_then(|z| z.monster_ids.first().cloned());
            if let Some(mid) = zone_mon_id {
                if let Some(mdef) = self.monsters_map.get(&mid).cloned() {
                    let min_x = 48.0_f32;
                    let max_x = (self.playfield_width - 48.0).max(160.0);
                    for offset in [-34.0_f32, 34.0_f32] {
                        if self.monsters.len() < 10 {
                            self.spawn_monster_from_def(
                                mdef.clone(),
                                false,
                                true,
                                Some((bx + offset).clamp(min_x, max_x)),
                            );
                        }
                    }
                }
            }
        }

        // Resolve Chain Lightning secondary arc hit safely
        if let Some((arc_uid, arc_x, arc_dmg)) = chain_lightning_arc {
            self.pending_events.push(CombatEvent::WeaponPassiveProc {
                passive: WeaponPassive::ChainLightning,
                from_x: mx,
                target_x: arc_x,
                label: "⚡ Sét lan".to_string(),
            });
            if let Some(apos) = self.monsters.iter().position(|m| m.uid == arc_uid) {
                self.monsters[apos].hp -= arc_dmg;
                self.monsters[apos].hit_flash_ms = 80;
                self.pending_events.push(CombatEvent::Damage {
                    target_uid: Some(arc_uid),
                    x: arc_x,
                    amount: arc_dmg,
                    is_crit: false,
                    is_player_hit: false,
                    from_click: false,
                });
                if self.monsters[apos].hp <= 0 {
                    let dead = self.monsters.remove(apos);
                    self.handle_monster_killed(dead);
                }
            }
        }
    }

    /// V6.0 Drop Rate & Exclusivity Rule:
    /// - Outdoor maps (normal, elite, World Boss): STRICTLY capped at `Epic` — ZERO Legendary or Mythic drops!
    /// - Inside Instanced Dungeons: Final Bosses roll exclusive Tier I–V Legendary/Mythic odds via `roll_dungeon_tier_rarity`.
    pub(crate) fn roll_drop_rarity(
        &self,
        is_boss: bool,
        is_elite: bool,
        magic_find: f32,
        blood_moon: bool,
    ) -> ItemRarity {
        // Dungeon Final Boss exclusive Legendary / Mythic roll!
        if let Some(ref d) = self.active_dungeon {
            if is_boss {
                return Self::roll_dungeon_tier_rarity(d.tier, magic_find);
            }
        }

        let mf_capped = magic_find.clamp(0.0, 1.5);
        let rare_boost = 1.0 + mf_capped * 0.35;
        let epic_boost = 1.0 + mf_capped * 0.30 + if blood_moon { 0.35 } else { 0.0 };

        let (w_com, w_unc, w_rar, w_epi) = if is_boss {
            (0.0, 10.0, 48.0 * rare_boost, 42.0 * epic_boost)
        } else if is_elite {
            (20.0, 40.0, 28.0 * rare_boost, 12.0 * epic_boost)
        } else {
            (65.0, 25.0, 8.5 * rare_boost, 1.5 * epic_boost)
        };

        let total = w_com + w_unc + w_rar + w_epi;
        let mut roll = rand::thread_rng().gen_range(0.0..total);
        if roll < w_epi {
            return ItemRarity::Epic;
        }
        roll -= w_epi;
        if roll < w_rar {
            return ItemRarity::Rare;
        }
        roll -= w_rar;
        if roll < w_unc {
            return ItemRarity::Uncommon;
        }
        ItemRarity::Common
    }

    pub fn apply_coop_external_damage(&mut self, amount: i32, attacker_x: f32) {
        if amount <= 0 || self.monsters.is_empty() {
            return;
        }
        // Prefer damaging Boss first, else nearest monster to remote teammate
        let target_idx = self
            .monsters
            .iter()
            .position(|m| m.is_boss)
            .or_else(|| {
                self.monsters
                    .iter()
                    .enumerate()
                    .min_by(|(_, a), (_, b)| {
                        (a.x - attacker_x)
                            .abs()
                            .partial_cmp(&(b.x - attacker_x).abs())
                            .unwrap_or(std::cmp::Ordering::Equal)
                    })
                    .map(|(i, _)| i)
            });
        if let Some(pos) = target_idx {
            let uid = self.monsters[pos].uid;
            let mx = self.monsters[pos].x;
            self.monsters[pos].hp -= amount;
            self.monsters[pos].hit_flash_ms = 65;
            self.pending_events.push(CombatEvent::Damage {
                target_uid: Some(uid),
                x: mx,
                amount,
                is_crit: false,
                is_player_hit: false,
                from_click: false,
            });
            if self.monsters[pos].hp <= 0 {
                let dead = self.monsters.remove(pos);
                self.handle_monster_killed(dead);
            }
        }
    }

    fn handle_monster_killed(&mut self, monster: MonsterInstance) {
        self.player.total_kills += 1;
        self.record_bestiary_kill(&monster.def_id, monster.is_boss);
        self.record_bounty_progress(BountyKind::KillMonsters, 1);
        if monster.is_elite {
            self.record_bounty_progress(BountyKind::KillElites, 1);
            // V7.0 Elites have 22% chance to drop an Elemental Gem (Grade 1-2)
            if rand::thread_rng().gen::<f32>() < 0.22 {
                let (gk, gg) = self.drop_random_gem(2);
                self.pending_events.push(CombatEvent::QuestBanner {
                    x: monster.x,
                    label: format!("💎 Rơi {} Cấp {gg}!", gk.label()),
                    color: "#a855f7".to_string(),
                });
            }
        }
        if monster.is_boss {
            self.record_bounty_progress(BountyKind::KillBoss, 1);
            // Outdoor World Bosses drop +1 Dungeon Key (up to max)
            if self.active_dungeon.is_none()
                && self.player.dungeon.dungeon_keys < self.player.dungeon.max_dungeon_keys
            {
                self.player.dungeon.dungeon_keys += 1;
                self.pending_events.push(CombatEvent::QuestBanner {
                    x: monster.x,
                    label: "🔑 +1 Chìa Khóa Hầm Ngục!".to_string(),
                    color: "#38bdf8".to_string(),
                });
            }
        }
        self.record_campaign_kill(monster.is_boss, monster.x);

        let kill_rage = if monster.is_boss { 40.0 } else { 12.0 } * RAGE_GAIN_MULT;
        self.player.rage = (self.player.rage + kill_rage).min(100.0);

        // V6.0 Necromancer passive: 40% chance on kill to raise an undead minion
        if self.player.advanced_class.as_deref() == Some("necromancer")
            && self.summons.len() < self.max_active_summons()
            && rand::thread_rng().gen::<f32>() < 0.40
        {
            self.spawn_summon("wolf", true);
        }

        // V6.0 Mythic SoulHarvest passive: +8% HP and +15 Rage on kill!
        let stats = self.derived_stats();
        if stats
            .active_mythic_passives
            .contains(&MythicPassive::SoulHarvest)
            && self.player.respawn_remaining_ms == 0
        {
            let heal = ((stats.max_hp as f32) * 0.08).round().max(8.0) as i32;
            self.player.current_hp = (self.player.current_hp + heal).min(stats.max_hp);
            self.player.rage = (self.player.rage + 15.0).min(100.0);
        }

        // Splitter behavior: spawns 2 mini monsters on death!
        if monster.behavior == MonsterBehavior::Splitter && !monster.is_mini_split {
            if let Some(def) = self.monsters_map.get(&monster.def_id).cloned() {
                let max_x = (self.playfield_width - 56.0).max(180.0);
                let left_x = (monster.x - 24.0).clamp(56.0, max_x);
                let right_x = (monster.x + 24.0).clamp(56.0, max_x);
                self.spawn_monster_from_def(def.clone(), false, true, Some(left_x));
                self.spawn_monster_from_def(def, false, true, Some(right_x));
            }
        }

        let phase = Self::current_time_phase();
        let zone = self.zones_map.get(&self.active_zone_id).cloned();
        let (gold_mult, exp_mult) = zone
            .map(|z| (z.gold_multiplier, z.exp_multiplier))
            .unwrap_or((1.0, 1.0));

        let threat_exp = 1.0 + 0.15 * (self.threat_level as f32);
        let dawn_exp = if phase.id == "dawn" { 1.20 } else { 1.0 };
        let pomodoro_mult = if self.player.pomodoro.active { 2.0 } else { 1.0 };
        let title_exp_mult = 1.0 + stats.exp_bonus;
        let buff_exp = if self.player.consumables.atk_buff_remaining_ms > 0
            || self.player.buff_remaining_ms > 0
        {
            1.15
        } else {
            1.0
        };
        let tier_mult = if monster.is_boss {
            1.0
        } else if monster.is_elite {
            2.2
        } else if monster.is_mini_split {
            0.35
        } else {
            1.0
        };

        // Data-driven economy scaling from `balance.json`
        let cb = &self.catalog.balance.combat_balance;
        let dg = &self.catalog.balance.drop_gating;
        let v34_exp_scale = if monster.is_boss { 1.0 } else { cb.normal_exp_scale };
        let v34_gold_scale = if monster.is_boss || monster.behavior == MonsterBehavior::Treasure {
            1.0
        } else {
            cb.normal_gold_scale
        };
        let drop_chance = if monster.is_boss {
            dg.boss_drop_chance
        } else if monster.behavior == MonsterBehavior::Treasure {
            0.60
        } else if monster.is_elite {
            dg.elite_drop_chance
        } else if monster.is_mini_split {
            0.04
        } else {
            dg.normal_drop_chance
        };

        let def = self.monsters_map.get(&monster.def_id).cloned();
        let mut rng = rand::thread_rng();

        let (exp_gain, gold_gain) = match def {
            Some(d) => {
                let raw_gold = if d.gold_max > d.gold_min {
                    rng.gen_range(d.gold_min..=d.gold_max)
                } else {
                    d.gold_min
                };
                (
                    ((d.exp_reward as f32)
                        * exp_mult
                        * threat_exp
                        * dawn_exp
                        * buff_exp
                        * tier_mult
                        * v34_exp_scale
                        * pomodoro_mult
                        * title_exp_mult)
                        .round()
                        .max(1.0) as u64,
                    ((raw_gold as f32)
                        * gold_mult
                        * (1.0 + stats.gold_find)
                        * tier_mult
                        * v34_gold_scale
                        * pomodoro_mult)
                        .round()
                        .max(1.0) as u64,
                )
            }
            None => (7, 4),
        };

        self.pending_events.push(CombatEvent::MonsterDied {
            uid: monster.uid,
            x: monster.x,
            exp: exp_gain,
            gold: gold_gain,
        });

        if let Some(ref mut d) = self.active_dungeon {
            d.enemies_killed = d.enemies_killed.saturating_add(1);
            d.gold_earned = d.gold_earned.saturating_add(gold_gain);
        }

        self.grant_exp(exp_gain);

        // Treasure Goblin explodes into multiple gold coin piles!
        let max_x = (self.playfield_width - 48.0).max(160.0);
        if monster.behavior == MonsterBehavior::Treasure {
            let piles = 4;
            let each = (gold_gain / piles).max(25);
            for i in 0..piles {
                let coin_uid = self.alloc_uid();
                let ox = (i as f32 - 1.5) * 18.0;
                self.loots.push(DroppedLoot {
                    uid: coin_uid,
                    x: (monster.x + ox).clamp(48.0, max_x),
                    loot: LootKind::Gold { amount: each },
                    sprite_key: "coin".to_string(),
                    tint: "#facc15".to_string(),
                    rarity: ItemRarity::Epic,
                    label: format!("+{each} Vàng"),
                    age_ms: 0,
                    auto_pickup_ms: AUTO_PICKUP_MS,
                });
            }
        } else {
            let coin_uid = self.alloc_uid();
            self.loots.push(DroppedLoot {
                uid: coin_uid,
                x: (monster.x - 10.0).clamp(48.0, max_x),
                loot: LootKind::Gold { amount: gold_gain },
                sprite_key: "coin".to_string(),
                tint: "#ffffff".to_string(),
                rarity: ItemRarity::Common,
                label: format!("+{gold_gain} Vàng"),
                age_ms: 0,
                auto_pickup_ms: AUTO_PICKUP_MS,
            });
        }

        if rng.gen::<f32>() < drop_chance {
            let is_blood_moon = phase.id == "blood_moon";
            let rarity = self.roll_drop_rarity(
                monster.is_boss,
                monster.is_elite || monster.behavior == MonsterBehavior::Treasure,
                stats.magic_find,
                is_blood_moon,
            );
            self.spawn_dropped_item(monster.x + 14.0, rarity, monster.is_boss, gold_gain);
        }
    }

    fn spawn_dropped_item(
        &mut self,
        raw_x: f32,
        rarity: ItemRarity,
        is_boss_drop: bool,
        base_gold: u64,
    ) {
        let Some(item_id) = self.pick_item_id_for_rarity_with_context(rarity, is_boss_drop) else {
            return;
        };
        let Some(item_def) = self.items_map.get(&item_id).cloned() else {
            return;
        };
        let rolled_item = self.create_inventory_item(&item_id);
        let loot_uid = self.alloc_uid();
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let drop_x = raw_x.clamp(48.0, max_x);
        let is_chest = is_boss_drop
            || matches!(
                item_def.rarity,
                ItemRarity::Rare | ItemRarity::Epic | ItemRarity::Legendary | ItemRarity::Mythic
            );

        if is_chest {
            let bonus_gold = (base_gold / 2).max(10);
            self.loots.push(DroppedLoot {
                uid: loot_uid,
                x: drop_x,
                loot: LootKind::Chest {
                    item: rolled_item,
                    bonus_gold,
                },
                sprite_key: "chest".to_string(),
                tint: "#ffffff".to_string(),
                rarity: item_def.rarity,
                label: format!("Rương: {}", item_def.name),
                age_ms: 0,
                auto_pickup_ms: AUTO_PICKUP_MS,
            });
        } else {
            self.loots.push(DroppedLoot {
                uid: loot_uid,
                x: drop_x,
                loot: LootKind::Item { item: rolled_item },
                sprite_key: item_def.sprite_key,
                tint: item_def.tint,
                rarity: item_def.rarity,
                label: item_def.name,
                age_ms: 0,
                auto_pickup_ms: AUTO_PICKUP_MS,
            });
        }
    }

    pub(crate) fn grant_exp(&mut self, amount: u64) {
        let cap = self.max_level_cap();
        if self.player.level >= cap {
            self.player.exp = self.player.exp_to_next.saturating_sub(1);
            return;
        }
        self.player.exp += amount;
        let mut leveled = false;
        while self.player.level < cap && self.player.exp >= self.player.exp_to_next {
            self.player.exp -= self.player.exp_to_next;
            self.player.level += 1;
            self.player.class_locked = true;
            self.player.skill_points += 1;
            self.player.exp_to_next = self.exp_curve_for(self.player.level);
            self.player.base_max_hp += 24;
            self.player.base_atk += 4;
            self.player.base_def += 2;
            self.player.base_crit_rate = (self.player.base_crit_rate + 0.005).min(0.35);

            let max_hp = self.derived_stats().max_hp;
            self.player.current_hp = max_hp;
            leveled = true;

            self.pending_events.push(CombatEvent::LevelUp {
                new_level: self.player.level,
                x: self.player.x,
            });
        }
        if self.player.level >= cap {
            self.player.exp = self.player.exp.min(self.player.exp_to_next.saturating_sub(1));
        }
        if leveled {
            self.bump_revision();
        }
    }

    fn tick_monsters(&mut self, dt_ms: u32, dt_sec: f32) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_x = self.player.x;
        let hero_stats = self.derived_stats();
        let total_monsters = self.monsters.len();

        struct IncomingHit {
            dmg: i32,
            attacker_uid: u64,
            attacker_x: f32,
            is_ranged: bool,
            vampiric: bool,
            color: String,
        }
        struct CompletedCast {
            caster_uid: u64,
            skill_id: String,
            from_x: f32,
            target_x: f32,
            caster_atk: i32,
            caster_max_hp: i32,
            is_boss: bool,
            def_id: String,
        }

        let mut incoming_hits: Vec<IncomingHit> = Vec::new();
        let mut completed_casts: Vec<CompletedCast> = Vec::new();
        let mut escaped_uids: Vec<(u64, f32)> = Vec::new();
        let mut dot_killed_uids: Vec<u64> = Vec::new();
        let mut dot_damage_events: Vec<(u64, f32, i32)> = Vec::new();
        let mut rng = rand::thread_rng();

        for m in &mut self.monsters {
            m.hit_flash_ms = m.hit_flash_ms.saturating_sub(dt_ms);
            m.slow_ms = m.slow_ms.saturating_sub(dt_ms);
            m.armor_break_ms = m.armor_break_ms.saturating_sub(dt_ms);

            // Frost Strike slows monster attack & movement by 30%
            let slow_mult = if m.slow_ms > 0 { 0.70_f32 } else { 1.0_f32 };
            let eff_cd_tick = ((dt_ms as f32) * slow_mult).round().max(1.0) as u32;
            m.cooldown_remaining_ms = m.cooldown_remaining_ms.saturating_sub(eff_cd_tick);
            m.skill_cooldown_ms = m.skill_cooldown_ms.saturating_sub(eff_cd_tick);

            // Venom Edge Poison DoT
            if m.poison_ms > 0 {
                m.poison_ms = m.poison_ms.saturating_sub(dt_ms);
                m.poison_accum_ms = m.poison_accum_ms.saturating_add(dt_ms);
                if m.poison_accum_ms >= 900 {
                    m.poison_accum_ms = 0;
                    let dmg = m.poison_dps.max(2);
                    m.hp -= dmg;
                    dot_damage_events.push((m.uid, m.x, dmg));
                }
            } else {
                m.poison_accum_ms = 0;
            }

            // Bleed Slash Stacking Bleed DoT
            if m.bleed_ms > 0 {
                m.bleed_ms = m.bleed_ms.saturating_sub(dt_ms);
                m.bleed_accum_ms = m.bleed_accum_ms.saturating_add(dt_ms);
                if m.bleed_accum_ms >= 850 {
                    m.bleed_accum_ms = 0;
                    let dmg = m.bleed_dps.max(2);
                    m.hp -= dmg;
                    dot_damage_events.push((m.uid, m.x, dmg));
                }
            } else {
                m.bleed_stacks = 0;
                m.bleed_accum_ms = 0;
            }

            if m.hp <= 0 {
                dot_killed_uids.push(m.uid);
                continue;
            }

            // Treasure Goblin flees from hero and escapes after 15s!
            if m.behavior == MonsterBehavior::Treasure {
                if let Some(ref mut rem) = m.escape_remaining_ms {
                    *rem = rem.saturating_sub(dt_ms);
                    if *rem == 0 {
                        escaped_uids.push((m.uid, m.x));
                        continue;
                    }
                }
                let away_dir = if m.x >= hero_x { 1.0 } else { -1.0 };
                let mut next_x = m.x + away_dir * m.move_speed * slow_mult * dt_sec;
                if next_x <= min_x + 4.0 {
                    next_x = min_x + 4.0;
                    m.facing = Facing::Right;
                } else if next_x >= max_x - 4.0 {
                    next_x = max_x - 4.0;
                    m.facing = Facing::Left;
                } else {
                    m.facing = if away_dir > 0.0 {
                        Facing::Right
                    } else {
                        Facing::Left
                    };
                }
                m.x = next_x;
                m.state = MonsterState::Flee;
                continue;
            }

            let dx = hero_x - m.x;
            m.facing = if dx >= 0.0 {
                Facing::Right
            } else {
                Facing::Left
            };

            // 1. Handle active Telegraph / Casting phase (0.6s-0.8s warning before release)
            if m.state == MonsterState::Casting {
                m.casting_remaining_ms = m.casting_remaining_ms.saturating_sub(dt_ms);
                if m.casting_remaining_ms == 0 {
                    if let Some(skill_id) = m.casting_skill_id.take() {
                        completed_casts.push(CompletedCast {
                            caster_uid: m.uid,
                            skill_id,
                            from_x: m.x,
                            target_x: m.casting_target_x,
                            caster_atk: m.atk,
                            caster_max_hp: m.max_hp,
                            is_boss: m.is_boss,
                            def_id: m.def_id.clone(),
                        });
                    }
                    m.casting_skill_name = None;
                    m.casting_skill_kind = None;
                    m.casting_color = None;
                    m.casting_total_ms = 0;
                    m.state = MonsterState::Chase;
                    m.skill_cooldown_ms = if m.is_boss {
                        if m.boss_enraged {
                            rng.gen_range(1600..=2600)
                        } else if m.hp * 2 <= m.max_hp {
                            rng.gen_range(2100..=3400)
                        } else {
                            rng.gen_range(3000..=5000)
                        }
                    } else if m.is_elite {
                        rng.gen_range(3800..=5600)
                    } else {
                        rng.gen_range(6500..=9500)
                    };
                }
                continue;
            }

            // 2. Check if ready to start telegraphing a tiered Monster Skill
            if m.skill_cooldown_ms == 0 && !m.skills.is_empty() {
                let boss_phase_ult_ready = m.is_boss && m.hp * 2 <= m.max_hp;
                let mut eligible: Vec<&MonsterSkillDef> = Vec::new();
                for sid in &m.skills {
                    let Some(sk) = self.monster_skills_map.get(sid) else {
                        continue;
                    };
                    if sk.kind == MonsterSkillKind::BossUltimate && !boss_phase_ult_ready {
                        continue;
                    }
                    if sk.kind == MonsterSkillKind::Shield && m.shield_hp > 0 {
                        continue;
                    }
                    if sk.kind == MonsterSkillKind::Summon && total_monsters >= 8 {
                        continue;
                    }
                    let req_range = sk.range.max(m.attack_range + 40.0);
                    if dx.abs() <= req_range {
                        eligible.push(sk);
                        // Boost Boss Ultimate weight when below 50% HP
                        if sk.kind == MonsterSkillKind::BossUltimate {
                            eligible.push(sk);
                            eligible.push(sk);
                        }
                    }
                }

                if !eligible.is_empty() {
                    let chosen = eligible[rng.gen_range(0..eligible.len())];
                    let tele_ms = if m.is_boss || m.is_elite {
                        chosen.telegraph_ms.clamp(600, 800)
                    } else {
                        chosen.telegraph_ms.clamp(520, 680)
                    };
                    m.state = MonsterState::Casting;
                    m.casting_skill_id = Some(chosen.id.clone());
                    m.casting_skill_name = Some(chosen.name.clone());
                    m.casting_skill_kind = Some(chosen.kind);
                    m.casting_color = Some(chosen.color.clone());
                    m.casting_remaining_ms = tele_ms;
                    m.casting_total_ms = tele_ms;
                    m.casting_target_x = hero_x;
                    continue;
                }
            }

            // 3. Standard Chase & Basic Attack
            if dx.abs() > m.attack_range {
                m.state = MonsterState::Chase;
                m.x = (m.x + dx.signum() * m.move_speed * slow_mult * dt_sec).clamp(min_x, max_x);
            } else {
                m.state = MonsterState::Attack;
                if m.cooldown_remaining_ms == 0 {
                    m.cooldown_remaining_ms = m.attack_cooldown_ms;
                    let raw = (m.atk as f32 - hero_stats.def as f32 * 0.48)
                        .max(m.atk as f32 * 0.22)
                        .max(1.0);
                    let dmg = (raw * rng.gen_range(0.9..=1.12)).round().max(1.0) as i32;
                    let is_ranged = matches!(
                        m.behavior,
                        MonsterBehavior::Ranged | MonsterBehavior::Flying
                    );
                    incoming_hits.push(IncomingHit {
                        dmg,
                        attacker_uid: m.uid,
                        attacker_x: m.x,
                        is_ranged,
                        vampiric: m.elite_trait == Some(EliteTrait::Vampiric)
                            || m.secondary_trait == Some(EliteTrait::Vampiric),
                        color: m.tint.clone(),
                    });
                }
            }
        }

        for (uid, mx, dmg) in dot_damage_events {
            self.pending_events.push(CombatEvent::Damage {
                target_uid: Some(uid),
                x: mx,
                amount: dmg,
                is_crit: false,
                is_player_hit: false,
                from_click: false,
            });
        }
        for uid in dot_killed_uids {
            if let Some(pos) = self.monsters.iter().position(|m| m.uid == uid) {
                let dead = self.monsters.remove(pos);
                self.handle_monster_killed(dead);
            }
        }

        if !escaped_uids.is_empty() {
            for (uid, ex) in escaped_uids {
                self.monsters.retain(|m| m.uid != uid);
                self.pending_events
                    .push(CombatEvent::GoblinEscaped { x: ex });
            }
        }

        for hit in incoming_hits {
            if hit.is_ranged {
                self.pending_events.push(CombatEvent::MonsterAttackVfx {
                    from_x: hit.attacker_x,
                    to_x: self.player.x,
                    color: hit.color,
                });
            }
            if hit.vampiric {
                if let Some(attacker) = self.monsters.iter_mut().find(|m| m.uid == hit.attacker_uid)
                {
                    let heal = ((hit.dmg as f32) * 0.35).round().max(2.0) as i32;
                    attacker.hp = (attacker.hp + heal).min(attacker.max_hp);
                }
            }
            if self.apply_damage_to_hero(hit.dmg) {
                break;
            }
        }

        // Execute completed telegraphed Monster Skills
        for cast in completed_casts {
            let Some(sk) = self.monster_skills_map.get(&cast.skill_id).cloned() else {
                continue;
            };
            self.execute_monster_skill(
                cast.caster_uid,
                &sk,
                cast.from_x,
                cast.target_x,
                cast.caster_atk,
                cast.caster_max_hp,
                cast.is_boss,
                &cast.def_id,
            );
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn execute_monster_skill(
        &mut self,
        caster_uid: u64,
        sk: &MonsterSkillDef,
        from_x: f32,
        target_x: f32,
        caster_atk: i32,
        caster_max_hp: i32,
        is_boss: bool,
        def_id: &str,
    ) {
        let min_x = 48.0_f32;
        let max_x = (self.playfield_width - 48.0).max(160.0);
        let hero_stats = self.derived_stats();

        self.pending_events.push(CombatEvent::MonsterSkillCast {
            kind: sk.kind,
            skill_name: sk.name.clone(),
            element: sk.element.clone(),
            color: sk.color.clone(),
            from_x,
            target_x,
            aoe_radius: sk.aoe_radius,
            is_boss_ult: sk.kind == MonsterSkillKind::BossUltimate,
        });

        let calc_dmg = |mult: f32| -> i32 {
            let raw_atk = (caster_atk as f32) * mult;
            let raw = (raw_atk - hero_stats.def as f32 * 0.45)
                .max(raw_atk * 0.25)
                .max(1.0);
            raw.round() as i32
        };

        match sk.kind {
            MonsterSkillKind::Shield => {
                let shield_amt = ((caster_max_hp as f32) * if is_boss { 0.16 } else { 0.28 })
                    .round()
                    .max(20.0) as i32;
                if let Some(m) = self.monsters.iter_mut().find(|m| m.uid == caster_uid) {
                    m.shield_hp = shield_amt;
                    m.max_shield_hp = shield_amt;
                }
            }
            MonsterSkillKind::Summon => {
                if self.monsters.len() < 8 {
                    let zone_mon_id = self
                        .zones_map
                        .get(&self.active_zone_id)
                        .and_then(|z| z.monster_ids.first().cloned())
                        .unwrap_or_else(|| def_id.to_string());
                    if let Some(mdef) = self.monsters_map.get(&zone_mon_id).cloned() {
                        let count = if is_boss { 2 } else { 1 };
                        for i in 0..count {
                            if self.monsters.len() >= 8 {
                                break;
                            }
                            let offset = if i == 0 { -28.0 } else { 28.0 };
                            let sx = (from_x + offset).clamp(min_x, max_x);
                            self.spawn_monster_from_def(mdef.clone(), false, true, Some(sx));
                        }
                    }
                }
            }
            MonsterSkillKind::GroundTrap => {
                while self.ground_traps.len() >= 6 {
                    self.ground_traps.remove(0);
                }
                let trap_uid = self.alloc_uid();
                let dmg_tick = calc_dmg(sk.damage_mult.max(0.35));
                self.ground_traps.push(GroundTrap {
                    uid: trap_uid,
                    x: target_x.clamp(min_x, max_x),
                    radius: sk.aoe_radius.clamp(30.0, 64.0),
                    element: sk.element.clone(),
                    color: sk.color.clone(),
                    damage_per_tick: dmg_tick,
                    tick_accum_ms: 400,
                    remaining_ms: 4500,
                    max_ms: 4500,
                });
            }
            MonsterSkillKind::DashKnockback => {
                let dir = if target_x >= from_x { 1.0 } else { -1.0 };
                if let Some(m) = self.monsters.iter_mut().find(|m| m.uid == caster_uid) {
                    m.x = (target_x - dir * 18.0).clamp(min_x, max_x);
                }
                if (self.player.x - target_x).abs() <= sk.aoe_radius + 48.0 {
                    self.player.x = (self.player.x + dir * 36.0).clamp(min_x, max_x);
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                }
            }
            MonsterSkillKind::LifeDrain => {
                if (self.player.x - from_x).abs() <= sk.range + 45.0 {
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                    if let Some(m) = self.monsters.iter_mut().find(|m| m.uid == caster_uid) {
                        let heal = ((dmg as f32) * 1.5).round().max(8.0) as i32;
                        m.hp = (m.hp + heal).min(m.max_hp);
                    }
                }
            }
            MonsterSkillKind::Beam => {
                let dir = if target_x >= from_x { 1.0 } else { -1.0 };
                let hero_rel = (self.player.x - from_x) * dir;
                if hero_rel >= -18.0 && hero_rel <= sk.range + 20.0 {
                    let dmg = calc_dmg(sk.damage_mult);
                    self.apply_damage_to_hero(dmg);
                }
            }
            MonsterSkillKind::MeleeSlam
            | MonsterSkillKind::Projectile
            | MonsterSkillKind::RainAoe
            | MonsterSkillKind::BossUltimate => {
                let center = if sk.kind == MonsterSkillKind::MeleeSlam {
                    from_x
                } else {
                    target_x
                };
                let hit_radius = if sk.kind == MonsterSkillKind::Projectile {
                    sk.aoe_radius + 40.0
                } else {
                    sk.aoe_radius + 24.0
                };
                if (self.player.x - center).abs() <= hit_radius {
                    let mut dmg = calc_dmg(sk.damage_mult);
                    if self.is_melee_class()
                        && matches!(
                            sk.kind,
                            MonsterSkillKind::MeleeSlam
                                | MonsterSkillKind::RainAoe
                                | MonsterSkillKind::BossUltimate
                        )
                    {
                        let mult = self.catalog.balance.combat_balance.melee_aoe_damage_mult;
                        dmg = ((dmg as f32) * mult).round().max(1.0) as i32;
                    }
                    self.apply_damage_to_hero(dmg);
                }
            }
        }
    }

    fn tick_ground_traps(&mut self, dt_ms: u32) {
        if self.ground_traps.is_empty() {
            return;
        }
        let hero_x = self.player.x;
        let hero_alive = self.player.respawn_remaining_ms == 0;
        let melee_mult = if self.is_melee_class() {
            self.catalog.balance.combat_balance.melee_trap_damage_mult
        } else {
            1.0
        };
        let mut trap_hits: Vec<i32> = Vec::new();

        for trap in &mut self.ground_traps {
            trap.remaining_ms = trap.remaining_ms.saturating_sub(dt_ms);
            trap.tick_accum_ms = trap.tick_accum_ms.saturating_add(dt_ms);
            if trap.tick_accum_ms >= 750 {
                trap.tick_accum_ms = 0;
                if hero_alive && (hero_x - trap.x).abs() <= trap.radius {
                    let eff = ((trap.damage_per_tick as f32) * melee_mult).round().max(1.0) as i32;
                    trap_hits.push(eff);
                }
            }
        }
        self.ground_traps.retain(|t| t.remaining_ms > 0);

        for dmg in trap_hits {
            if self.apply_damage_to_hero(dmg) {
                break;
            }
        }
    }

    /// Applies incoming damage to Hero, triggers rage gain, flash, and death penalty if HP <= 0.
    /// Returns `true` if Hero died from this hit.
    fn apply_damage_to_hero(&mut self, dmg: i32) -> bool {
        if self.player.respawn_remaining_ms > 0 || dmg <= 0 {
            return false;
        }
        let stats = self.derived_stats();

        // V6.0 Shadow Hunter / Dodge check
        if stats.dodge_rate > 0.0 && rand::thread_rng().gen::<f32>() < stats.dodge_rate {
            return false;
        }

        // V6.0 Mythic UndyingWill active window: immune to lethal damage for 2.5s!
        if self.player.undying_active_ms > 0 {
            self.player.current_hp = self.player.current_hp.max(1);
            return false;
        }

        self.in_combat_ms = 5500;
        self.player.current_hp -= dmg;
        self.player.rage = (self.player.rage + 6.0 * RAGE_GAIN_MULT).min(100.0);
        self.hero_hit_flash_ms = 90;

        self.pending_events.push(CombatEvent::Damage {
            target_uid: None,
            x: self.player.x,
            amount: dmg,
            is_crit: false,
            is_player_hit: true,
            from_click: false,
        });

        // Paladin (20%) & Mythic PvpThorns (15% PvE) reflect damage back onto closest monster
        let mut reflect_pct = 0.0_f32;
        if self.player.advanced_class.as_deref() == Some("paladin") {
            reflect_pct += 0.20;
        }
        if stats
            .active_mythic_passives
            .contains(&MythicPassive::PvpThorns)
        {
            reflect_pct += 0.15;
        }
        if reflect_pct > 0.0 && !self.monsters.is_empty() {
            let hx = self.player.x;
            if let Some((pos, _)) = self
                .monsters
                .iter()
                .enumerate()
                .min_by(|(_, a), (_, b)| (a.x - hx).abs().total_cmp(&(b.x - hx).abs()))
            {
                let ref_dmg = ((dmg as f32) * reflect_pct).round().max(2.0) as i32;
                let uid = self.monsters[pos].uid;
                let mx = self.monsters[pos].x;
                self.monsters[pos].hp -= ref_dmg;
                self.pending_events.push(CombatEvent::Damage {
                    target_uid: Some(uid),
                    x: mx,
                    amount: ref_dmg,
                    is_crit: false,
                    is_player_hit: false,
                    from_click: false,
                });
                if self.monsters[pos].hp <= 0 {
                    let dead = self.monsters.remove(pos);
                    self.handle_monster_killed(dead);
                }
            }
        }

        if self.player.current_hp <= 0 {
            // V6.0 Mythic UndyingWill trigger: survive at 1 HP for 2.5s (60s CD)!
            if self.player.undying_cooldown_ms == 0
                && stats
                    .active_mythic_passives
                    .contains(&MythicPassive::UndyingWill)
            {
                self.player.current_hp = 1;
                self.player.undying_active_ms = 2_500;
                self.player.undying_cooldown_ms = 60_000;
                self.pending_events.push(CombatEvent::QuestBanner {
                    x: self.player.x,
                    label: "🔥 Ý CHÍ BẤT TỬ: SỐNG SÓT 1 HP (2.5s)!".to_string(),
                    color: "#dc2626".to_string(),
                });
                return false;
            }

            if self.active_dungeon.is_some() {
                self.exit_dungeon(Some(
                    "💀 Thất bại trong Hầm Ngục — Đã trở về bản đồ an toàn!".to_string(),
                ));
                return true;
            }
            self.player.current_hp = 0;
            self.player.respawn_remaining_ms = HERO_RESPAWN_DURATION_MS;
            self.threat_level = self.threat_level.saturating_sub(2);
            self.threat_timer_ms = THREAT_STEP_INTERVAL_MS;
            let gold_lost = ((self.player.gold as f64) * 0.05).round() as u64;
            self.player.gold = self.player.gold.saturating_sub(gold_lost);
            self.pending_events.push(CombatEvent::HeroDied {
                x: self.player.x,
                gold_lost,
                respawn_ms: HERO_RESPAWN_DURATION_MS,
            });
            return true;
        }
        false
    }

    fn tick_loot_auto_pickup(&mut self, dt_ms: u32) {
        let mut ready_uids = Vec::new();
        for l in &mut self.loots {
            l.age_ms = l.age_ms.saturating_add(dt_ms);
            if l.age_ms >= l.auto_pickup_ms {
                ready_uids.push(l.uid);
            }
        }
        for uid in ready_uids {
            self.pickup_loot(uid);
        }
    }

    // ========================================================================
    // Interactive Actions & Economy Commands
    // ========================================================================

    pub fn click_monster(&mut self, monster_uid: u64) -> bool {
        if self.player.respawn_remaining_ms > 0 {
            return false;
        }
        if !self.monsters.iter().any(|m| m.uid == monster_uid) {
            return false;
        }
        self.perform_hero_attack(monster_uid, true);
        true
    }

    pub fn pickup_loot(&mut self, loot_uid: u64) -> bool {
        let Some(pos) = self.loots.iter().position(|l| l.uid == loot_uid) else {
            return false;
        };
        let dropped = self.loots.remove(pos);
        let mut final_label = dropped.label.clone();

        match dropped.loot {
            LootKind::Gold { amount } => {
                self.player.gold += amount;
            }
            LootKind::Item { item } => {
                self.add_item_or_salvage(item, &mut final_label);
            }
            LootKind::Chest { item, bonus_gold } => {
                self.player.gold += bonus_gold;
                self.add_item_or_salvage(item, &mut final_label);
            }
        }

        self.pending_events.push(CombatEvent::LootPickedUp {
            uid: dropped.uid,
            x: dropped.x,
            label: final_label,
            rarity: dropped.rarity,
        });
        true
    }

    pub(crate) fn add_item_or_salvage(&mut self, item: InventoryItem, label_out: &mut String) {
        if self.player.inventory.len() < self.player.inventory_capacity {
            self.player.inventory.push(item);
            self.bump_revision();
        } else {
            let salvage = (self.item_sell_price(&item) / 3).max(4);
            self.player.gold += salvage;
            *label_out = format!("Kho đầy (+{}🪙)", salvage);
        }
    }

}
