import "./styles.css";
import { TaskbarRenderer } from "./canvas/taskbarRenderer";
import { isTauriRuntime, tauriBridge } from "./tauriBridge";
import type { DockMetrics, GameCatalog, GameSnapshot, HitRect } from "./types";
import { PopupUI } from "./ui/popupUI";

let currentMetrics: DockMetrics = {
  width: window.innerWidth || 1280,
  height: window.innerHeight || 48,
  taskbar_height: 48,
  dpi_scale: window.devicePixelRatio || 1,
  popup_open: false,
};

let hoveringEntity = false;
let hoveringPopup = false;

function syncClickThrough(): void {
  const interactive = hoveringEntity || hoveringPopup;
  void tauriBridge.setClickThrough(!interactive);
}

/**
 * Lightweight standalone browser simulation when running `npm run dev`
 * outside Tauri so UI & PixiJS pixel art can be previewed anywhere.
 */
function createBrowserPreviewMock(catalog: GameCatalog): {
  getSnapshot: () => GameSnapshot;
  tick: (dtMs: number) => GameSnapshot;
  clickMonster: (uid: number) => GameSnapshot;
  pickupLoot: (uid: number) => GameSnapshot;
  setPaused: (paused: boolean) => GameSnapshot;
} {
  let paused = false;
  let monsterHp = 42;
  let heroX = 220;
  let monsterX = 360;
  let cd = 0;

  const snap: GameSnapshot = {
    player: {
      name: "Kỵ Sĩ Taskbar (Preview)",
      level: 1,
      exp: 24,
      exp_to_next: 100,
      gold: 85,
      current_hp: 120,
      base_max_hp: 120,
      base_atk: 14,
      base_def: 4,
      base_crit_rate: 0.15,
      base_crit_damage: 1.85,
      x: heroX,
      facing: "right",
      anim_state: "run",
      equipment: {
        weapon: { instance_id: "itm_1", item_id: "wooden_sword" },
        armor: null,
        ring: null,
      },
      inventory: [{ instance_id: "itm_2", item_id: "iron_shortsword" }],
      total_kills: 3,
      total_clicks: 0,
    },
    derived_stats: {
      max_hp: 120,
      atk: 18,
      def: 4,
      crit_rate: 0.16,
      crit_damage: 1.85,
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
        x: monsterX,
        facing: "left",
        hp: monsterHp,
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
    loots: [],
    events: [],
    paused: false,
    playfield_width: window.innerWidth || 1280,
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
        if (Math.abs(dx) > 38) {
          heroX += Math.sign(dx) * 65 * (dtMs / 1000);
          snap.player.anim_state = "run";
        } else if (cd === 0) {
          cd = 850;
          snap.player.anim_state = "attack";
          m.hp -= 16;
          m.hit_flash_ms = 140;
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
        m.hit_flash_ms = 160;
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
    pickupLoot() {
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

  const popup = new PopupUI(popupLayerEl, {
    onClose: () => {
      popup.close();
      hoveringPopup = false;
      syncClickThrough();
      void tauriBridge.setPopupState(false, 0, null);
    },
    onEquip: async (instanceId) => {
      if (!isTauriRuntime()) return;
      const snap = await tauriBridge.equipItem(instanceId);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    },
    onUnequip: async (slot) => {
      if (!isTauriRuntime()) return;
      const snap = await tauriBridge.unequipSlot(slot);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    },
    onSell: async (instanceId) => {
      if (!isTauriRuntime()) return;
      const snap = await tauriBridge.sellItem(instanceId);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    },
    onSellCommon: async () => {
      if (!isTauriRuntime()) return;
      const snap = await tauriBridge.sellCommonItems();
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    },
    onBuy: async (itemId) => {
      if (!isTauriRuntime()) return;
      const snap = await tauriBridge.buyItem(itemId);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    },
    onSelectZone: async (zoneId) => {
      if (!isTauriRuntime()) return;
      const snap = await tauriBridge.selectZone(zoneId);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    },
    onTogglePause: async (paused) => {
      const snap = previewMock
        ? previewMock.setPaused(paused)
        : await tauriBridge.setPaused(paused);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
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
        popup.close();
        hoveringPopup = false;
        syncClickThrough();
        void tauriBridge.setPopupState(false, 0, null);
      } else {
        const plannedRect = popup.openAt(heroX);
        void tauriBridge.setPopupState(true, popup.extraWindowHeight, plannedRect);
      }
    },
    onMonsterClick: (monsterUid) => {
      if (previewMock) {
        const snap = previewMock.clickMonster(monsterUid);
        renderer.applySnapshot(snap);
        popup.updateSnapshot(snap);
        return;
      }
      void tauriBridge.clickMonster(monsterUid).then((snap) => {
        renderer.applySnapshot(snap);
        popup.updateSnapshot(snap);
      });
    },
    onLootClick: (lootUid) => {
      if (previewMock) {
        const snap = previewMock.pickupLoot(lootUid);
        renderer.applySnapshot(snap);
        popup.updateSnapshot(snap);
        return;
      }
      void tauriBridge.pickupLoot(lootUid).then((snap) => {
        renderer.applySnapshot(snap);
        popup.updateSnapshot(snap);
      });
    },
    onInteractiveHoverChange: (hovering) => {
      hoveringEntity = hovering;
      syncClickThrough();
    },
  });

  await renderer.init(currentMetrics.width, currentMetrics.taskbar_height);

  // Listen for OS docking geometry / DPI / resolution changes
  await tauriBridge.onDockMetricsChanged((metrics) => {
    currentMetrics = metrics;
    renderer.resize(metrics.width, metrics.taskbar_height);
    popup.updateMetrics(metrics.width, metrics.taskbar_height);
  });

  // Pause WebGL ticker immediately when hidden by Windows Fullscreen mode or Tray
  await tauriBridge.onVisibilityChanged((payload) => {
    renderer.setRenderingActive(payload.visible);
    if (!payload.visible && popup.opened) {
      popup.close();
      void tauriBridge.setPopupState(false, 0, null);
    }
  });

  // Receive 30Hz game ticks from Rust GameEngine
  await tauriBridge.onGameTick((snapshot) => {
    renderer.applySnapshot(snapshot);
    popup.updateSnapshot(snapshot);
  });

  if (isTauriRuntime()) {
    const initial = await tauriBridge.getGameState();
    renderer.applySnapshot(initial);
    popup.updateSnapshot(initial);
  } else if (previewMock) {
    // Browser preview ticker (30 FPS)
    const initial = previewMock.getSnapshot();
    renderer.applySnapshot(initial);
    popup.updateSnapshot(initial);
    window.setInterval(() => {
      const snap = previewMock.tick(33);
      renderer.applySnapshot(snap);
      popup.updateSnapshot(snap);
    }, 33);
  }

  window.addEventListener("resize", () => {
    const w = window.innerWidth || 1280;
    renderer.resize(w, currentMetrics.taskbar_height);
    popup.updateMetrics(w, currentMetrics.taskbar_height);
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && popup.opened) {
      popup.close();
      hoveringPopup = false;
      syncClickThrough();
      void tauriBridge.setPopupState(false, 0, null);
    }
  });
}

void bootstrap();
