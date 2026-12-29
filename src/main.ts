import "./styles.css";
import { assetManifest } from "./canvas/assetManifest";
import { TaskbarRenderer } from "./canvas/taskbarRenderer";
import { isTauriRuntime, tauriBridge } from "./tauriBridge";
import type { DockMetrics, GameCatalog, GameSnapshot, HitRect } from "./types";
import { PopupUI } from "./ui/popupUI";
import { isTypingInInput, matchesHotkeyEvent } from "./ui/windowController";

let currentMetrics: DockMetrics = {
  width: window.innerWidth || 1920,
  height: window.innerHeight || 110,
  taskbar_height: 40,
  dpi_scale: window.devicePixelRatio || 1,
  popup_open: false,
};

let lastHeroX = 320;
let lastHitboxPushAt = 0;

/**
 * Lightweight browser preview simulation when running `npm run dev` outside Tauri.
 */
function createBrowserPreviewMock(catalog: GameCatalog) {
  let paused = false;
  let heroX = 260;
  let cd = 0;

  const loadouts: GameSnapshot["player"]["class_loadouts"] = {};
  for (const c of catalog.classes) {
    loadouts[c.id] = {
      active_skills: [...c.default_active_skills],
      ultimate_skill: c.default_ultimate_skill,
    };
  }

  const snap: GameSnapshot = {
    player: {
      name: "Chiến Binh Taskbar",
      class_id: "knight",
      level: 1,
      exp: 24,
      exp_to_next: 150,
      gold: 350,
      current_hp: 150,
      rage: 45,
      ultimate_cooldown_ms: 0,
      auto_ultimate: true,
      base_max_hp: 120,
      base_atk: 14,
      base_def: 4,
      base_crit_rate: 0.14,
      base_crit_damage: 1.85,
      x: heroX,
      facing: "right",
      anim_state: "run",
      equipment: {
        weapon: {
          instance_id: "itm_1",
          item_id: "wooden_sword",
          enhance_level: 0,
          affixes: [],
          weapon_passive: null,
          locked: false,
        },
        armor: null,
        helmet: null,
        boots: null,
        ring: null,
        amulet: null,
      },
      inventory: [
        {
          instance_id: "itm_2",
          item_id: "cloth_tunic",
          enhance_level: 0,
          affixes: [],
          weapon_passive: null,
          locked: false,
        },
        {
          instance_id: "itm_3",
          item_id: "steel_longsword",
          enhance_level: 7,
          affixes: [{ kind: "lifesteal", value: 0.025 }],
          weapon_passive: "chain_lightning",
          locked: false,
        },
      ],
      inventory_capacity: 20,
      class_loadouts: loadouts,
      skill_points: 2,
      skill_levels: {},
      talents: { might: 0, vitality: 0, fortune: 0, agility: 0 },
      consumables: {
        small_potions: 2,
        large_potions: 1,
        potion_cooldown_ms: 0,
        atk_buff_remaining_ms: 0,
        luck_buff_remaining_ms: 0,
      },
      bounties: [
        {
          id: "bty_1",
          kind: "kill_monsters",
          title: "Hạ gục 25 quái vật",
          progress: 3,
          target: 25,
          reward_kind: "gold",
          reward_amount: 175,
          reward_label: "+175 Vàng",
          claimed: false,
        },
      ],
      buff_remaining_ms: 0,
      respawn_remaining_ms: 0,
      total_kills: 3,
      total_clicks: 0,
    },
    derived_stats: {
      max_hp: 150,
      atk: 23,
      def: 6,
      crit_rate: 0.16,
      crit_damage: 1.85,
      speed: 1.0,
      attack_range: 42,
      lifesteal: 0,
      gold_find: 0,
      magic_find: 0,
      cdr: 0,
      weapon_compatible: true,
      weapon_warning: null,
      weapon_resonance: "Kiếm • Cộng hưởng Hiệp Sĩ (+15% ATK & DEF)",
      equipped_weapon_type: "sword",
      equipped_weapon_passive: null,
      equipped_weapon_enhance: 0,
      active_sets: [],
      ult_damage_mult: 1.0,
      summon_hp_mult: 1.0,
      summon_speed_mult: 1.0,
      summon_atk_mult: 1.0,
      armor_pen: 0,
    },
    active_zone_id: catalog.zones[0]?.id ?? "slime_forest",
    monsters: [
      {
        uid: 1,
        def_id: "slime_green",
        name: "Nấm Rừng Phát Sáng",
        sprite_key: "mushroom",
        element: "nature",
        behavior: "melee",
        tint: "#ffffff",
        scale: 1,
        y_offset: 0,
        level: 1,
        x: 420,
        facing: "left",
        hp: 48,
        max_hp: 48,
        shield_hp: 0,
        max_shield_hp: 0,
        atk: 7,
        def: 2,
        move_speed: 28,
        attack_range: 30,
        attack_cooldown_ms: 1350,
        cooldown_remaining_ms: 700,
        hit_flash_ms: 0,
        state: "chase",
        is_boss: false,
        boss_phase: 0,
        boss_enraged: false,
        is_elite: false,
        elite_trait: null,
        escape_remaining_ms: null,
        is_mini_split: false,
        skills: ["forest_root_slam"],
        skill_cooldown_ms: 5000,
        casting_skill_id: null,
        casting_skill_name: null,
        casting_skill_kind: null,
        casting_color: null,
        casting_remaining_ms: 0,
        casting_total_ms: 0,
        casting_target_x: 420,
        slow_ms: 0,
        poison_ms: 0,
        poison_dps: 0,
        poison_accum_ms: 0,
        bleed_ms: 0,
        bleed_stacks: 0,
        bleed_dps: 0,
        bleed_accum_ms: 0,
        armor_break_ms: 0,
      },
    ],
    summons: [],
    loots: [],
    ground_traps: [],
    skill_cooldowns: {},
    environment: { visible: true, opacity: 0.65, brightness: 1.0 },
    vfx_settings: { fullscreen_enabled: true, vfx_opacity: 0.3, focus_mode: false },
    shop: {
      level: 1,
      max_level: 10,
      offers: [],
      refresh_remaining_ms: 600000,
      refresh_cost: 55,
      upgrade_cost: 260,
      sell_bonus_pct: 0,
      potion_cost: 35,
      small_potion_cost: 35,
      large_potion_cost: 79,
      buff_cost: 139,
      luck_buff_cost: 156,
      mystery_box_cost: 243,
    },
    threat_level: 0,
    threat_next_ms: 300000,
    time_phase: { id: "dawn", name: "Bình Minh", bonus_desc: "+20% EXP", hour: 9 },
    boss_spawn_remaining_ms: 900000,
    inventory_expand_cost: 150,
    events: [],
    paused: false,
    playfield_width: window.innerWidth || 1920,
    hero_hit_flash_ms: 0,
  };

  return {
    getSnapshot: () => ({ ...snap, events: [] }),
    tick(dtMs: number) {
      snap.events = [];
      snap.paused = paused;
      if (paused) return snap;

      cd = Math.max(0, cd - dtMs);
      const m = snap.monsters[0];
      if (m) {
        m.hit_flash_ms = Math.max(0, m.hit_flash_ms - dtMs);
        const dx = m.x - heroX;
        if (Math.abs(dx) > snap.derived_stats.attack_range) {
          heroX += Math.sign(dx) * 68 * (dtMs / 1000);
          snap.player.anim_state = "run";
        } else if (cd === 0) {
          cd = 820;
          snap.player.anim_state = "attack";
          snap.player.rage = Math.min(100, snap.player.rage + 12);
          m.hp -= 16;
          m.hit_flash_ms = 80;
          snap.events.push({
            type: "damage",
            target_uid: m.uid,
            x: m.x,
            amount: 16,
            is_crit: false,
            is_player_hit: false,
            from_click: false,
          });
          if (m.hp <= 0) {
            m.hp = m.max_hp;
            m.x = 180 + Math.random() * Math.max(220, (window.innerWidth || 900) - 260);
            snap.player.gold += 5;
            snap.player.exp += 8;
            snap.player.total_kills += 1;
          }
        }
        snap.player.x = heroX;
        snap.player.facing = dx >= 0 ? "right" : "left";
      }
      return snap;
    },
    clickMonster(uid: number) {
      snap.events = [];
      const m = snap.monsters.find((item) => item.uid === uid);
      if (m) {
        m.hp = Math.max(1, m.hp - 34);
        m.hit_flash_ms = 80;
        snap.player.anim_state = "attack";
        snap.events.push({
          type: "damage",
          target_uid: m.uid,
          x: m.x,
          amount: 34,
          is_crit: true,
          is_player_hit: false,
          from_click: true,
        });
      }
      return snap;
    },
    setPaused(next: boolean) {
      paused = next;
      snap.paused = next;
      return snap;
    },
  };
}

