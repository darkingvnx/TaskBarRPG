import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ActionOutcome,
  ClassId,
  DockMetrics,
  DungeonKind,
  EquipSlot,
  GameCatalog,
  GameSnapshot,
  GemKind,
  HitRect,
  ItemRarity,
  LanPvpState,
  TalentBranch,
  VisibilityPayload,
  WeaponType,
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
      const [
        zones,
        monsters,
        items,
        classes,
        advanced_classes,
        skills,
        monster_skills,
        quests,
        titles,
        pets,
      ] = await Promise.all([
        fetch("/data/zones.json").then((r) => r.json()),
        fetch("/data/monsters.json").then((r) => r.json()),
        fetch("/data/items.json").then((r) => r.json()),
        fetch("/data/classes.json").then((r) => r.json()),
        fetch("/data/advanced_classes.json")
          .then((r) => r.json())
          .catch(() => []),
        fetch("/data/skills.json").then((r) => r.json()),
        fetch("/data/monster_skills.json")
          .then((r) => r.json())
          .catch(() => []),
        fetch("/data/quests.json")
          .then((r) => r.json())
          .catch(() => []),
        fetch("/data/titles.json")
          .then((r) => r.json())
          .catch(() => []),
        fetch("/data/pets.json")
          .then((r) => r.json())
          .catch(() => []),
      ]);
      return {
        zones,
        monsters,
        items,
        classes,
        advanced_classes,
        skills,
        monster_skills,
        quests,
        titles,
        pets,
      };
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

  async setPanelToggleHotkey(hotkey: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("set_panel_toggle_hotkey", { hotkey });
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

  async setVfxSettings(
    fullscreenEnabled: boolean,
    vfxOpacity: number,
    focusMode: boolean,
    showWingsAura?: boolean,
    bossKeyHotkey?: string
  ): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("set_vfx_settings", {
      fullscreenEnabled,
      vfxOpacity,
      focusMode,
      showWingsAura: showWingsAura ?? null,
      bossKeyHotkey: bossKeyHotkey ?? null,
    });
  },

  async equipItem(instanceId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("equip_item", { instanceId });
  },

  async unequipSlot(slot: EquipSlot): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("unequip_slot", { slot });
  },

  async enhanceItem(instanceId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("enhance_item", { instanceId });
  },

  async enhanceEquipped(slot: EquipSlot): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("enhance_equipped", { slot });
  },

  async reforgeItem(instanceId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("reforge_item", { instanceId });
  },

  async reforgeEquipped(slot: EquipSlot): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("reforge_equipped", { slot });
  },

  async upgradeSkill(skillId: string, useGold: boolean): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("upgrade_skill", { skillId, useGold });
  },

  async upgradeTalent(branch: TalentBranch, useGold: boolean): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("upgrade_talent", { branch, useGold });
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

  async buySmallPotion(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_small_potion");
  },

  async buyLargePotion(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_large_potion");
  },

  async buyBuff(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_buff");
  },

  async buyLuckBuff(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("buy_luck_buff");
  },

  async buyMysteryBox(classFocused: boolean): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("buy_mystery_box", { classFocused });
  },

  async claimBounty(bountyId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("claim_bounty", { bountyId });
  },

  async summonWorldBoss(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("summon_world_boss");
  },

  async selectZone(zoneId: string): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("select_zone", { zoneId });
  },

  async enterPortal(): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("enter_portal");
  },

  async rebirth(
    nextBaseClass: string | null,
    nextAdvancedClass: string | null
  ): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("rebirth", {
      nextBaseClass,
      nextAdvancedClass,
    });
  },

  async craftRelic(itemId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("craft_relic", { itemId });
  },

  async enterDungeon(kind: DungeonKind, tier = 1): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("enter_dungeon", { kind, tier });
  },

  async exitDungeon(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("exit_dungeon");
  },

  async buyDungeonKey(): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("buy_dungeon_key");
  },

  async lanHostRoom(port?: number): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_host_room", { port: port ?? null });
  },

  async lanHostCoop(kind: DungeonKind, tier: number, port?: number): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_host_coop", { kind, tier, port: port ?? null });
  },

  async lanStartCoop(): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("lan_start_coop");
  },

  async lanJoinRoom(addr: string): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_join_room", { addr });
  },

  async lanSetReady(ready: boolean): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_set_ready", { ready });
  },

  async lanLeaveRoom(): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_leave_room");
  },

  async lanGetState(): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_get_state");
  },

  async lanTradeOpen(): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_trade_open");
  },

  async lanTradeSetOffer(instanceIds: string[], gold: number): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_trade_set_offer", { instanceIds, gold });
  },

  async lanTradeLock(locked: boolean): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_trade_lock", { locked });
  },

  async lanTradeConfirm(): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_trade_confirm");
  },

  async lanTradeCancel(): Promise<LanPvpState> {
    return invoke<LanPvpState>("lan_trade_cancel");
  },

  async exportGhostCode(): Promise<string> {
    return invoke<string>("export_ghost_code");
  },

  async importGhostDuel(code: string): Promise<LanPvpState> {
    return invoke<LanPvpState>("import_ghost_duel", { code });
  },

  async salvageItem(instanceId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("salvage_item", { instanceId });
  },

  async salvageByRarity(rarity: ItemRarity): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("salvage_by_rarity", { rarity });
  },

  async craftTargetWeapon(weaponType: WeaponType): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("craft_target_weapon", { weaponType });
  },

  async socketGem(
    instanceId: string | null,
    slot: EquipSlot | null,
    kind: GemKind,
    grade: number
  ): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("socket_gem", { instanceId, slot, kind, grade });
  },

  async unsocketGem(
    instanceId: string | null,
    slot: EquipSlot | null,
    socketIdx: number
  ): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("unsocket_gem", { instanceId, slot, socketIdx });
  },

  async fuseGems(kind: GemKind, grade: number): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("fuse_gems", { kind, grade });
  },

  async unlockPet(petId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("unlock_pet", { petId });
  },

  async equipPet(petId: string | null): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("equip_pet", { petId });
  },

  async feedPet(petId: string, instanceId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("feed_pet", { petId, instanceId });
  },

  async feedPetSurplus(petId: string): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("feed_pet_surplus", { petId });
  },

  async feedPetEssence(petId: string, essenceAmount: number): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("feed_pet_essence", { petId, essenceAmount });
  },

  async equipWing(wingId: number | null): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("equip_wing", { wingId });
  },

  async equipTitle(titleId: string | null): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("equip_title", { titleId });
  },

  async claimOfflineReward(): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("claim_offline_reward");
  },

  async startPomodoro(minutes: number): Promise<ActionOutcome> {
    return invoke<ActionOutcome>("start_pomodoro", { minutes });
  },

  async stopPomodoro(): Promise<GameSnapshot> {
    return invoke<GameSnapshot>("stop_pomodoro");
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

  async onGameTickDelta(handler: (packet: import("./types").GameTickPacket) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen<import("./types").GameTickPacket>("game-tick-delta", (e) => handler(e.payload));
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

  async onToggleDetailPanel(handler: () => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) return () => {};
    return listen("toggle-detail-panel", () => handler());
  },
};
