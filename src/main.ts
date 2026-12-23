import "./styles.css";
import { TaskbarRenderer } from "./canvas/taskbarRenderer";
import { isTauriRuntime, tauriBridge } from "./tauriBridge";
import type { DockMetrics, GameCatalog, GameSnapshot, HitRect } from "./types";
import { PopupUI } from "./ui/popupUI";

let currentMetrics: DockMetrics = {
  width: window.innerWidth || 1920,
  height: window.innerHeight || 1079,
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
      exp_to_next: 100,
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
          locked: false,
        },
        {
          instance_id: "itm_3",
          item_id: "steel_longsword",
          enhance_level: 0,
          affixes: [{ kind: "lifesteal", value: 0.025 }],
          locked: false,
        },
      ],
      inventory_capacity: 20,
      class_loadouts: loadouts,
      buff_remaining_ms: 0,
      respawn_remaining_ms: 0,
      total_kills: 3,
      total_clicks: 0,
    },
    derived_stats: {
      max_hp: 150,
      atk: 19,
      def: 5,
      crit_rate: 0.16,
      crit_damage: 1.85,
      speed: 1.0,
      attack_range: 42,
      lifesteal: 0,
      gold_find: 0,
      magic_find: 0,
      cdr: 0,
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
      },
    ],
    summons: [],
    loots: [],
    ground_traps: [],
    skill_cooldowns: {},
    environment: { visible: true, opacity: 0.65, brightness: 1.0 },
    vfx_settings: { fullscreen_enabled: true, vfx_opacity: 0.30 },
    shop: {
      level: 1,
      max_level: 10,
      offers: [],
      refresh_remaining_ms: 600000,
      refresh_cost: 55,
      upgrade_cost: 260,
      sell_bonus_pct: 0,
      potion_cost: 33,
      buff_cost: 117,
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
            snap.player.gold += 10;
            snap.player.exp += 18;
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

  const applyAll = (snap: GameSnapshot) => {
    lastHeroX = snap.player.x;
    renderer.applySnapshot(snap);
    popup.updateSnapshot(snap);
    pushInteractiveHitboxes(false);
  };

  const openPopupAt = (heroX: number) => {
    const plannedRect = popup.openAt(heroX);
    void tauriBridge.setPopupState(true, popup.extraWindowHeight, plannedRect);
    pushInteractiveHitboxes(true);
  };

  const closePopup = () => {
    popup.close();
    void tauriBridge.setPopupState(false, 0, null);
    pushInteractiveHitboxes(true);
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
    onSetVfxSettings: async (fullscreenEnabled, vfxOpacity) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.setVfxSettings(fullscreenEnabled, vfxOpacity));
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
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.enhanceItem(instanceId));
    },
    onEnhanceEquipped: async (slot) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.enhanceEquipped(slot));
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
    onBuyPotion: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyPotion());
    },
    onBuyBuff: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyBuff());
    },
    onSummonBoss: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.summonWorldBoss());
    },
    onSelectZone: async (zoneId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.selectZone(zoneId));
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
  });
  popup.setCatalog(catalog);

  renderer = new TaskbarRenderer(stageEl, {
    onHeroClick: (heroX) => {
      if (popup.opened) closePopup();
      else openPopupAt(heroX);
    },
    onMonsterClick: (monsterUid) => {
      if (previewMock) {
        applyAll(previewMock.clickMonster(monsterUid));
        return;
      }
      void tauriBridge.clickMonster(monsterUid).then(applyAll);
    },
    onLootClick: (lootUid) => {
      if (!isTauriRuntime()) return;
      void tauriBridge.pickupLoot(lootUid).then(applyAll);
    },
  });

  renderer.setZoneEnvironments(
    catalog.zones.map((z) => ({ id: z.id, environment: z.environment }))
  );
  renderer.setItemRarities(catalog.items.map((i) => ({ id: i.id, rarity: i.rarity })));

  await renderer.init(
    window.innerWidth || currentMetrics.width,
    window.innerHeight || currentMetrics.height,
    currentMetrics.taskbar_height
  );

  await tauriBridge.onDockMetricsChanged((metrics) => {
    currentMetrics = metrics;
    const viewW = window.innerWidth > 200 ? window.innerWidth : metrics.width;
    const viewH = window.innerHeight > 200 ? window.innerHeight : metrics.height;
    renderer.resize(viewW, viewH, metrics.taskbar_height);
    popup.updateMetrics(viewW, viewH, metrics.taskbar_height);
  });

  await tauriBridge.onVisibilityChanged((payload) => {
    renderer.setRenderingActive(payload.visible);
    if (!payload.visible && popup.opened) closePopup();
  });

  await tauriBridge.onTrayOpenPopup(() => {
    if (!popup.opened) openPopupAt(lastHeroX);
  });

  await tauriBridge.onGameTick(applyAll);

  if (isTauriRuntime()) {
    applyAll(await tauriBridge.getGameState());
  } else if (previewMock) {
    applyAll(previewMock.getSnapshot());
    window.setInterval(() => applyAll(previewMock.tick(33)), 33);
  }

  window.addEventListener("resize", () => {
    const w = window.innerWidth || currentMetrics.width;
    const h = window.innerHeight || currentMetrics.height;
    renderer.resize(w, h, currentMetrics.taskbar_height);
    popup.updateMetrics(w, h, currentMetrics.taskbar_height);
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && popup.opened) {
      closePopup();
    } else if ((e.key === "r" || e.key === "R") && isTauriRuntime()) {
      void tauriBridge.castUltimate().then(applyAll).catch(() => {});
    }
  });
}

void bootstrap();
