import "./styles.css";
import { TaskbarRenderer } from "./canvas/taskbarRenderer";
import { isTauriRuntime, tauriBridge } from "./tauriBridge";
import type { DockMetrics, GameCatalog, GameSnapshot, HitRect } from "./types";
import { PopupUI } from "./ui/popupUI";

let currentMetrics: DockMetrics = {
  width: window.innerWidth || 1920,
  height: window.innerHeight || 1080,
  taskbar_height: 48,
  dpi_scale: window.devicePixelRatio || 1,
  popup_open: false,
};

let hoveringEntity = false;
let hoveringPopup = false;
let lastHeroX = 320;

function syncClickThrough(): void {
  const interactive = hoveringEntity || hoveringPopup;
  void tauriBridge.setClickThrough(!interactive);
}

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
      gold: 120,
      current_hp: 150,
      rage: 45,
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
        weapon: { instance_id: "itm_1", item_id: "wooden_sword" },
        armor: null,
        ring: null,
      },
      inventory: [
        { instance_id: "itm_2", item_id: "cloth_tunic" },
        { instance_id: "itm_3", item_id: "iron_shortsword" },
      ],
      class_loadouts: loadouts,
      total_kills: 3,
      total_clicks: 0,
    },
    derived_stats: {
      max_hp: 150,
      atk: 18,
      def: 5,
      crit_rate: 0.16,
      crit_damage: 1.85,
      speed: 1.0,
      attack_range: 42,
    },
    active_zone_id: catalog.zones[0]?.id ?? "slime_forest",
    monsters: [
      {
        uid: 1,
        def_id: "slime_green",
        name: "Slime Xanh",
        sprite_key: "slime",
        tint: "#ffffff",
        scale: 1,
        level: 1,
        x: 420,
        facing: "left",
        hp: 42,
        max_hp: 42,
        atk: 5,
        def: 1,
        move_speed: 24,
        attack_range: 28,
        attack_cooldown_ms: 1400,
        cooldown_remaining_ms: 700,
        hit_flash_ms: 0,
        state: "chase",
        is_boss: false,
      },
    ],
    summons: [],
    loots: [],
    skill_cooldowns: {},
    environment: { visible: true, opacity: 0.55 },
    vfx_settings: { fullscreen_enabled: true, vfx_opacity: 0.35 },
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

  const applyAll = (snap: GameSnapshot) => {
    lastHeroX = snap.player.x;
    renderer.applySnapshot(snap);
    popup.updateSnapshot(snap);
  };

  const openPopupAt = (heroX: number) => {
    const plannedRect = popup.openAt(heroX);
    void tauriBridge.setPopupState(true, popup.extraWindowHeight, plannedRect);
  };

  const closePopup = () => {
    popup.close();
    hoveringPopup = false;
    syncClickThrough();
    void tauriBridge.setPopupState(false, 0, null);
  };

  const popup = new PopupUI(popupLayerEl, {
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
    onSetEnvironment: async (visible, opacity) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.setEnvironmentSettings(visible, opacity));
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
    onSell: async (instanceId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.sellItem(instanceId));
    },
    onSellCommon: async () => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.sellCommonItems());
    },
    onBuy: async (itemId) => {
      if (!isTauriRuntime()) return;
      applyAll(await tauriBridge.buyItem(itemId));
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
    onHoverChange: (hovering) => {
      hoveringPopup = hovering;
      syncClickThrough();
    },
    onBoundsChange: (rect: HitRect | null) => {
      void tauriBridge.updatePopupRect(rect);
    },
  });
  popup.setCatalog(catalog);

  renderer = new TaskbarRenderer(stageEl, {
    onHeroClick: (heroX) => {
      if (popup.opened) {
        closePopup();
      } else {
        openPopupAt(heroX);
      }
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
    onInteractiveHoverChange: (hovering) => {
      hoveringEntity = hovering;
      syncClickThrough();
    },
  });

  renderer.setZoneEnvironments(
    catalog.zones.map((z) => ({ id: z.id, environment: z.environment }))
  );

  await renderer.init(currentMetrics.width, currentMetrics.height, currentMetrics.taskbar_height);

  await tauriBridge.onDockMetricsChanged((metrics) => {
    currentMetrics = metrics;
    renderer.resize(metrics.width, metrics.height, metrics.taskbar_height);
    popup.updateMetrics(metrics.width, metrics.height, metrics.taskbar_height);
  });

  await tauriBridge.onVisibilityChanged((payload) => {
    renderer.setRenderingActive(payload.visible);
    if (!payload.visible && popup.opened) {
      closePopup();
    }
  });

  await tauriBridge.onTrayOpenPopup(() => {
    if (!popup.opened) {
      openPopupAt(lastHeroX);
    }
  });

  await tauriBridge.onGameTick(applyAll);

  if (isTauriRuntime()) {
    applyAll(await tauriBridge.getGameState());
  } else if (previewMock) {
    applyAll(previewMock.getSnapshot());
    window.setInterval(() => {
      applyAll(previewMock.tick(33));
    }, 33);
  }

  window.addEventListener("resize", () => {
    const w = window.innerWidth || 1920;
    const h = window.innerHeight || 1080;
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
