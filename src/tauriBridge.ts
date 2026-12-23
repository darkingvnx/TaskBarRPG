import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ClassId,
  DockMetrics,
  EquipSlot,
  GameCatalog,
  GameSnapshot,
  HitRect,
  ItemRarity,
  VisibilityPayload,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export const tauriBridge = {
  async getGameData(): Promise<GameCatalog> {
    if (!isTauriRuntime()) {
      const [zones, monsters, items, classes, skills, monster_skills] = await Promise.all([
        fetch("/data/zones.json").then((r) => r.json()),
        fetch("/data/monsters.json").then((r) => r.json()),
        fetch("/data/items.json").then((r) => r.json()),
        fetch("/data/classes.json").then((r) => r.json()),
        fetch("/data/skills.json").then((r) => r.json()),
        fetch("/data/monster_skills.json").then((r) => r.json()).catch(() => []),
      ]);
      return { zones, monsters, items, classes, skills, monster_skills };
    }
    return invoke<GameCatalog>("get_game_data");
  },

  async getGameState(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("get_game_state");
  },

  async exitApp(): Promise<void> {
    if (!isTauriRuntime()) {
      window.close();
      return;
    }
    await invoke("exit_app");
  },

  async updateHitboxes(hitboxes: HitRect[]): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("update_hitboxes", { hitboxes });
  },

  async setPopupState(
    open: boolean,
    extraHeight: number,
    popupRect: HitRect | null
  ): Promise<DockMetrics | null> {
    if (!isTauriRuntime()) {
      return {
        width: window.innerWidth,
        height: window.innerHeight,
        taskbar_height: 40,
        dpi_scale: window.devicePixelRatio || 1,
        popup_open: open,
      };
    }
    return invoke<DockMetrics | null>("set_popup_state", {
      open,
      extraHeight,
      popupRect,
    });
  },

  async updatePopupRect(popupRect: HitRect | null): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("update_popup_rect", { popupRect });
  },

  async clickMonster(monsterUid: number): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("click_monster", { monsterUid });
  },

  async pickupLoot(lootUid: number): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("pickup_loot", { lootUid });
  },

  async selectClass(classId: ClassId): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("select_class", { classId });
  },

  async setSkillLoadout(
    classId: ClassId,
    activeSkills: string[],
    ultimateSkill: string
  ): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("set_skill_loadout", {
      classId,
      activeSkills,
      ultimateSkill,
    });
  },

  async castUltimate(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("cast_ultimate");
  },

  async setAutoUltimate(enabled: boolean): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("set_auto_ultimate", { enabled });
  },

  async setEnvironmentSettings(
    visible: boolean,
    opacity: number,
    brightness: number
  ): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("set_environment_settings", { visible, opacity, brightness });
  },

  async setVfxSettings(fullscreenEnabled: boolean, vfxOpacity: number): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("set_vfx_settings", { fullscreenEnabled, vfxOpacity });
  },

  async equipItem(instanceId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("equip_item", { instanceId });
  },

  async unequipSlot(slot: EquipSlot): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("unequip_slot", { slot });
  },

  async enhanceItem(instanceId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("enhance_item", { instanceId });
  },

  async enhanceEquipped(slot: EquipSlot): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("enhance_equipped", { slot });
  },

  async toggleLockItem(instanceId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("toggle_lock_item", { instanceId });
  },

  async sellItem(instanceId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("sell_item", { instanceId });
  },

  async sellByRarity(rarity: ItemRarity): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("sell_by_rarity", { rarity });
  },

  async sellSelectedItems(instanceIds: string[]): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("sell_selected_items", { instanceIds });
  },

  async expandInventory(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("expand_inventory");
  },

  async buyShopOffer(offerId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_shop_offer", { offerId });
  },

  async refreshShop(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("refresh_shop");
  },

  async upgradeShop(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("upgrade_shop");
  },

  async buyPotion(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_potion");
  },

  async buyBuff(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_buff");
  },

  async summonWorldBoss(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("summon_world_boss");
  },

  async selectZone(zoneId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("select_zone", { zoneId });
  },

  async setPaused(paused: boolean): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("set_paused", { paused });
  },

  async saveNow(): Promise<string> {
    if (!isTauriRuntime()) return "browser-preview";
    return invoke<string>("save_now");
  },

  async onGameTick(handler: (snapshot: GameSnapshot) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<GameSnapshot>("game-tick", (e) => handler(e.payload));
  },

  async onDockMetricsChanged(handler: (metrics: DockMetrics) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<DockMetrics>("dock-metrics-changed", (e) => handler(e.payload));
  },

  async onVisibilityChanged(handler: (payload: VisibilityPayload) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<VisibilityPayload>("overlay-visibility-changed", (e) => handler(e.payload));
  },

  async onTrayOpenPopup(handler: () => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen("tray-open-popup", () => handler());
  },
};