async function bootstrap(): Promise<void> {
  const stageEl = document.getElementById("taskbar-stage");
  const popupLayerEl = document.getElementById("popup-layer");
  if (!stageEl || !popupLayerEl) {
    throw new Error("Missing #taskbar-stage or #popup-layer mount containers");
  }

  const catalog = await tauriBridge.getGameData();
  const previewMock = isTauriRuntime() ? null : createBrowserPreviewMock(catalog);

  let renderer!: TaskbarRenderer;
  let popup!: PopupUI;

  const pushInteractiveHitboxes = (force = false) => {
    if (!isTauriRuntime() || !renderer) return;
    const now = performance.now();
    if (!force && now - lastHitboxPushAt < 80) return;
    lastHitboxPushAt = now;

    const rects = renderer.getEntityHitboxes();
    const popupRect = popup?.getCurrentRect() ?? null;
    if (popupRect) {
      rects.push(popupRect);
    }
    void tauriBridge.updateHitboxes(rects);
  };

  let currentSnapshot: GameSnapshot | null = null;

  const applyAll = (snap: GameSnapshot) => {
    currentSnapshot = snap;
    lastHeroX = snap.player.x;
    renderer.applySnapshot(snap);
    popup.updateSnapshot(snap);
    pushInteractiveHitboxes(false);
  };

  const applyDeltaPacket = (packet: import("./types").GameTickPacket) => {
    const d = packet.delta;
    if (packet.full_snapshot) {
      applyAll({ ...packet.full_snapshot, events: d.events });
      return;
    }
    if (!currentSnapshot) return;
    // Patch dynamic 30Hz fields in-place without re-serializing heavy inventory/shop/bounties!
    const base = currentSnapshot;
    const p = base.player;
    p.x = d.player_x;
    p.facing = d.player_facing;
    p.anim_state = d.player_anim_state;
    p.current_hp = d.current_hp;
    p.exp = d.exp;
    p.gold = d.gold;
    p.rage = d.rage;
    p.ultimate_cooldown_ms = d.ultimate_cooldown_ms;
    p.respawn_remaining_ms = d.respawn_remaining_ms;
    p.consumables.atk_buff_remaining_ms = d.atk_buff_remaining_ms;
    p.consumables.luck_buff_remaining_ms = d.luck_buff_remaining_ms;
    p.consumables.potion_cooldown_ms = d.potion_cooldown_ms;
    p.total_kills = d.total_kills;
    p.total_clicks = d.total_clicks;
    base.monsters = d.monsters;
    base.summons = d.summons;
    base.loots = d.loots;
    base.ground_traps = d.ground_traps;
    base.skill_cooldowns = d.skill_cooldowns;
    base.threat_level = d.threat_level;
    base.threat_next_ms = d.threat_next_ms;
    base.boss_spawn_remaining_ms = d.boss_spawn_remaining_ms;
    base.shop.refresh_remaining_ms = d.shop_refresh_remaining_ms;
    base.active_dungeon = d.active_dungeon;
    base.portal_active = d.portal_active;
    base.portal_target_zone_name = d.portal_target_zone_name;
    base.lan_pvp = d.lan_pvp;
    if (typeof d.pet_x === "number") base.pet_x = d.pet_x;
    if (d.pet_facing) base.pet_facing = d.pet_facing;
    if (p.pomodoro) {
      if (typeof d.pomodoro_active === "boolean") p.pomodoro.active = d.pomodoro_active;
      if (typeof d.pomodoro_remaining_ms === "number") {
        p.pomodoro.remaining_ms = d.pomodoro_remaining_ms;
      }
    }
    base.events = d.events;
    base.paused = d.paused;
    base.playfield_width = d.playfield_width;
    base.hero_hit_flash_ms = d.hero_hit_flash_ms;
    base.state_revision = d.state_revision;

    lastHeroX = p.x;
    renderer.applySnapshot(base);
    popup.updateSnapshot(base);
    pushInteractiveHitboxes(false);
  };

  const openPopupAt = (heroX: number) => {
    const screenH = Math.max(window.screen?.availHeight || 0, window.innerHeight || 0, 760);
    if (isTauriRuntime()) {
      popup.updateMetrics(currentMetrics.width, screenH, currentMetrics.taskbar_height);
    }
    const plannedRect = popup.openAt(heroX);
    renderer?.setPopupOpen(true);
    void tauriBridge.setPopupState(true, popup.extraWindowHeight, plannedRect).then((metrics) => {
      if (metrics) {
        currentMetrics = metrics;
        renderer.resize(metrics.width, metrics.height, metrics.taskbar_height);
        popup.updateMetrics(metrics.width, metrics.height, metrics.taskbar_height);
        pushInteractiveHitboxes(true);
      }
    });
    pushInteractiveHitboxes(true);
  };

  const closePopup = () => {
    popup.close();
    renderer?.setPopupOpen(false);
    void tauriBridge.setPopupState(false, 0, null).then((metrics) => {
      if (metrics) {
        currentMetrics = metrics;
        renderer.resize(metrics.width, metrics.height, metrics.taskbar_height);
        popup.updateMetrics(metrics.width, metrics.height, metrics.taskbar_height);
        pushInteractiveHitboxes(true);
      }
    });
    pushInteractiveHitboxes(true);
  };

  const togglePopup = () => {
    if (popup.opened) {
      closePopup();
    } else {
      openPopupAt(lastHeroX);
    }
  };

  const updateLanInSnapshot = (lanState: import("./types").LanPvpState) => {
    if (currentSnapshot) {
      currentSnapshot = { ...currentSnapshot, lan_pvp: lanState };
      popup.updateSnapshot(currentSnapshot);
    }
    return lanState;
  };

  popup = new PopupUI(popupLayerEl, {
    onClose: closePopup,
    onExitApp: async () => {
      await tauriBridge.exitApp();
    },
    onSelectClass: async (classId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.selectClass(classId));
    },
    onSetSkillLoadout: async (classId, activeSkills, ultimateSkill) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.setSkillLoadout(classId, activeSkills, ultimateSkill));
    },
    onCastUltimate: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.castUltimate());
    },
    onSetAutoUltimate: async (enabled) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.setAutoUltimate(enabled));
    },
    onSetEnvironment: async (visible, opacity, brightness) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.setEnvironmentSettings(visible, opacity, brightness));
    },
    onSetVfxSettings: async (
      fullscreenEnabled,
      vfxOpacity,
      focusMode,
      showWingsAura,
      bossKeyHotkey
    ) => {
      if (!isTauriRuntime()) return;
      applyAll(
        await tauriBridge.setVfxSettings(
          fullscreenEnabled,
          vfxOpacity,
          focusMode,
          showWingsAura,
          bossKeyHotkey
        )
      );
    },
    onEquip: async (instanceId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.equipItem(instanceId));
    },
    onUnequip: async (slot) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.unequipSlot(slot));
    },
    onEnhanceItem: async (instanceId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.enhanceItem(instanceId);
      applyAll(out.snapshot);
      return out.message;
    },
    onEnhanceEquipped: async (slot) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.enhanceEquipped(slot);
      applyAll(out.snapshot);
      return out.message;
    },
    onReforgeItem: async (instanceId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.reforgeItem(instanceId));
    },
    onReforgeEquipped: async (slot) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.reforgeEquipped(slot));
    },
    onUpgradeSkill: async (skillId, useGold) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.upgradeSkill(skillId, useGold));
    },
    onUpgradeTalent: async (branch, useGold) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.upgradeTalent(branch, useGold));
    },
    onToggleLockItem: async (instanceId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.toggleLockItem(instanceId));
    },
    onSell: async (instanceId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.sellItem(instanceId));
    },
    onSellByRarity: async (rarity) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.sellByRarity(rarity));
    },
    onSellSelected: async (instanceIds) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.sellSelectedItems(instanceIds));
    },
    onExpandInventory: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.expandInventory());
    },
    onBuyShopOffer: async (offerId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyShopOffer(offerId));
    },
    onRefreshShop: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.refreshShop());
    },
    onUpgradeShop: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.upgradeShop());
    },
    onBuySmallPotion: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buySmallPotion());
    },
    onBuyLargePotion: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyLargePotion());
    },
    onBuyBuff: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyBuff());
    },
    onBuyLuckBuff: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyLuckBuff());
    },
    onBuyMysteryBox: async (classFocused) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.buyMysteryBox(classFocused);
      applyAll(out.snapshot);
      return out.message;
    },
    onBuyDungeonKey: async () => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.buyDungeonKey();
      applyAll(out.snapshot);
      return out.message;
    },
    onClaimBounty: async (bountyId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.claimBounty(bountyId);
      applyAll(out.snapshot);
      return out.message;
    },
    onSummonBoss: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.summonWorldBoss());
    },
    onSelectZone: async (zoneId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.selectZone(zoneId));
    },
    onEnterPortal: async () => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.enterPortal();
      applyAll(out.snapshot);
      return out.message;
    },
    onRebirth: async (nextBaseClass, nextAdvancedClass) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.rebirth(nextBaseClass, nextAdvancedClass);
      applyAll(out.snapshot);
      return out.message;
    },
    onCraftRelic: async (itemId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.craftRelic(itemId);
      applyAll(out.snapshot);
      return out.message;
    },
    onEnterDungeon: async (kind, tier) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.enterDungeon(kind, tier);
      applyAll(out.snapshot);
      return out.message;
    },
    onExitDungeon: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.exitDungeon());
    },
    onLanHost: async (port) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanHostRoom(port));
    },
    onLanHostCoop: async (kind, tier, port) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanHostCoop(kind, tier, port));
    },
    onLanStartCoop: async () => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.lanStartCoop();
      applyAll(out.snapshot);
      return out.message;
    },
    onLanJoin: async (addr) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanJoinRoom(addr));
    },
    onLanReady: async (ready) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanSetReady(ready));
    },
    onLanLeave: async () => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanLeaveRoom());
    },
    onLanRefresh: async () => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanGetState());
    },
    onLanTradeOpen: async () => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanTradeOpen());
    },
    onLanTradeSetOffer: async (instanceIds, gold) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanTradeSetOffer(instanceIds, gold));
    },
    onLanTradeLock: async (locked) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanTradeLock(locked));
    },
    onLanTradeConfirm: async () => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanTradeConfirm());
    },
    onLanTradeCancel: async () => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.lanTradeCancel());
    },
    onExportGhostCode: async () => {
      if (!isTauriRuntime()) return "TRPG7:PREVIEW";
      return tauriBridge.exportGhostCode();
    },
    onImportGhostDuel: async (code) => {
      if (!isTauriRuntime()) throw "Chỉ khả dụng trong bản Windows (.exe)";
      return updateLanInSnapshot(await tauriBridge.importGhostDuel(code));
    },
    onSalvageItem: async (instanceId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.salvageItem(instanceId);
      applyAll(out.snapshot);
      return out.message;
    },
    onSalvageByRarity: async (rarity) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.salvageByRarity(rarity);
      applyAll(out.snapshot);
      return out.message;
    },
    onCraftTargetWeapon: async (weaponType) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.craftTargetWeapon(weaponType);
      applyAll(out.snapshot);
      return out.message;
    },
    onSocketGem: async (instanceId, slot, kind, grade) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.socketGem(instanceId, slot, kind, grade);
      applyAll(out.snapshot);
      return out.message;
    },
    onUnsocketGem: async (instanceId, slot, socketIdx) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.unsocketGem(instanceId, slot, socketIdx);
      applyAll(out.snapshot);
      return out.message;
    },
    onFuseGems: async (kind, grade) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.fuseGems(kind, grade);
      applyAll(out.snapshot);
      return out.message;
    },
    onUnlockPet: async (petId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.unlockPet(petId);
      applyAll(out.snapshot);
      return out.message;
    },
    onEquipPet: async (petId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.equipPet(petId);
      applyAll(out.snapshot);
      return out.message;
    },
    onFeedPet: async (petId, instanceId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.feedPet(petId, instanceId);
      applyAll(out.snapshot);
      return out.message;
    },
    onFeedPetSurplus: async (petId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.feedPetSurplus(petId);
      applyAll(out.snapshot);
      return out.message;
    },
    onFeedPetEssence: async (petId, essenceAmount) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.feedPetEssence(petId, essenceAmount);
      applyAll(out.snapshot);
      return out.message;
    },
    onEquipWing: async (wingId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.equipWing(wingId);
      applyAll(out.snapshot);
      return out.message;
    },
    onEquipTitle: async (titleId) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.equipTitle(titleId);
      applyAll(out.snapshot);
      return out.message;
    },
    onClaimOfflineReward: async () => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.claimOfflineReward();
      applyAll(out.snapshot);
      return out.message;
    },
    onStartPomodoro: async (minutes) => {
      if (!isTauriRuntime()) return "Preview mode";
      const out = await tauriBridge.startPomodoro(minutes);
      applyAll(out.snapshot);
      return out.message;
    },
    onStopPomodoro: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.stopPomodoro());
    },
    onTogglePause: async (paused) => {
      const snap = previewMock
        ? previewMock.setPaused(paused)
        : await tauriBridge.setPaused(paused);
      applyAll(snap);
    },
    onManualSave: async () => {
      await tauriBridge.saveNow();
    },
    onBoundsChange: (rect: HitRect | null) => {
      void tauriBridge.updatePopupRect(rect);
      pushInteractiveHitboxes(true);
    },
    onSetPanelToggleHotkey: (hotkey: string) => {
      void tauriBridge.setPanelToggleHotkey(hotkey);
    },
  });
  popup.setCatalog(catalog);

  renderer = new TaskbarRenderer(stageEl, {
    onHeroClick: (heroX: number) => {
      if (popup.opened) {
        closePopup();
      } else {
        openPopupAt(heroX);
      }
    },
    onMonsterClick: async (uid: number) => {
      const snap = previewMock
        ? previewMock.clickMonster(uid)
        : await tauriBridge.clickMonster(uid);
      applyAll(snap);
    },
    onLootClick: async (uid: number) => {
      if (previewMock) return;
      applyAll(await tauriBridge.pickupLoot(uid));
    },
    onPortalClick: async () => {
      if (!isTauriRuntime()) return;
      try {
        const out = await tauriBridge.enterPortal();
        applyAll(out.snapshot);
        popup.showToast(out.message);
      } catch {
        // Ignore if portal not yet unlocked
      }
    },
    onTogglePanel: togglePopup,
  });
  renderer.setCatalog(catalog);

  await renderer.init(currentMetrics.width, currentMetrics.height, currentMetrics.taskbar_height);
  popup.refreshSprites();
  popup.updateMetrics(currentMetrics.width, currentMetrics.height, currentMetrics.taskbar_height);

  // Refresh UI icons/portraits lazily as v8 manifest sheets finish streaming in
  let spriteRefreshTimer: number | null = null;
  assetManifest.onAssetLoaded(() => {
    if (spriteRefreshTimer !== null) return;
    spriteRefreshTimer = window.setTimeout(() => {
      spriteRefreshTimer = null;
      popup.refreshSprites();
    }, 180);
  });

  window.addEventListener("keydown", (e) => {
    if (popup.isRecordingHotkey()) {
      popup.handleHotkeyRecordEvent(e);
      return;
    }
    if (isTypingInInput(e.target)) {
      return;
    }
    if (matchesHotkeyEvent(e, popup.getToggleHotkey())) {
      e.preventDefault();
      togglePopup();
      return;
    }
    if (e.key === "Escape" && popup.opened) {
      e.preventDefault();
      closePopup();
    } else if (
      (e.key === "r" || e.key === "R") &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      !e.metaKey &&
      isTauriRuntime()
    ) {
      void tauriBridge.castUltimate().then(applyAll).catch(() => {});
    }
  });

  window.addEventListener("resize", () => {
    currentMetrics.width = window.innerWidth;
    currentMetrics.height = window.innerHeight;
    renderer.resize(currentMetrics.width, currentMetrics.height, currentMetrics.taskbar_height);
    popup.updateMetrics(currentMetrics.width, currentMetrics.height, currentMetrics.taskbar_height);
    pushInteractiveHitboxes(true);
  });

  if (isTauriRuntime()) {
    await tauriBridge.onDockMetricsChanged((metrics) => {
      currentMetrics = metrics;
      renderer.resize(metrics.width, metrics.height, metrics.taskbar_height);
      popup.updateMetrics(metrics.width, metrics.height, metrics.taskbar_height);
      pushInteractiveHitboxes(true);
    });

    await tauriBridge.onVisibilityChanged((payload) => {
      renderer.setRenderingActive(payload.visible);
    });

    await tauriBridge.onTrayOpenPopup(() => {
      openPopupAt(lastHeroX);
    });

    await tauriBridge.onToggleDetailPanel(() => {
      togglePopup();
    });

    void tauriBridge.setPanelToggleHotkey(popup.getToggleHotkey());

    await tauriBridge.onGameTick((snap) => {
      applyAll(snap);
    });

    await tauriBridge.onGameTickDelta((packet) => {
      applyDeltaPacket(packet);
    });

    const initial = await tauriBridge.getGameState();
    applyAll(initial);
    if (popup.getShouldAutoOpen()) {
      openPopupAt(lastHeroX);
    }
    pushInteractiveHitboxes(true);
  } else if (previewMock) {
    applyAll(previewMock.getSnapshot());
    if (popup.getShouldAutoOpen()) {
      openPopupAt(lastHeroX);
    }
    window.setInterval(() => {
      applyAll(previewMock.tick(33));
    }, 33);
  }
}

void bootstrap().catch((err) => {
  console.error("Failed to bootstrap Taskbar RPG:", err);
});
