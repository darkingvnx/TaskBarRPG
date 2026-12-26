import { renderClassAvatarDataUrl } from "../canvas/spriteLoader";
import type {
  ClassId,
  DungeonKind,
  EquipSlot,
  GameCatalog,
  GameSnapshot,
  HitRect,
  InventoryItem,
  ItemDef,
  ItemRarity,
  LanPvpState,
  SkillDef,
  TalentBranch,
} from "../types";
import {
  ALL_SLOTS,
  DUNGEON_TIER_INFO,
  ELEMENT_META,
  MYTHIC_PASSIVE_LABELS,
  POPUP_HEIGHT,
  POPUP_WIDTH,
  PASSIVE_LABELS,
  RARITY_STYLES,
  SET_LABELS,
  SLOT_ICONS,
  SLOT_LABELS,
  TIER_ROMAN,
  WEAPON_LABELS,
  WEAPON_OWNER_CLASS,
  enhanceRatePct,
  escapeHtml,
  formatAffix,
  formatDiff,
  formatTimeMMSS,
  phaseBadge,
  renderElementBadge,
  skillUpgradeGoldCost,
  talentUpgradeGoldCost,
} from "./popupConstants";

export type PopupTab = "inventory" | "shop" | "skills" | "map_settings" | "dungeon" | "pvp";
type ShopSubTab = "gear" | "consumables" | "forge";
type SkillSubTab = "skills" | "talents" | "rebirth";
type MapSubTab = "zones" | "bounties";

type SelectionState =
  | { kind: "inv"; instanceId: string }
  | { kind: "equipped"; slot: EquipSlot }
  | { kind: "shop"; offerId: string }
  | { kind: "skill"; skillId: string }
  | null;

export interface PopupCallbacks {
  onClose: () => void;
  onExitApp: () => Promise<void>;
  onSelectClass: (classId: ClassId) => Promise<void>;
  onRebirth: (nextBaseClass: string | null, nextAdvancedClass: string | null) => Promise<string>;
  onCraftRelic: (itemId: string) => Promise<string>;
  onSetSkillLoadout: (
    classId: ClassId,
    activeSkills: string[],
    ultimateSkill: string
  ) => Promise<void>;
  onCastUltimate: () => Promise<void>;
  onSetAutoUltimate: (enabled: boolean) => Promise<void>;
  onSetEnvironment: (visible: boolean, opacity: number, brightness: number) => Promise<void>;
  onSetVfxSettings: (
    fullscreenEnabled: boolean,
    vfxOpacity: number,
    focusMode: boolean
  ) => Promise<void>;
  onEquip: (instanceId: string) => Promise<void>;
  onUnequip: (slot: EquipSlot) => Promise<void>;
  onEnhanceItem: (instanceId: string) => Promise<string>;
  onEnhanceEquipped: (slot: EquipSlot) => Promise<string>;
  onReforgeItem: (instanceId: string) => Promise<void>;
  onReforgeEquipped: (slot: EquipSlot) => Promise<void>;
  onUpgradeSkill: (skillId: string, useGold: boolean) => Promise<void>;
  onUpgradeTalent: (branch: TalentBranch, useGold: boolean) => Promise<void>;
  onToggleLockItem: (instanceId: string) => Promise<void>;
  onSell: (instanceId: string) => Promise<void>;
  onSellByRarity: (rarity: ItemRarity) => Promise<void>;
  onSellSelected: (instanceIds: string[]) => Promise<void>;
  onExpandInventory: () => Promise<void>;
  onBuyShopOffer: (offerId: string) => Promise<void>;
  onRefreshShop: () => Promise<void>;
  onUpgradeShop: () => Promise<void>;
  onBuySmallPotion: () => Promise<void>;
  onBuyLargePotion: () => Promise<void>;
  onBuyBuff: () => Promise<void>;
  onBuyLuckBuff: () => Promise<void>;
  onBuyMysteryBox: (classFocused: boolean) => Promise<string>;
  onBuyDungeonKey: () => Promise<string>;
  onClaimBounty: (bountyId: string) => Promise<string>;
  onSummonBoss: () => Promise<void>;
  onSelectZone: (zoneId: string) => Promise<void>;
  onEnterPortal: () => Promise<string>;
  onEnterDungeon: (kind: DungeonKind, tier: number) => Promise<string>;
  onExitDungeon: () => Promise<void>;
  onLanHost: (port?: number) => Promise<LanPvpState>;
  onLanJoin: (addr: string) => Promise<LanPvpState>;
  onLanReady: (ready: boolean) => Promise<LanPvpState>;
  onLanLeave: () => Promise<LanPvpState>;
  onLanRefresh: () => Promise<LanPvpState>;
  onTogglePause: (paused: boolean) => Promise<void>;
  onManualSave: () => Promise<void>;
  onBoundsChange: (rect: HitRect | null) => void;
}

const MAX_ENHANCE = 15;
const MAX_SKILL_LEVEL = 5;
const MAX_TALENT_LEVEL = 20;

export class PopupUI {
  private container: HTMLElement;
  private panelEl: HTMLDivElement;
  private callbacks: PopupCallbacks;

  private catalog: GameCatalog | null = null;
  private itemMap = new Map<string, ItemDef>();
  private skillMap = new Map<string, SkillDef>();
  private avatarCache = new Map<ClassId, string>();
  private snapshot: GameSnapshot | null = null;

  private isOpen = false;
  private activeTab: PopupTab = "inventory";
  private shopSubTab: ShopSubTab = "gear";
  private skillSubTab: SkillSubTab = "skills";
  private mapSubTab: MapSubTab = "zones";
  private selection: SelectionState = null;

  private multiSelectMode = false;
  private selectedBulkIds = new Set<string>();
  private lanAddrInput = "";
  private selectedDungeonTier = 1;
  private skillFilterMatchedOnly = true;
  private pendingStarterClass: ClassId = "knight";
  private pendingRebirthBase: ClassId | null = null;
  private pendingRebirthAdv: string | null = null;

  private toastMessage: string | null = null;
  private toastTimeout: number | null = null;

  private anchorX = 440;
  private taskbarHeight = 48;
  private viewportWidth = window.innerWidth || 1920;
  private viewportHeight = window.innerHeight || 1080;
  private lastStructureDigest = "";

  constructor(container: HTMLElement, callbacks: PopupCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.panelEl = document.createElement("div");
    this.panelEl.className =
      "hidden pointer-events-auto fixed z-30 flex flex-col bg-rpg-bg/95 backdrop-blur-md border-2 border-rpg-border rounded-lg text-slate-100 font-mono text-[11px] pixel-panel overflow-hidden";
    this.panelEl.style.width = `${POPUP_WIDTH}px`;
    this.panelEl.style.maxWidth = "calc(100vw - 16px)";
    this.panelEl.style.height = `${POPUP_HEIGHT}px`;

    this.panelEl.addEventListener("click", (e) => void this.handleClick(e));
    this.panelEl.addEventListener("change", (e) => void this.handleChange(e));
    this.panelEl.addEventListener("input", (e) => void this.handleInput(e));

    this.container.appendChild(this.panelEl);
  }

  get extraWindowHeight(): number {
    return POPUP_HEIGHT + 12;
  }

  get opened(): boolean {
    return this.isOpen;
  }

  getCurrentRect(): HitRect | null {
    if (!this.isOpen) return null;
    const r = this.panelEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    }
    return this.computePlannedRect();
  }

  setCatalog(catalog: GameCatalog): void {
    this.catalog = catalog;
    this.itemMap.clear();
    for (const item of catalog.items) this.itemMap.set(item.id, item);
    this.skillMap.clear();
    for (const skill of catalog.skills) this.skillMap.set(skill.id, skill);
    this.avatarCache.clear();
    for (const cls of catalog.classes) {
      this.avatarCache.set(cls.id, renderClassAvatarDataUrl(cls.id));
    }
    this.forceRender();
  }

  updateMetrics(viewportWidth: number, viewportHeight: number, taskbarHeight: number): void {
    this.viewportWidth = Math.max(400, viewportWidth);
    this.viewportHeight = Math.max(300, viewportHeight);
    this.taskbarHeight = Math.max(36, taskbarHeight);
    if (this.isOpen) {
      this.positionPanel();
      this.reportBounds();
    }
  }

  openAt(heroX: number): HitRect {
    this.isOpen = true;
    this.anchorX = heroX;
    this.panelEl.classList.remove("hidden");
    this.positionPanel();
    this.ensureValidSelection();
    this.forceRender();
    return this.computePlannedRect();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panelEl.classList.add("hidden");
    this.callbacks.onBoundsChange(null);
  }

  showToast(message: string): void {
    this.toastMessage = message;
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastMessage = null;
      this.updateToastInPlace();
    }, 2500);
    this.updateToastInPlace();
  }

  updateSnapshot(snapshot: GameSnapshot): void {
    this.snapshot = snapshot;
    if (!this.isOpen) return;

    const invIds = new Set(snapshot.player.inventory.map((i) => i.instance_id));
    for (const id of [...this.selectedBulkIds]) {
      if (!invIds.has(id)) this.selectedBulkIds.delete(id);
    }

    this.ensureValidSelection();

    const p = snapshot.player;
    const loadout = p.class_loadouts[p.class_id];
    const invKey = p.inventory
      .map(
        (i) =>
          `${i.instance_id}:${i.enhance_level}:${i.enhance_pity ?? 0}:${i.locked ? 1 : 0}:${i.affixes.length}:${i.weapon_passive ?? ""}`
      )
      .join(",");
    const eqKey = ALL_SLOTS.map((s) => {
      const e = p.equipment[s];
      return e
        ? `${e.instance_id}:${e.enhance_level}:${e.enhance_pity ?? 0}:${e.weapon_passive ?? ""}`
        : "";
    }).join(",");
    const shopKey = `${snapshot.shop.level}|${snapshot.shop.offers
      .map((o) => `${o.offer_id}:${o.sold ? 1 : 0}`)
      .join(",")}`;
    const skillLvKey = Object.entries(p.skill_levels ?? {})
      .map(([k, v]) => `${k}:${v}`)
      .join(",");
    const tal = p.talents ?? { might: 0, vitality: 0, fortune: 0, agility: 0 };
    const talKey = `${tal.might},${tal.vitality},${tal.fortune},${tal.agility},${p.skill_points}`;
    const cons = p.consumables ?? { small_potions: 0, large_potions: 0 };
    const btyKey = (p.bounties ?? []).map((b) => `${b.id}:${b.progress}/${b.target}`).join(",");
    const camp = p.campaign;
    const campProg = camp?.active_quest_id ? (camp.quest_progress?.[camp.active_quest_id] ?? 0) : 0;
    const campKey = camp
      ? `${camp.active_quest_id ?? ""}:${campProg}:${camp.unlocked_zones.length}:${snapshot.portal_active ? 1 : 0}`
      : "";
    const dung = p.dungeon;
    const ad = snapshot.active_dungeon;
    const dungKey = `${dung?.dungeon_keys ?? 0}:${dung?.highest_tower_floor ?? 0}:${this.selectedDungeonTier}:${ad ? `${ad.kind}:T${ad.tier}:${ad.floor}:${ad.wave}` : "none"}`;
    const lp = snapshot.lan_pvp;
    const lanKey = lp
      ? `${lp.phase}:${lp.local_ready ? 1 : 0}:${lp.peer_ready ? 1 : 0}:${lp.opponent?.name ?? ""}:${lp.discovered_rooms.length}:${lp.winner_is_local ?? ""}:${p.pvp_record?.wins ?? 0}-${p.pvp_record?.losses ?? 0}`
      : "";

    const digest = [
      this.activeTab,
      this.shopSubTab,
      this.skillSubTab,
      this.mapSubTab,
      `${this.skillFilterMatchedOnly ? 1 : 0}`,
      `${this.pendingStarterClass}:${this.pendingRebirthBase ?? ""}:${this.pendingRebirthAdv ?? ""}`,
      this.selection ? JSON.stringify(this.selection) : "none",
      `${this.multiSelectMode ? 1 : 0}:${[...this.selectedBulkIds].join(",")}`,
      snapshot.paused ? "1" : "0",
      snapshot.active_zone_id,
      p.class_id,
      p.class_locked ? "1" : "0",
      p.advanced_class ?? "",
      p.rebirth_count ?? 0,
      p.relic_shards ?? 0,
      p.pvp_honor ?? 0,
      p.level,
      p.inventory_capacity,
      p.auto_ultimate ? "1" : "0",
      eqKey,
      invKey,
      shopKey,
      skillLvKey,
      talKey,
      `${cons.small_potions}:${cons.large_potions}`,
      btyKey,
      campKey,
      dungKey,
      lanKey,
      loadout ? `${loadout.active_skills.join(",")}:${loadout.ultimate_skill}` : "",
      snapshot.environment.visible ? "1" : "0",
      snapshot.vfx_settings.fullscreen_enabled ? "1" : "0",
      snapshot.vfx_settings.focus_mode ? "1" : "0",
      snapshot.threat_level,
      snapshot.time_phase.id,
      snapshot.derived_stats.weapon_compatible ? "1" : "0",
      snapshot.derived_stats.attack_element ?? "physical",
    ].join("|");

    const typingLanInput =
      document.activeElement instanceof HTMLInputElement &&
      document.activeElement.dataset.action === "lan-addr-input";

    if (digest !== this.lastStructureDigest && !typingLanInput) {
      this.lastStructureDigest = digest;
      this.renderStructure();
    }
    this.patchLiveMetrics(snapshot);
  }

  private forceRender(): void {
    this.lastStructureDigest = "";
    if (this.isOpen) {
      this.renderStructure();
      if (this.snapshot) this.patchLiveMetrics(this.snapshot);
    }
  }

  private computePlannedRect(): HitRect {
    const effW = Math.min(POPUP_WIDTH, this.viewportWidth - 16);
    const left = Math.max(
      8,
      Math.min(this.viewportWidth - effW - 8, Math.round(this.anchorX - effW / 2))
    );
    const top = Math.max(4, Math.round(this.viewportHeight - this.taskbarHeight - 4 - POPUP_HEIGHT));
    return { x: left, y: top, width: effW, height: POPUP_HEIGHT };
  }

  private positionPanel(): void {
    const r = this.computePlannedRect();
    this.panelEl.style.left = `${r.x}px`;
    this.panelEl.style.top = `${r.y}px`;
    this.panelEl.style.bottom = "";
  }

  private reportBounds(): void {
    if (!this.isOpen) {
      this.callbacks.onBoundsChange(null);
      return;
    }
    window.requestAnimationFrame(() => {
      if (!this.isOpen) return;
      this.callbacks.onBoundsChange(this.getCurrentRect());
    });
  }

  private ensureValidSelection(): void {
    if (!this.snapshot) return;
    const sel = this.selection;
    if (sel?.kind === "inv") {
      if (!this.snapshot.player.inventory.some((i) => i.instance_id === sel.instanceId)) {
        this.selection = null;
      }
    } else if (sel?.kind === "equipped") {
      if (!this.snapshot.player.equipment[sel.slot]) this.selection = null;
    } else if (sel?.kind === "shop") {
      if (!this.snapshot.shop.offers.some((o) => o.offer_id === sel.offerId)) {
        this.selection = null;
      }
    } else if (sel?.kind === "skill") {
      const sk = this.skillMap.get(sel.skillId);
      if (!sk || sk.class_id !== this.snapshot.player.class_id) this.selection = null;
    }

    if (!this.selection) {
      if (this.activeTab === "inventory" && this.snapshot.player.inventory.length > 0) {
        this.selection = { kind: "inv", instanceId: this.snapshot.player.inventory[0].instance_id };
      } else if (this.activeTab === "shop" && this.snapshot.shop.offers.length > 0) {
        this.selection = { kind: "shop", offerId: this.snapshot.shop.offers[0].offer_id };
      } else if (this.activeTab === "skills" && this.catalog) {
        const first = this.catalog.skills.find((s) => s.class_id === this.snapshot?.player.class_id);
        if (first) this.selection = { kind: "skill", skillId: first.id };
      }
    }
  }

  private calcItemSellPrice(item: InventoryItem): number {
    const def = this.itemMap.get(item.item_id);
    const base = def?.sell_value ?? 10;
    const cuMult = this.catalog?.balance?.combat_balance.common_uncommon_sell_mult ?? 0.7;
    const rarityMult = def && (def.rarity === "common" || def.rarity === "uncommon") ? cuMult : 1.0;
    const enhMult = 1 + 0.15 * item.enhance_level;
    const shopMult = 1 + (this.snapshot?.shop.sell_bonus_pct ?? 0) / 100;
    return Math.max(1, Math.round(base * rarityMult * enhMult * shopMult));
  }

  private calcEnhanceCost(item: InventoryItem): number | null {
    const cfg = this.catalog?.balance?.enhance;
    const maxLv = cfg?.max_level ?? MAX_ENHANCE;
    if (item.enhance_level >= maxLv) return null;
    const rarity = this.itemMap.get(item.item_id)?.rarity ?? "common";
    const baseMap: Record<ItemRarity, number> = {
      common: cfg?.rarity_base_cost.common ?? 32,
      uncommon: cfg?.rarity_base_cost.uncommon ?? 65,
      rare: cfg?.rarity_base_cost.rare ?? 130,
      epic: cfg?.rarity_base_cost.epic ?? 260,
      legendary: cfg?.rarity_base_cost.legendary ?? 480,
      mythic: cfg?.rarity_base_cost.mythic ?? 920,
    };
    const next = item.enhance_level + 1;
    const step = cfg?.high_tier_cost_step ?? 0.35;
    const exp = cfg?.cost_exponent ?? 1.55;
    const hiMult = next > 10 ? 1 + (next - 10) * step : 1;
    return Math.round(baseMap[rarity] * Math.pow(next, exp) * hiMult);
  }

  private calcReforgeCost(item: InventoryItem): number | null {
    const def = this.itemMap.get(item.item_id);
    if (!def || def.rarity === "common" || def.rarity === "uncommon") return null;
    const base =
      def.rarity === "rare"
        ? 90
        : def.rarity === "epic"
          ? 220
          : def.rarity === "legendary"
            ? 460
            : 920;
    return base + (def.tier || 1) * 35;
  }

  private effectiveItemStats(item: InventoryItem, def: ItemDef) {
    const lv = Math.min(MAX_ENHANCE, item.enhance_level);
    const mult = lv <= 10 ? 1 + 0.1 * lv : 2.0 + 0.12 * (lv - 10);
    return {
      atk: Math.round(def.atk_bonus * mult),
      def: Math.round(def.def_bonus * mult),
      hp: Math.round(def.hp_bonus * mult),
      crit: def.crit_rate_bonus * mult,
    };
  }

  private async handleChange(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement | HTMLSelectElement | null;
    if (!el) return;
    try {
      if (el.dataset.action === "pick-starter-class") {
        this.pendingStarterClass = el.value as ClassId;
        this.forceRender();
      } else if (el.dataset.action === "pick-rebirth-base") {
        this.pendingRebirthBase = el.value as ClassId;
        this.pendingRebirthAdv = null;
        this.forceRender();
      } else if (el.dataset.action === "toggle-auto-ult") {
        await this.callbacks.onSetAutoUltimate((el as HTMLInputElement).checked);
      } else if (el.dataset.action === "toggle-env-visible") {
        const opacity = this.snapshot?.environment.opacity ?? 0.65;
        const brightness = this.snapshot?.environment.brightness ?? 1.0;
        await this.callbacks.onSetEnvironment(
          (el as HTMLInputElement).checked,
          opacity,
          brightness
        );
      } else if (el.dataset.action === "toggle-vfx-fullscreen") {
        const opacity = this.snapshot?.vfx_settings.vfx_opacity ?? 0.3;
        const focusMode = this.snapshot?.vfx_settings.focus_mode ?? false;
        await this.callbacks.onSetVfxSettings((el as HTMLInputElement).checked, opacity, focusMode);
      } else if (el.dataset.action === "toggle-focus-mode") {
        const full = this.snapshot?.vfx_settings.fullscreen_enabled ?? true;
        const opacity = this.snapshot?.vfx_settings.vfx_opacity ?? 0.3;
        await this.callbacks.onSetVfxSettings(full, opacity, (el as HTMLInputElement).checked);
      }
    } catch (err) {
      this.showToast(typeof err === "string" ? err : "Lỗi cập nhật cài đặt");
    }
  }

  private async handleInput(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement | null;
    if (!el) return;
    if (el.dataset.action === "lan-addr-input") {
      this.lanAddrInput = el.value;
      return;
    }
    if (el.dataset.action === "env-opacity") {
      const pct = Number(el.value);
      const label = this.panelEl.querySelector<HTMLElement>('[data-live="env-opacity-pct"]');
      if (label) label.textContent = `${pct}%`;
      await this.callbacks.onSetEnvironment(
        this.snapshot?.environment.visible ?? true,
        pct / 100,
        this.snapshot?.environment.brightness ?? 1.0
      );
    } else if (el.dataset.action === "env-brightness") {
      const pct = Number(el.value);
      const label = this.panelEl.querySelector<HTMLElement>('[data-live="env-brightness-pct"]');
      if (label) label.textContent = `${pct}%`;
      await this.callbacks.onSetEnvironment(
        this.snapshot?.environment.visible ?? true,
        this.snapshot?.environment.opacity ?? 0.65,
        pct / 100
      );
    } else if (el.dataset.action === "vfx-opacity") {
      const pct = Number(el.value);
      const label = this.panelEl.querySelector<HTMLElement>('[data-live="vfx-opacity-pct"]');
      if (label) label.textContent = `${pct}%`;
      await this.callbacks.onSetVfxSettings(
        this.snapshot?.vfx_settings.fullscreen_enabled ?? true,
        pct / 100,
        this.snapshot?.vfx_settings.focus_mode ?? false
      );
    }
  }

  private async handleClick(e: MouseEvent): Promise<void> {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;
    const action = target.dataset.action;

    try {
      switch (action) {
        case "exit-app":
          await this.callbacks.onExitApp();
          break;
        case "close":
          this.callbacks.onClose();
          break;
        case "tab": {
          const tab = target.dataset.tab as PopupTab | undefined;
          if (tab) {
            this.activeTab = tab;
            this.selection = null;
            this.ensureValidSelection();
            this.forceRender();
            if (tab === "pvp") {
              void this.callbacks.onLanRefresh().catch(() => {});
            }
          }
          break;
        }
        case "subtab-shop":
          this.shopSubTab = (target.dataset.sub as ShopSubTab) ?? "gear";
          this.forceRender();
          break;
        case "subtab-skill":
          this.skillSubTab = (target.dataset.sub as SkillSubTab) ?? "skills";
          this.forceRender();
          break;
        case "subtab-map":
          this.mapSubTab = (target.dataset.sub as MapSubTab) ?? "zones";
          this.forceRender();
          break;
        case "toggle-pause":
          if (this.snapshot) await this.callbacks.onTogglePause(!this.snapshot.paused);
          break;
        case "save":
          await this.callbacks.onManualSave();
          this.showToast("Đã lưu tiến trình!");
          break;
        case "cast-ult":
          await this.callbacks.onCastUltimate();
          this.showToast("Kích hoạt Chiêu Cuối!");
          break;
        case "select-inv": {
          const id = target.dataset.id;
          if (!id) break;
          if (this.multiSelectMode) {
            const item = this.snapshot?.player.inventory.find((i) => i.instance_id === id);
            if (item?.locked) {
              this.showToast("Đồ đang khóa 🔒 không thể chọn bán!");
              break;
            }
            if (this.selectedBulkIds.has(id)) this.selectedBulkIds.delete(id);
            else this.selectedBulkIds.add(id);
          }
          this.selection = { kind: "inv", instanceId: id };
          this.forceRender();
          break;
        }
        case "toggle-multiselect":
          this.multiSelectMode = !this.multiSelectMode;
          this.selectedBulkIds.clear();
          this.forceRender();
          break;
        case "sell-selected":
          if (this.selectedBulkIds.size > 0) {
            const ids = [...this.selectedBulkIds];
            await this.callbacks.onSellSelected(ids);
            this.selectedBulkIds.clear();
            this.multiSelectMode = false;
            this.selection = null;
            this.showToast(`Đã bán ${ids.length} vật phẩm!`);
          }
          break;
        case "sell-rarity": {
          const r = target.dataset.rarity as ItemRarity | undefined;
          if (r) {
            await this.callbacks.onSellByRarity(r);
            this.selection = null;
            this.showToast(`Đã bán toàn bộ đồ ${RARITY_STYLES[r].label} (trừ đồ khóa)!`);
          }
          break;
        }
        case "expand-inventory":
          await this.callbacks.onExpandInventory();
          this.showToast("Đã mở rộng thêm +8 ô kho!");
          break;
        case "select-equipped": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot && this.snapshot?.player.equipment[slot]) {
            this.selection = { kind: "equipped", slot };
            this.forceRender();
          }
          break;
        }
        case "select-shop":
          if (target.dataset.id) {
            this.selection = { kind: "shop", offerId: target.dataset.id };
            this.forceRender();
          }
          break;
        case "select-skill":
          if (target.dataset.id) {
            this.selection = { kind: "skill", skillId: target.dataset.id };
            this.forceRender();
          }
          break;
        case "toggle-skill-equip":
          if (target.dataset.id) await this.toggleSkillInLoadout(target.dataset.id);
          break;
        case "upgrade-skill": {
          const id = target.dataset.id;
          const useGold = target.dataset.gold === "1";
          if (id) {
            await this.callbacks.onUpgradeSkill(id, useGold);
            this.showToast("Đã nâng cấp kỹ năng!");
          }
          break;
        }
        case "upgrade-talent": {
          const branch = target.dataset.branch as TalentBranch | undefined;
          const useGold = target.dataset.gold === "1";
          if (branch) {
            await this.callbacks.onUpgradeTalent(branch, useGold);
            this.showToast("Đã nâng cấp Thiên Phú!");
          }
          break;
        }
        case "equip":
          if (target.dataset.id) {
            await this.callbacks.onEquip(target.dataset.id);
            this.selection = null;
            this.showToast("Đã mặc trang bị!");
          }
          break;
        case "unequip": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot) {
            await this.callbacks.onUnequip(slot);
            this.selection = null;
            this.showToast(`Đã tháo ${SLOT_LABELS[slot]}!`);
          }
          break;
        }
        case "enhance-inv":
          if (target.dataset.id) {
            const msg = await this.callbacks.onEnhanceItem(target.dataset.id);
            this.showToast(msg);
          }
          break;
        case "enhance-eq": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot) {
            const msg = await this.callbacks.onEnhanceEquipped(slot);
            this.showToast(msg);
          }
          break;
        }
        case "reforge-inv":
          if (target.dataset.id) {
            await this.callbacks.onReforgeItem(target.dataset.id);
            this.showToast("✨ Đã Tẩy dòng thuộc tính mới!");
          }
          break;
        case "reforge-eq": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot) {
            await this.callbacks.onReforgeEquipped(slot);
            this.showToast("✨ Đã Tẩy dòng trang bị đang mặc!");
          }
          break;
        }
        case "toggle-lock":
          if (target.dataset.id) {
            await this.callbacks.onToggleLockItem(target.dataset.id);
            this.selectedBulkIds.delete(target.dataset.id);
          }
          break;
        case "sell":
          if (target.dataset.id) {
            await this.callbacks.onSell(target.dataset.id);
            this.selection = null;
            this.showToast("Đã bán vật phẩm!");
          }
          break;
        case "buy-offer":
          if (target.dataset.id) {
            await this.callbacks.onBuyShopOffer(target.dataset.id);
            this.showToast("Mua thành công! Đã thêm vào Túi Đồ.");
          }
          break;
        case "refresh-shop":
          await this.callbacks.onRefreshShop();
          this.selection = null;
          this.showToast("Đã làm mới Cửa Hàng!");
          break;
        case "upgrade-shop":
          await this.callbacks.onUpgradeShop();
          this.selection = null;
          this.showToast("Đã nâng cấp Cửa Hàng!");
          break;
        case "buy-small-potion":
          await this.callbacks.onBuySmallPotion();
          this.showToast("🧪 +1 Bình Máu Nhỏ (tự uống khi HP < 35%)!");
          break;
        case "buy-large-potion":
          await this.callbacks.onBuyLargePotion();
          this.showToast("🧪 +1 Bình Máu Lớn (tự uống khi HP < 35%)!");
          break;
        case "buy-buff":
          await this.callbacks.onBuyBuff();
          this.showToast("⚔ Thuốc Cuồng Lực: +25% ATK trong 5 phút!");
          break;
        case "buy-luck-buff":
          await this.callbacks.onBuyLuckBuff();
          this.showToast("🍀 Thuốc May Mắn: +30% Magic Find trong 5 phút!");
          break;
        case "buy-dungeon-key": {
          const msg = await this.callbacks.onBuyDungeonKey();
          this.showToast(msg);
          break;
        }
        case "buy-mystery-box": {
          const classFocused = target.dataset.cls === "1";
          const msg = await this.callbacks.onBuyMysteryBox(classFocused);
          this.showToast(msg);
          break;
        }
        case "claim-bounty":
          if (target.dataset.id) {
            const msg = await this.callbacks.onClaimBounty(target.dataset.id);
            this.showToast(msg);
          }
          break;
        case "summon-boss":
          await this.callbacks.onSummonBoss();
          this.showToast("👑 Đã triệu hồi Boss Thế Giới!");
          break;
        case "select-zone":
          if (target.dataset.id) {
            await this.callbacks.onSelectZone(target.dataset.id);
            this.showToast("Đã chuyển bản đồ!");
          }
          break;
        case "enter-portal": {
          const msg = await this.callbacks.onEnterPortal();
          this.showToast(msg);
          break;
        }
        case "lock-starter-class": {
          this.selection = null;
          await this.callbacks.onSelectClass(this.pendingStarterClass);
          this.showToast("🔒 Đã khóa Hệ phái! Đạt Lv.50 để Trọng Sinh & thăng Class Cao Cấp.");
          break;
        }
        case "open-rebirth": {
          this.activeTab = "skills";
          this.skillSubTab = "rebirth";
          if (this.snapshot) {
            this.pendingRebirthBase = this.snapshot.player.class_id;
            this.pendingRebirthAdv = this.snapshot.player.advanced_class ?? null;
          }
          this.forceRender();
          break;
        }
        case "pick-rebirth-adv": {
          const adv = target.dataset.adv ?? "";
          this.pendingRebirthAdv = adv.length > 0 ? adv : null;
          this.forceRender();
          break;
        }
        case "confirm-rebirth": {
          const base = this.pendingRebirthBase ?? this.snapshot?.player.class_id ?? "knight";
          const adv = this.pendingRebirthAdv;
          const msg = await this.callbacks.onRebirth(base, adv);
          this.selection = null;
          this.skillSubTab = "skills";
          this.showToast(msg);
          break;
        }
        case "craft-relic": {
          const itemId = target.dataset.id;
          if (itemId) {
            const msg = await this.callbacks.onCraftRelic(itemId);
            this.showToast(msg);
          }
          break;
        }
        case "select-dungeon-tier": {
          const t = Number(target.dataset.tier);
          if (t >= 1 && t <= 5) {
            this.selectedDungeonTier = t;
            this.forceRender();
          }
          break;
        }
        case "toggle-skill-filter": {
          this.skillFilterMatchedOnly = !this.skillFilterMatchedOnly;
          this.forceRender();
          break;
        }
        case "enter-dungeon": {
          const kind = target.dataset.kind as DungeonKind | undefined;
          if (kind) {
            const msg = await this.callbacks.onEnterDungeon(kind, this.selectedDungeonTier);
            this.showToast(msg);
          }
          break;
        }
        case "exit-dungeon":
          await this.callbacks.onExitDungeon();
          this.showToast("Đã rời Hầm Ngục!");
          break;
        case "lan-host": {
          const st = await this.callbacks.onLanHost();
          this.showToast(`🏠 Đã mở phòng LAN: ${st.local_ip}:${st.port}`);
          break;
        }
        case "lan-join": {
          const inp = this.panelEl.querySelector<HTMLInputElement>('[data-action="lan-addr-input"]');
          const addr = (inp?.value ?? this.lanAddrInput).trim();
          const st = await this.callbacks.onLanJoin(addr);
          this.showToast(st.status_message);
          break;
        }
        case "lan-join-room": {
          const addr = target.dataset.addr ?? "";
          if (addr) {
            const st = await this.callbacks.onLanJoin(addr);
            this.showToast(st.status_message);
          }
          break;
        }
        case "lan-ready": {
          const cur = this.snapshot?.lan_pvp?.local_ready ?? false;
          const st = await this.callbacks.onLanReady(!cur);
          this.showToast(st.local_ready ? "✅ Đã Sẵn sàng đấu LAN!" : "Đã hủy Sẵn sàng");
          break;
        }
        case "lan-leave":
          await this.callbacks.onLanLeave();
          this.showToast("Đã rời phòng LAN!");
          break;
        case "lan-refresh":
          await this.callbacks.onLanRefresh();
          this.showToast("Đã quét lại phòng LAN!");
          break;
      }
    } catch (err) {
      this.showToast(typeof err === "string" ? err : "Không thể thực hiện thao tác");
    }
  }

  private async toggleSkillInLoadout(skillId: string): Promise<void> {
    if (!this.snapshot || !this.catalog) return;
    const skill = this.skillMap.get(skillId);
    if (!skill) return;

    const classId = this.snapshot.player.class_id;
    const current = this.snapshot.player.class_loadouts[classId];
    const active = [...(current?.active_skills ?? [])];
    let ult = current?.ultimate_skill ?? "";

    if (skill.is_ultimate) {
      ult = skill.id;
    } else {
      const idx = active.indexOf(skill.id);
      if (idx >= 0) {
        if (active.length <= 1) {
          this.showToast("Phải giữ ít nhất 1 chiêu thường!");
          return;
        }
        active.splice(idx, 1);
      } else {
        if (active.length >= 4) active.shift();
        active.push(skill.id);
      }
    }

    await this.callbacks.onSetSkillLoadout(classId, active, ult);
    this.showToast("Đã cập nhật bộ kỹ năng (4 thường + 1 Ulti)!");
  }

  private patchLiveMetrics(snap: GameSnapshot): void {
    const p = snap.player;
    const st = snap.derived_stats;
    const setText = (key: string, val: string) => {
      const el = this.panelEl.querySelector<HTMLElement>(`[data-live="${key}"]`);
      if (el && el.textContent !== val) el.textContent = val;
    };
    const setWidth = (key: string, pct: number) => {
      const el = this.panelEl.querySelector<HTMLElement>(`[data-live="${key}"]`);
      const next = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
      if (el && el.style.width !== next) el.style.width = next;
    };

    setText("gold", `🪙 ${p.gold}`);
    setText("sp", `✨ ${p.skill_points} SP`);
    setText(
      "hp-text",
      p.respawn_remaining_ms > 0
        ? `☠ ${(p.respawn_remaining_ms / 1000).toFixed(1)}s`
        : `${p.current_hp}/${st.max_hp}`
    );
    setWidth("hp-bar", (p.current_hp / Math.max(1, st.max_hp)) * 100);
    setText("exp-text", `${p.exp}/${p.exp_to_next}`);
    setWidth("exp-bar", (p.exp / Math.max(1, p.exp_to_next)) * 100);
    const ultCdSec = Math.ceil((p.ultimate_cooldown_ms ?? 0) / 1000);
    setText(
      "rage-text",
      ultCdSec > 0 ? `${Math.round(p.rage)}% (${ultCdSec}s)` : `${Math.round(p.rage)}%`
    );
    setWidth("rage-bar", p.rage);
    setText("atk", `${st.atk}`);
    setText("def", `${st.def}`);
    setText("crit", `${(st.crit_rate * 100).toFixed(0)}%`);
    setText("spd", `${st.speed.toFixed(2)}x`);
    setText("boss-cd", `👑 ${formatTimeMMSS(snap.boss_spawn_remaining_ms)}`);
    setText("shop-cd", `⏱ ${formatTimeMMSS(snap.shop.refresh_remaining_ms)}`);

    const atkMs = Math.max(p.consumables?.atk_buff_remaining_ms ?? 0, p.buff_remaining_ms ?? 0);
    const luckMs = p.consumables?.luck_buff_remaining_ms ?? 0;
    const buffEl = this.panelEl.querySelector<HTMLElement>('[data-live="buff-badge"]');
    if (buffEl) {
      const parts: string[] = [];
      if (atkMs > 0) parts.push(`⚔${formatTimeMMSS(atkMs)}`);
      if (luckMs > 0) parts.push(`🍀${formatTimeMMSS(luckMs)}`);
      if (parts.length > 0) {
        buffEl.textContent = parts.join(" ");
        buffEl.classList.remove("hidden");
      } else {
        buffEl.classList.add("hidden");
      }
    }

    const ultBtn = this.panelEl.querySelector<HTMLButtonElement>('[data-live="ult-btn"]');
    if (ultBtn) {
      const ready = p.rage >= 100 && ultCdSec === 0 && p.respawn_remaining_ms === 0;
      ultBtn.disabled = !ready;
      ultBtn.textContent = ultCdSec > 0 ? `⚡ ${ultCdSec}s` : "⚡ ULTI";
      ultBtn.className = ready
        ? "px-1.5 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[10px] animate-pulse"
        : "px-1.5 py-0.5 rounded bg-slate-800 text-slate-500 text-[10px] cursor-not-allowed";
    }
  }

  private updateToastInPlace(): void {
    const el = this.panelEl.querySelector<HTMLElement>('[data-live="toast"]');
    if (!el) return;
    if (this.toastMessage) {
      el.textContent = this.toastMessage;
      el.classList.remove("hidden");
    } else {
      el.classList.add("hidden");
    }
  }

  private renderStructure(): void {
    const snap = this.snapshot;
    if (!snap || !this.catalog) {
      this.panelEl.innerHTML = `<div class="p-4 text-center text-slate-400">Đang tải Taskbar RPG v3.5...</div>`;
      return;
    }

    const p = snap.player;
    const st = snap.derived_stats;
    const pb = phaseBadge(snap.time_phase.id);
    const claimableBounties = (p.bounties ?? []).filter((b) => b.progress >= b.target).length;
    const rebirthCount = p.rebirth_count ?? 0;
    const maxCap = st.max_level_cap ?? 50 + rebirthCount * 15;
    const shards = p.relic_shards ?? 0;
    const honor = p.pvp_honor ?? 0;

    this.panelEl.innerHTML = `
      <!-- Header (32px) -->
      <div class="h-8 shrink-0 flex items-center justify-between px-2.5 bg-rpg-panel border-b border-rpg-border gap-1.5">
        <div class="flex items-center gap-1 min-w-0">
          <span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 font-bold text-[10px]">LV.${p.level}/${maxCap}</span>
          ${rebirthCount > 0 ? `<span class="px-1 py-0.5 rounded bg-fuchsia-950/90 border border-fuchsia-400/60 text-fuchsia-300 font-bold text-[9.5px]">R${rebirthCount}</span>` : ""}
          <span data-live="sp" class="px-1 py-0.5 rounded bg-cyan-950/80 border border-cyan-400/40 text-cyan-300 font-bold text-[9px]">✨${p.skill_points}SP</span>
          <span title="Mảnh Cổ Vật (rơi Hầm Ngục Tier IV–V)" class="px-1 py-0.5 rounded bg-red-950/70 border border-red-400/40 text-red-300 text-[9px] font-bold">🔮${shards}</span>
          <span title="Điểm Vinh Quang PvP LAN" class="px-1 py-0.5 rounded bg-indigo-950/70 border border-indigo-400/40 text-indigo-300 text-[9px] font-bold">🏅${honor}</span>
          <span title="${escapeHtml(snap.time_phase.bonus_desc)}" class="px-1 py-0.5 rounded border text-[8.5px] font-bold truncate ${pb.cls}">${pb.icon} ${escapeHtml(snap.time_phase.name)}</span>
          <span data-live="boss-cd" title="Đếm ngược Boss Thế Giới" class="px-1 py-0.5 rounded bg-purple-950/70 border border-purple-400/40 text-purple-200 text-[8.5px] font-bold">👑${formatTimeMMSS(snap.boss_spawn_remaining_ms)}</span>
          <span data-live="buff-badge" class="hidden px-1 py-0.5 rounded bg-emerald-950 border border-emerald-400/50 text-emerald-300 text-[8.5px] font-bold"></span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <span data-live="gold" class="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-rpg-gold font-bold text-[10px]">🪙 ${p.gold}</span>
          <button data-action="cast-ult" data-live="ult-btn" title="Tung Chiêu Cuối (Nộ 100%)" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-500 text-[10px]">⚡Nộ</button>
          <button data-action="toggle-pause" title="${snap.paused ? "Tiếp tục" : "Tạm dừng"}" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">${snap.paused ? "▶" : "⏸"}</button>
          <button data-action="save" title="Lưu ngay" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">💾</button>
          <button data-action="close" title="Ẩn bảng" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[10px]">Ẩn</button>
          <button data-action="exit-app" title="Thoát hoàn toàn Taskbar RPG" class="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 border border-rose-400/60 text-white font-bold text-[10px]">Thoát ✕</button>
        </div>
      </div>

      <!-- Fixed 3-Column Horizontal Grid (zero page scroll) -->
      <div class="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 overflow-hidden">
        <div class="col-span-3 flex flex-col justify-between bg-rpg-panel/80 border border-rpg-border rounded p-1.5 overflow-hidden">
          ${this.renderLeftColumn(snap)}
        </div>
        <div class="col-span-5 flex flex-col bg-rpg-panel/80 border border-rpg-border rounded overflow-hidden min-h-0">
          ${this.renderMiddleColumn(snap, claimableBounties)}
        </div>
        <div class="col-span-4 flex flex-col bg-rpg-panel/80 border border-rpg-border rounded p-2 overflow-hidden min-h-0">
          ${this.renderRightColumn(snap)}
        </div>
      </div>

      <div data-live="toast" class="${
        this.toastMessage ? "" : "hidden"
      } absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded bg-slate-950/95 border border-rpg-gold/80 text-rpg-gold text-[10px] font-bold shadow-lg pointer-events-none whitespace-nowrap">${escapeHtml(
        this.toastMessage ?? ""
      )}</div>
    `;

    this.reportBounds();
  }

  private renderLeftColumn(snap: GameSnapshot): string {
    const p = snap.player;
    const st = snap.derived_stats;
    const avatarUrl = this.avatarCache.get(p.class_id) ?? "";
    const baseClassDef = this.catalog?.classes.find((c) => c.id === p.class_id);
    const advClassDef = p.advanced_class
      ? (this.catalog?.advanced_classes ?? []).find((a) => a.id === p.advanced_class)
      : null;
    const isClassLocked = Boolean(p.class_locked) || p.level > 1 || (p.rebirth_count ?? 0) > 0;
    const rebirthReq = st.rebirth_required_level ?? 50 + (p.rebirth_count ?? 0) * 15;
    const canRebirth = p.level >= rebirthReq;

    let classHeaderHtml = "";
    if (!isClassLocked) {
      const opts = (this.catalog?.classes ?? [])
        .map(
          (c) =>
            `<option value="${c.id}" ${c.id === this.pendingStarterClass ? "selected" : ""}>${escapeHtml(c.name)}</option>`
        )
        .join("");
      classHeaderHtml = `
        <div class="flex items-center gap-1">
          <select data-action="pick-starter-class" class="flex-1 min-w-0 bg-rpg-card border border-amber-400/70 rounded px-1 py-0.5 text-[8.5px] font-bold text-amber-300 focus:outline-none">
            ${opts}
          </select>
          <button data-action="lock-starter-class" title="Chọn & khóa cố định hệ phái khởi đầu" class="shrink-0 px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[8px]">🔒Khóa</button>
        </div>
      `;
    } else {
      const displayName = advClassDef
        ? `✦ ${advClassDef.name}`
        : `🔒 ${baseClassDef?.name ?? p.class_id}`;
      classHeaderHtml = `
        <div class="flex items-center justify-between gap-1">
          <span title="${escapeHtml(advClassDef ? `${advClassDef.passive_name}: ${advClassDef.passive_desc}` : "Hệ phái cố định (Trọng Sinh để đổi / thăng Class Cao Cấp)")}" class="truncate text-[9px] font-bold ${advClassDef ? "text-fuchsia-300" : "text-amber-300"}">${escapeHtml(displayName)}</span>
          <button data-action="open-rebirth" title="Mở bảng Trọng Sinh & Class Cao Cấp (Yêu cầu Lv.${rebirthReq})" class="shrink-0 px-1.5 py-0.5 rounded text-[8px] font-bold ${
            canRebirth
              ? "bg-fuchsia-500 hover:bg-fuchsia-400 text-white animate-pulse"
              : "bg-slate-800 hover:bg-slate-700 text-fuchsia-300 border border-fuchsia-500/40"
          }">${canRebirth ? "✨Trọng Sinh!" : `✨Lv.${rebirthReq}`}</button>
        </div>
      `;
    }

    const equipSlotsHtml = ALL_SLOTS.map((slot) => {
      const eq = p.equipment[slot];
      const def = eq ? this.itemMap.get(eq.item_id) : null;
      const selected = this.selection?.kind === "equipped" && this.selection.slot === slot;
      const isBadWeapon = slot === "weapon" && !st.weapon_compatible;
      const borderCls = isBadWeapon
        ? "border-rose-500 animate-pulse"
        : def
          ? RARITY_STYLES[def.rarity].border
          : slot === "relic"
            ? "border-dashed border-amber-500/60"
            : "border-dashed border-slate-600";
      const textCls = def ? RARITY_STYLES[def.rarity].text : "text-slate-500";
      const enhBadge =
        eq && eq.enhance_level > 0
          ? `<span class="text-amber-300 font-bold">+${eq.enhance_level}</span>`
          : "";
      return `
        <button data-action="select-equipped" data-slot="${slot}" title="${
          def ? escapeHtml(def.name) : `${SLOT_LABELS[slot]} trống`
        }" class="px-1 py-0.5 rounded border bg-rpg-card hover:bg-slate-800 transition-colors text-left min-w-0 ${borderCls} ${
          selected ? "ring-1 ring-rpg-gold" : ""
        }">
          <div class="flex items-center justify-between text-[8.5px] leading-none">
            <span>${SLOT_ICONS[slot]}</span>${enhBadge}
          </div>
          <div class="text-[7.5px] truncate mt-0.5 font-semibold ${textCls}">${
            def ? escapeHtml(SLOT_LABELS[slot]) : slot === "relic" ? "Cổ Vật" : "Trống"
          }</div>
        </button>
      `;
    }).join("");

    // Weapon compatibility alert OR Resonance + Potions strip
    const compatBanner = !st.weapon_compatible
      ? `<div class="px-1 py-0.5 rounded bg-rose-950/90 border border-rose-500 text-rose-300 text-[8px] font-bold truncate" title="${escapeHtml(st.weapon_warning ?? "")}">⚠️ Sai vũ khí (-65% DMG)</div>`
      : st.weapon_resonance
        ? `<div class="px-1 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-[7.5px] truncate" title="${escapeHtml(st.weapon_resonance)}">✦ ${escapeHtml(st.weapon_resonance)}</div>`
        : "";

    const setBadges = (st.active_sets ?? [])
      .filter((s) => s.count >= 2)
      .map(
        (s) =>
          `<span title="${escapeHtml(s.summary)}" class="px-1 rounded bg-amber-950/80 border border-amber-400/50 text-amber-300 text-[7.5px] font-bold">${escapeHtml(s.name)} ${s.count}/4</span>`
      )
      .join(" ");

    const cons = p.consumables ?? { small_potions: 0, large_potions: 0 };

    return `
      <div class="flex items-center gap-1.5">
        <div class="w-9 h-9 shrink-0 rounded bg-slate-900/90 border ${st.has_mythic_gear ? "border-red-500" : advClassDef ? "border-fuchsia-400" : "border-rpg-border"} flex items-center justify-center overflow-hidden">
          <img src="${avatarUrl}" alt="${p.class_id}" class="w-8 h-8" style="image-rendering: pixelated;" />
        </div>
        <div class="flex-1 min-w-0 space-y-0.5">
          ${classHeaderHtml}
          <div class="space-y-0.5 text-[7.5px]">
            <div class="flex items-center gap-1">
              <span class="w-4 text-rose-300 font-bold">HP</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="hp-bar" class="h-full bg-rpg-hp" style="width:100%"></div></div>
              <span data-live="hp-text" class="w-11 text-right text-slate-300">${p.current_hp}/${st.max_hp}</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-4 text-sky-300 font-bold">XP</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="exp-bar" class="h-full bg-rpg-exp" style="width:0%"></div></div>
              <span data-live="exp-text" class="w-11 text-right text-slate-300">${p.exp}/${p.exp_to_next}</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-4 text-amber-300 font-bold">NỘ</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="rage-bar" class="h-full bg-amber-400" style="width:0%"></div></div>
              <span data-live="rage-text" class="w-11 text-right text-amber-300">${Math.round(p.rage)}%</span>
            </div>
          </div>
        </div>
      </div>

      ${compatBanner}

      <div class="grid grid-cols-2 gap-1 text-[8px]">
        <div class="px-1 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">ATK</span><span data-live="atk" class="font-bold ${st.weapon_compatible ? "text-amber-300" : "text-rose-400"}">${st.atk}</span></div>
        <div class="px-1 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">DEF</span><span data-live="def" class="font-bold text-sky-300">${st.def}</span></div>
        <div class="px-1 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">CRIT</span><span data-live="crit" class="font-bold text-rose-300">${(st.crit_rate * 100).toFixed(0)}%</span></div>
        <div class="px-1 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">SPD</span><span data-live="spd" class="font-bold text-emerald-300">${st.speed.toFixed(2)}x</span></div>
      </div>

      <div class="flex items-center justify-between gap-1 text-[7.5px] text-slate-300">
        <div class="flex items-center gap-1 min-w-0">
          ${renderElementBadge(st.attack_element, true)}
          <span title="Tự động uống khi HP < 35% (hồi 10s)">🧪${cons.small_potions}/${cons.large_potions}</span>
        </div>
        <div class="flex gap-0.5 truncate">${setBadges}</div>
      </div>

      <div class="grid grid-cols-4 gap-0.5">${equipSlotsHtml}</div>
    `;
  }

  private renderMiddleColumn(snap: GameSnapshot, claimableBounties: number): string {
    const inDungeon = Boolean(snap.active_dungeon);
    const lanActive = (snap.lan_pvp?.phase ?? "idle") !== "idle";
    const tabs: { id: PopupTab; label: string }[] = [
      { id: "inventory", label: `Túi(${snap.player.inventory.length}/${snap.player.inventory_capacity})` },
      { id: "shop", label: `Shop` },
      { id: "skills", label: snap.player.skill_points > 0 ? `Skill(${snap.player.skill_points})` : "Skill" },
      { id: "map_settings", label: snap.portal_active ? "🌀Cảnh!" : claimableBounties > 0 ? `Cảnh(${claimableBounties})` : "Đi Cảnh" },
      { id: "dungeon", label: inDungeon ? "🏰Đang đi" : `Hầm(${snap.player.dungeon?.dungeon_keys ?? 3}🔑)` },
      { id: "pvp", label: lanActive ? "⚔LAN●" : "PvP LAN" },
    ];

    const tabBar = tabs
      .map((t) => {
        const active = t.id === this.activeTab;
        return `<button data-action="tab" data-tab="${t.id}" class="flex-1 py-1.5 text-[8.5px] font-bold border-b-2 transition-colors truncate px-0.5 ${
          active
            ? "border-rpg-gold text-rpg-gold bg-rpg-card/90"
            : "border-transparent text-slate-400 hover:text-slate-200"
        }">${t.label}</button>`;
      })
      .join("");

    let content = "";
    if (this.activeTab === "inventory") content = this.renderInventoryTab(snap);
    else if (this.activeTab === "shop") content = this.renderShopTab(snap);
    else if (this.activeTab === "skills") content = this.renderSkillsTab(snap);
    else if (this.activeTab === "dungeon") content = this.renderDungeonTab(snap);
    else if (this.activeTab === "pvp") content = this.renderPvpTab(snap);
    else content = this.renderMapSettingsTab(snap);

    return `
      <div class="flex shrink-0 bg-slate-900/60 border-b border-rpg-border">${tabBar}</div>
      <div class="flex-1 min-h-0 flex flex-col p-1.5 overflow-hidden">${content}</div>
    `;
  }

  private renderInventoryTab(snap: GameSnapshot): string {
    const inv = snap.player.inventory;
    const sumRarity = (r: ItemRarity) => {
      let count = 0;
      let gold = 0;
      for (const it of inv) {
        if (!it.locked && this.itemMap.get(it.item_id)?.rarity === r) {
          count++;
          gold += this.calcItemSellPrice(it);
        }
      }
      return { count, gold };
    };
    const rCommon = sumRarity("common");
    const rUncommon = sumRarity("uncommon");
    const rRare = sumRarity("rare");

    const expandCost = snap.inventory_expand_cost;
    const expandBtn =
      expandCost !== null
        ? `<button data-action="expand-inventory" class="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold text-[8.5px]">+8 Kho (${expandCost}🪙)</button>`
        : `<span class="text-[8.5px] text-emerald-400 font-bold">MAX 100</span>`;

    const toolbar = `
      <div class="shrink-0 flex flex-wrap items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="sell-rarity" data-rarity="common" ${rCommon.count === 0 ? "disabled" : ""} title="Bán hết Trắng (+${rCommon.gold}🪙)" class="px-1.5 py-0.5 rounded border border-zinc-500/60 text-[8.5px] font-bold ${
            rCommon.count > 0 ? "bg-zinc-800 hover:bg-zinc-700 text-zinc-200" : "bg-slate-900 text-slate-600 cursor-not-allowed"
          }">Trắng(${rCommon.count})</button>
          <button data-action="sell-rarity" data-rarity="uncommon" ${rUncommon.count === 0 ? "disabled" : ""} title="Bán hết Xanh lá (+${rUncommon.gold}🪙)" class="px-1.5 py-0.5 rounded border border-emerald-500/60 text-[8.5px] font-bold ${
            rUncommon.count > 0 ? "bg-emerald-950 hover:bg-emerald-900 text-emerald-300" : "bg-slate-900 text-slate-600 cursor-not-allowed"
          }">Lá(${rUncommon.count})</button>
          <button data-action="sell-rarity" data-rarity="rare" ${rRare.count === 0 ? "disabled" : ""} title="Bán hết Xanh dương (+${rRare.gold}🪙)" class="px-1.5 py-0.5 rounded border border-sky-500/60 text-[8.5px] font-bold ${
            rRare.count > 0 ? "bg-sky-950 hover:bg-sky-900 text-sky-300" : "bg-slate-900 text-slate-600 cursor-not-allowed"
          }">Dương(${rRare.count})</button>
        </div>
        <div class="flex items-center gap-1">
          <button data-action="toggle-multiselect" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold border ${
            this.multiSelectMode
              ? "bg-amber-500 text-slate-950 border-amber-300"
              : "bg-rpg-card hover:bg-slate-800 text-slate-300 border-rpg-border"
          }">${this.multiSelectMode ? "✓ Đang chọn" : "Chọn nhiều"}</button>
          ${expandBtn}
        </div>
      </div>
    `;

    const body =
      inv.length === 0
        ? `<div class="flex-1 flex items-center justify-center text-slate-400 text-[10px]">Túi đồ trống. Hãy tiêu diệt quái hoặc mở Rương Bí Ẩn!</div>`
        : `<div class="flex-1 min-h-0 overflow-y-auto rpg-scroll grid grid-cols-2 gap-1 content-start pr-0.5">
            ${inv
              .map((entry) => {
                const def = this.itemMap.get(entry.item_id);
                if (!def) return "";
                const st = RARITY_STYLES[def.rarity];
                const isSelected =
                  this.selection?.kind === "inv" && this.selection.instanceId === entry.instance_id;
                const isBulkChecked = this.selectedBulkIds.has(entry.instance_id);
                const sellVal = this.calcItemSellPrice(entry);
                const wrongCls =
                  def.weapon_type && WEAPON_OWNER_CLASS[def.weapon_type] !== snap.player.class_id;
                const tierTag = def.tier ? `T${TIER_ROMAN[def.tier] || def.tier}` : "TI";
                return `
                  <button data-action="select-inv" data-id="${entry.instance_id}" class="text-left p-1.5 rounded border transition-colors ${st.border} ${
                    isBulkChecked
                      ? "bg-amber-900/50 ring-1 ring-amber-400"
                      : isSelected
                        ? "bg-slate-700/90 ring-1 ring-rpg-gold"
                        : "bg-rpg-card hover:bg-slate-800"
                  }">
                    <div class="flex items-center justify-between gap-1">
                      <span class="truncate font-bold text-[9px] ${st.text}">${
                        this.multiSelectMode ? (isBulkChecked ? "☑ " : "☐ ") : ""
                      }${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                        entry.enhance_level > 0 ? ` +${entry.enhance_level}` : ""
                      }</span>
                      <span class="text-[8px] shrink-0 text-slate-400">${entry.locked ? "🔒" : tierTag}</span>
                    </div>
                    <div class="flex justify-between text-[8px] text-slate-400 mt-0.5">
                      <span class="truncate ${wrongCls ? "text-rose-400" : ""}">${
                        def.weapon_type ? WEAPON_LABELS[def.weapon_type] : SLOT_LABELS[def.slot]
                      }${wrongCls ? " ⚠️" : entry.weapon_passive ? " ✦" : ""}</span>
                      <span class="text-amber-300 shrink-0">🪙${sellVal}</span>
                    </div>
                  </button>
                `;
              })
              .join("")}
          </div>`;

    let bulkFooter = "";
    if (this.multiSelectMode && this.selectedBulkIds.size > 0) {
      let totalGold = 0;
      for (const it of inv) {
        if (this.selectedBulkIds.has(it.instance_id)) totalGold += this.calcItemSellPrice(it);
      }
      bulkFooter = `
        <div class="shrink-0 pt-1 mt-1 border-t border-rpg-border/60">
          <button data-action="sell-selected" class="w-full py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px]">
            Bán ${this.selectedBulkIds.size} món đã chọn (+${totalGold} 🪙)
          </button>
        </div>
      `;
    }

    return `${toolbar}${body}${bulkFooter}`;
  }

  private renderShopTab(snap: GameSnapshot): string {
    const shop = snap.shop;
    const cons = snap.player.consumables ?? {
      small_potions: 0,
      large_potions: 0,
      atk_buff_remaining_ms: 0,
      luck_buff_remaining_ms: 0,
    };
    const dung = snap.player.dungeon;
    const keyCost = shop.dungeon_key_cost ?? 180;

    const subBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="subtab-shop" data-sub="gear" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
            this.shopSubTab === "gear" ? "bg-amber-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Trang bị</button>
          <button data-action="subtab-shop" data-sub="consumables" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
            this.shopSubTab === "consumables" ? "bg-emerald-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Tiêu hao(${cons.small_potions + cons.large_potions})</button>
          <button data-action="subtab-shop" data-sub="forge" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
            this.shopSubTab === "forge" ? "bg-red-500 text-white" : "bg-rpg-card text-amber-300 border border-amber-500/40"
          }">🔱Lò Rèn</button>
        </div>
        <div class="flex items-center gap-1 text-[8px]">
          ${
            shop.upgrade_cost !== null
              ? `<button data-action="upgrade-shop" class="px-1.5 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold">⬆Lv.${shop.level + 1}(${shop.upgrade_cost}🪙)</button>`
              : `<span class="text-amber-300 font-bold">MAX</span>`
          }
          <button data-action="refresh-shop" title="Làm mới món hàng" class="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold">🔄${shop.refresh_cost}🪙</button>
        </div>
      </div>
    `;

    if (this.shopSubTab === "forge") {
      const shards = snap.player.relic_shards ?? 0;
      const honor = snap.player.pvp_honor ?? 0;
      const relics = (this.catalog?.items ?? []).filter((it) => it.slot === "relic");
      return `${subBar}
        <div class="shrink-0 flex items-center justify-between px-1.5 py-0.5 mb-1 rounded bg-slate-900/80 border border-amber-500/40 text-[8px]">
          <span class="text-amber-300 font-bold">🔱 Chế Tạo Cổ Vật / Ấn Ký PvP (Ô thứ 7)</span>
          <span class="text-slate-200 font-bold">🔮${shards} • 🏅${honor} • 🪙${snap.player.gold}</span>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1 pr-0.5">
          ${relics
            .map((r) => {
              const st = RARITY_STYLES[r.rarity];
              const needShards = r.craft_shards ?? 0;
              const needHonor = r.craft_honor ?? 0;
              const needGold = r.craft_gold ?? 0;
              const canCraft =
                shards >= needShards && honor >= needHonor && snap.player.gold >= needGold;
              const pvpTags: string[] = [];
              if ((r.pvp_crit_resist ?? 0) > 0)
                pvpTags.push(`Kháng Crit +${Math.round((r.pvp_crit_resist ?? 0) * 100)}%`);
              if ((r.pvp_armor_pen ?? 0) > 0)
                pvpTags.push(`Xuyên Giáp PvP +${Math.round((r.pvp_armor_pen ?? 0) * 100)}%`);
              if ((r.pvp_heal_cut ?? 0) > 0)
                pvpTags.push(`Giảm Hồi Máu -${Math.round((r.pvp_heal_cut ?? 0) * 100)}%`);
              return `
                <div class="p-1.5 rounded bg-rpg-card border ${st.border} flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="font-bold text-[9px] truncate ${st.text}">🔱 ${escapeHtml(r.name)}</div>
                    <div class="text-[7.5px] text-cyan-300 truncate">${pvpTags.join(" • ")}</div>
                    <div class="text-[7.5px] text-slate-300">Cần: <b class="${shards >= needShards ? "text-emerald-300" : "text-rose-400"}">${needShards}🔮</b> • <b class="${honor >= needHonor ? "text-emerald-300" : "text-rose-400"}">${needHonor}🏅</b> • <b class="${snap.player.gold >= needGold ? "text-amber-300" : "text-rose-400"}">${needGold}🪙</b></div>
                  </div>
                  <button data-action="craft-relic" data-id="${r.id}" ${canCraft ? "" : "disabled"} class="shrink-0 px-2 py-1 rounded text-[8.5px] font-bold ${
                    canCraft
                      ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                      : "bg-slate-800 text-slate-500 cursor-not-allowed"
                  }">Chế Tạo</button>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    if (this.shopSubTab === "consumables") {
      return `${subBar}
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1 pr-0.5">
          <div class="grid grid-cols-2 gap-1">
            <button data-action="buy-small-potion" class="p-1.5 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-500/50 text-left">
              <div class="flex justify-between font-bold text-[9px] text-rose-200"><span>🧪 Máu Nhỏ</span><span class="text-amber-300">🪙${shop.small_potion_cost}</span></div>
              <div class="text-[8px] text-slate-300">Hồi 40% HP • Có: <b class="text-white">${cons.small_potions}</b></div>
            </button>
            <button data-action="buy-large-potion" class="p-1.5 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-400/70 text-left">
              <div class="flex justify-between font-bold text-[9px] text-rose-100"><span>🧪 Máu Lớn</span><span class="text-amber-300">🪙${shop.large_potion_cost}</span></div>
              <div class="text-[8px] text-slate-300">Hồi 75% HP • Có: <b class="text-white">${cons.large_potions}</b></div>
            </button>
            <button data-action="buy-buff" class="p-1.5 rounded bg-amber-950/70 hover:bg-amber-900 border border-amber-500/50 text-left">
              <div class="flex justify-between font-bold text-[9px] text-amber-200"><span>⚔ Cuồng Lực</span><span class="text-amber-300">🪙${shop.buff_cost}</span></div>
              <div class="text-[8px] text-slate-300">+25% ATK trong 5 phút</div>
            </button>
            <button data-action="buy-luck-buff" class="p-1.5 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/50 text-left">
              <div class="flex justify-between font-bold text-[9px] text-emerald-200"><span>🍀 May Mắn</span><span class="text-amber-300">🪙${shop.luck_buff_cost}</span></div>
              <div class="text-[8px] text-slate-300">+30% Magic Find 5 phút</div>
            </button>
          </div>
          <button data-action="buy-dungeon-key" class="w-full p-1.5 rounded bg-sky-950/80 hover:bg-sky-900 border border-sky-400/60 text-left flex items-center justify-between">
            <div>
              <div class="font-bold text-[9.5px] text-sky-200">🔑 Chìa Khóa Hầm Ngục (+1)</div>
              <div class="text-[8px] text-slate-300">Đang có: <b class="text-sky-300">${dung?.dungeon_keys ?? 3}/${dung?.max_dungeon_keys ?? 10}</b> • Tự hồi mỗi 15p</div>
            </div>
            <span class="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 font-bold text-[9.5px]">🪙${keyCost}</span>
          </button>
        </div>
      `;
    }

    const mysteryRow = `
      <div class="shrink-0 grid grid-cols-2 gap-1 mb-1">
        <button data-action="buy-mystery-box" data-cls="1" title="Tối đa bậc Tím (Epic) — Đồ Cam/Đỏ chỉ rơi Hầm Ngục!" class="px-2 py-1 rounded bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-400/60 text-indigo-200 text-[8.5px] font-bold flex justify-between">
          <span>🎁 Rương Class (Max Tím)</span><span class="text-amber-300">🪙${shop.mystery_box_cost}</span>
        </button>
        <button data-action="buy-mystery-box" data-cls="0" title="Tối đa bậc Tím (Epic) — Đồ Cam/Đỏ chỉ rơi Hầm Ngục!" class="px-2 py-1 rounded bg-purple-950/80 hover:bg-purple-900 border border-purple-400/60 text-purple-200 text-[8.5px] font-bold flex justify-between">
          <span>🎲 Rương Bí Ẩn</span><span class="text-amber-300">🪙${shop.mystery_box_cost}</span>
        </button>
      </div>
    `;

    const offersGrid = `
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll grid grid-cols-2 gap-1 content-start pr-0.5">
        ${shop.offers
          .map((o) => {
            const def = this.itemMap.get(o.item.item_id);
            if (!def) return "";
            const st = RARITY_STYLES[def.rarity];
            const selected = this.selection?.kind === "shop" && this.selection.offerId === o.offer_id;
            const canAfford = snap.player.gold >= o.price;
            return `
              <button data-action="select-shop" data-id="${o.offer_id}" class="text-left p-1.5 rounded border transition-colors ${st.border} ${
                o.sold
                  ? "opacity-45 bg-slate-900"
                  : selected
                    ? "bg-slate-700/90 ring-1 ring-rpg-gold"
                    : "bg-rpg-card hover:bg-slate-800"
              }">
                <div class="truncate font-bold text-[9px] ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</div>
                <div class="flex justify-between text-[8px] mt-0.5">
                  <span class="text-slate-400 truncate">${o.sold ? "Đã mua" : def.weapon_type ? WEAPON_LABELS[def.weapon_type] : SLOT_LABELS[def.slot]}</span>
                  <span class="${canAfford ? "text-rpg-gold" : "text-rose-400"} font-bold">🪙${o.price}</span>
                </div>
              </button>
            `;
          })
          .join("")}
      </div>
    `;

    return `${subBar}${mysteryRow}${offersGrid}`;
  }

  private renderSkillsTab(snap: GameSnapshot): string {
    const p = snap.player;
    const st = snap.derived_stats;
    const loadout = p.class_loadouts[p.class_id];
    const activeCount = loadout?.active_skills.length ?? 0;
    const rebirthReq = st.rebirth_required_level ?? 50 + (p.rebirth_count ?? 0) * 15;
    const canRebirth = p.level >= rebirthReq;

    const subBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="subtab-skill" data-sub="skills" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
            this.skillSubTab === "skills" ? "bg-sky-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Chiêu(${activeCount}/4+1)</button>
          <button data-action="subtab-skill" data-sub="talents" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
            this.skillSubTab === "talents" ? "bg-amber-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Thiên Phú</button>
          <button data-action="subtab-skill" data-sub="rebirth" class="px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
            this.skillSubTab === "rebirth"
              ? "bg-fuchsia-500 text-white"
              : canRebirth
                ? "bg-fuchsia-950 text-fuchsia-300 border border-fuchsia-400 animate-pulse"
                : "bg-rpg-card text-fuchsia-300"
          }">✨Trọng Sinh</button>
        </div>
        ${
          this.skillSubTab === "skills"
            ? `<div class="flex items-center gap-1">
                <button data-action="toggle-skill-filter" class="px-1.5 py-0.5 rounded text-[8px] font-bold border ${
                  this.skillFilterMatchedOnly
                    ? "bg-emerald-950 border-emerald-400/70 text-emerald-300"
                    : "bg-slate-800 border-slate-600 text-slate-300"
                }">${this.skillFilterMatchedOnly ? "✓Khớp Vũ Khí" : "Tất cả"}</button>
                <label class="flex items-center gap-0.5 cursor-pointer text-[8px] text-amber-300">
                  <input type="checkbox" data-action="toggle-auto-ult" ${p.auto_ultimate ? "checked" : ""} class="accent-amber-400" />
                  Auto
                </label>
              </div>`
            : `<span class="text-[8px] text-fuchsia-300 font-bold">R${p.rebirth_count ?? 0} (+${(p.rebirth_count ?? 0) * 25}%)</span>`
        }
      </div>
    `;

    if (this.skillSubTab === "rebirth") {
      const targetBase: ClassId = this.pendingRebirthBase ?? p.class_id;
      const advOptions = (this.catalog?.advanced_classes ?? []).filter(
        (a) => a.base_class === targetBase
      );
      const baseOpts = (this.catalog?.classes ?? [])
        .map(
          (c) =>
            `<option value="${c.id}" ${c.id === targetBase ? "selected" : ""}>${escapeHtml(c.name)}</option>`
        )
        .join("");

      return `${subBar}
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1.5 pr-0.5 text-[8.5px]">
          <div class="p-1.5 rounded bg-fuchsia-950/40 border border-fuchsia-500/50 flex items-center justify-between gap-2">
            <div>
              <div class="font-bold text-fuchsia-200">✨ Trọng Sinh Lần ${(p.rebirth_count ?? 0) + 1} (Yêu cầu Lv.${rebirthReq})</div>
              <div class="text-[7.5px] text-slate-300">Về Lv.1 (giữ Kho, Vàng, Map, 🔮, 🏅) • +25% Toàn chỉ số vĩnh viễn • +15 Max Lv</div>
            </div>
            <span class="shrink-0 font-bold ${canRebirth ? "text-emerald-300" : "text-rose-300"}">Lv.${p.level}/${rebirthReq}</span>
          </div>

          <div class="flex items-center gap-1.5">
            <span class="text-slate-300 font-bold shrink-0">Hệ phái mới:</span>
            <select data-action="pick-rebirth-base" class="flex-1 bg-rpg-card border border-rpg-border rounded px-1.5 py-0.5 text-[8.5px] font-bold text-amber-300">
              ${baseOpts}
            </select>
          </div>

          <div class="grid grid-cols-2 gap-1">
            ${advOptions
              .map((a) => {
                const picked = this.pendingRebirthAdv === a.id;
                return `
                  <button data-action="pick-rebirth-adv" data-adv="${a.id}" class="p-1.5 rounded border text-left transition-colors ${
                    picked
                      ? "bg-fuchsia-950/80 border-fuchsia-400 ring-1 ring-fuchsia-300"
                      : "bg-rpg-card border-rpg-border hover:bg-slate-800"
                  }">
                    <div class="font-bold text-[8.5px] text-fuchsia-200 truncate">✦ ${escapeHtml(a.name)}</div>
                    <div class="text-[7.5px] text-amber-300 truncate">${escapeHtml(a.passive_name)}</div>
                    <div class="text-[7px] text-slate-300 leading-tight mt-0.5">${escapeHtml(a.passive_desc)}</div>
                  </button>
                `;
              })
              .join("")}
          </div>

          <button data-action="confirm-rebirth" ${canRebirth ? "" : "disabled"} class="w-full py-1 rounded font-bold text-[9.5px] ${
            canRebirth
              ? "bg-fuchsia-600 hover:bg-fuchsia-500 text-white"
              : "bg-slate-800 text-slate-500 cursor-not-allowed"
          }">${
            canRebirth
              ? `✨ Xác Nhận Trọng Sinh${this.pendingRebirthAdv ? ` → Thăng Class Cao Cấp!` : ` (Giữ nhánh cơ bản)`}`
              : `🔒 Đạt Lv.${rebirthReq} để mở khóa Trọng Sinh`
          }</button>
        </div>
      `;
    }

    if (this.skillSubTab === "talents") {
      const tal = p.talents ?? { might: 0, vitality: 0, fortune: 0, agility: 0 };
      const branches: { key: TalentBranch; title: string; desc: string; rank: number; cls: string }[] = [
        { key: "might", title: "⚔ Sức Mạnh", desc: "+6% ATK • +1.5% Crit/cấp", rank: tal.might, cls: "border-rose-500/50 text-rose-300" },
        { key: "vitality", title: "🛡 Sinh Tồn", desc: "+8% HP • +6% DEF/cấp", rank: tal.vitality, cls: "border-emerald-500/50 text-emerald-300" },
        { key: "fortune", title: "💰 Tài Phú", desc: "+10% Gold • +8% MF/cấp", rank: tal.fortune, cls: "border-amber-500/50 text-amber-300" },
        { key: "agility", title: "⚡ Thần Tốc", desc: "+4% Tốc đánh • +2% CDR/cấp", rank: tal.agility, cls: "border-sky-500/50 text-sky-300" },
      ];
      return `${subBar}
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll grid grid-cols-2 gap-1.5 content-start pr-0.5">
          ${branches
            .map((b) => {
              const gCost = talentUpgradeGoldCost(b.rank, this.catalog?.balance);
              const maxed = b.rank >= MAX_TALENT_LEVEL;
              return `
                <div class="p-1.5 rounded bg-rpg-card border ${b.cls} flex flex-col justify-between gap-1">
                  <div>
                    <div class="flex justify-between font-bold text-[9.5px]"><span>${b.title}</span><span>${b.rank}/${MAX_TALENT_LEVEL}</span></div>
                    <div class="text-[8px] text-slate-400">${b.desc}</div>
                  </div>
                  <div class="flex gap-1">
                    <button data-action="upgrade-talent" data-branch="${b.key}" data-gold="0" ${maxed || p.skill_points === 0 ? "disabled" : ""} class="flex-1 py-0.5 rounded text-[8.5px] font-bold ${
                      !maxed && p.skill_points > 0 ? "bg-cyan-600 hover:bg-cyan-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                    }">+1 (1 SP)</button>
                    <button data-action="upgrade-talent" data-branch="${b.key}" data-gold="1" ${maxed || p.gold < gCost ? "disabled" : ""} class="flex-1 py-0.5 rounded text-[8.5px] font-bold ${
                      !maxed && p.gold >= gCost ? "bg-amber-600 hover:bg-amber-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                    }">🪙${gCost}</button>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    const activeIds = new Set(loadout?.active_skills ?? []);
    const ultId = loadout?.ultimate_skill ?? "";

    const isMatchedWeapon = (sk: SkillDef) => {
      const pref = sk.preferred_weapons ?? [];
      return (
        pref.length === 0 ||
        (st.equipped_weapon_type !== null && pref.includes(st.equipped_weapon_type))
      );
    };

    const classSkills = (this.catalog?.skills ?? []).filter((s) => {
      if (s.class_id !== p.class_id) return false;
      if (s.advanced_class_req && s.advanced_class_req !== p.advanced_class) return false;
      if (this.skillFilterMatchedOnly && !isMatchedWeapon(s) && !activeIds.has(s.id) && ultId !== s.id) {
        return false;
      }
      return true;
    });

    const renderCard = (sk: SkillDef) => {
      const equipped = sk.is_ultimate ? ultId === sk.id : activeIds.has(sk.id);
      const selected = this.selection?.kind === "skill" && this.selection.skillId === sk.id;
      const skLv = p.skill_levels?.[sk.id] ?? 1;
      const pref = sk.preferred_weapons ?? [];
      const weaponMatch = isMatchedWeapon(sk);
      const isAdv = Boolean(sk.advanced_class_req);
      return `
        <button data-action="select-skill" data-id="${sk.id}" class="w-full text-left px-1.5 py-1 rounded border flex items-center justify-between gap-1 transition-colors ${
          !weaponMatch
            ? "border-yellow-500/70 bg-yellow-950/25"
            : isAdv
              ? "border-fuchsia-400/80 bg-fuchsia-950/35"
              : sk.is_ultimate
                ? "border-amber-400/80 bg-amber-950/30"
                : equipped
                  ? "border-emerald-500/80 bg-emerald-950/30"
                  : "border-rpg-border bg-rpg-card hover:bg-slate-800"
        } ${selected ? "ring-1 ring-rpg-gold" : ""}">
          <div class="min-w-0">
            <div class="font-bold text-[8.5px] truncate ${
              isAdv ? "text-fuchsia-300" : sk.is_ultimate ? "text-amber-300" : "text-slate-100"
            }">${isAdv ? "✦ " : sk.is_ultimate ? "★ " : ""}${escapeHtml(sk.name)} <span class="text-cyan-300">Lv.${skLv}</span></div>
            <div class="text-[7.5px] truncate ${weaponMatch ? "text-emerald-300/90" : "text-yellow-300"}">${
              !weaponMatch
                ? `⚠ Cần: ${pref.map((w) => WEAPON_LABELS[w]).join("/")}`
                : sk.is_ultimate
                  ? "Chiêu Cuối (100% Nộ)"
                  : `${(sk.cooldown_ms / 1000).toFixed(1)}s • ${(sk.damage_mult * 100).toFixed(0)}%`
            }</div>
          </div>
          <span class="shrink-0 px-1 py-0.5 rounded text-[7.5px] font-bold ${
            equipped ? "bg-emerald-600/80 text-white" : "bg-slate-800 text-slate-400"
          }">${equipped ? "Lắp" : "Tắt"}</span>
        </button>
      `;
    };

    const normals = classSkills.filter((s) => !s.is_ultimate);
    const ults = classSkills.filter((s) => s.is_ultimate);

    return `${subBar}
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1 pr-0.5">
        <div class="grid grid-cols-2 gap-1">${normals.map(renderCard).join("")}</div>
        <div class="grid grid-cols-2 gap-1">${ults.map(renderCard).join("")}</div>
      </div>
    `;
  }

  private renderMapSettingsTab(snap: GameSnapshot): string {
    const bounties = snap.player.bounties ?? [];
    const readyCount = bounties.filter((b) => b.progress >= b.target).length;

    const subBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="subtab-map" data-sub="zones" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.mapSubTab === "zones" ? "bg-sky-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Đi Cảnh & Cài Đặt</button>
          <button data-action="subtab-map" data-sub="bounties" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.mapSubTab === "bounties" ? "bg-amber-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">🎯 Truy Nã${readyCount > 0 ? ` (${readyCount}✓)` : ""}</button>
        </div>
        <button data-action="summon-boss" ${snap.monsters.some((m) => m.is_boss) || Boolean(snap.active_dungeon) ? "disabled" : ""} class="px-1.5 py-0.5 rounded font-bold text-[8.5px] ${
          snap.monsters.some((m) => m.is_boss) || Boolean(snap.active_dungeon)
            ? "bg-slate-800 text-slate-500 cursor-not-allowed"
            : "bg-rose-600 hover:bg-rose-500 text-white"
        }">👑 Triệu hồi Boss</button>
      </div>
    `;

    if (this.mapSubTab === "bounties") {
      return `${subBar}
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1.5 pr-0.5">
          ${bounties
            .map((b) => {
              const done = b.progress >= b.target;
              const pct = Math.min(100, Math.round((b.progress / Math.max(1, b.target)) * 100));
              return `
                <div class="p-1.5 rounded bg-rpg-card border ${done ? "border-emerald-400" : "border-rpg-border"} flex items-center justify-between gap-2">
                  <div class="flex-1 min-w-0">
                    <div class="font-bold text-[9.5px] text-slate-100 truncate">${escapeHtml(b.title)}</div>
                    <div class="flex items-center gap-1.5 mt-0.5">
                      <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div class="h-full ${done ? "bg-emerald-400" : "bg-amber-400"}" style="width:${pct}%"></div></div>
                      <span class="text-[8.5px] font-bold text-slate-300">${b.progress}/${b.target}</span>
                    </div>
                    <div class="text-[8px] text-amber-300 mt-0.5">Thưởng: ${escapeHtml(b.reward_label)}</div>
                  </div>
                  <button data-action="claim-bounty" data-id="${b.id}" ${done ? "" : "disabled"} class="shrink-0 px-2 py-1 rounded text-[9px] font-bold ${
                    done
                      ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950 animate-pulse"
                      : "bg-slate-800 text-slate-500 cursor-not-allowed"
                  }">${done ? "Nhận!" : "Đang làm"}</button>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    const zones = this.catalog?.zones ?? [];
    const quests = this.catalog?.quests ?? [];
    const camp = snap.player.campaign;
    const unlockedSet = new Set(camp?.unlocked_zones ?? [zones[0]?.id ?? "slime_forest"]);
    const activeQuest = camp?.active_quest_id
      ? quests.find((q) => q.id === camp.active_quest_id)
      : null;

    let storyCard = "";
    if (snap.portal_active) {
      storyCard = `
        <div class="p-1.5 rounded bg-cyan-950/70 border border-cyan-400/70 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="font-bold text-[9px] text-cyan-200 truncate">🌀 Cổng Dịch Chuyển đã mở!</div>
            <div class="text-[8px] text-slate-300 truncate">Bấm Cổng bên phải Taskbar hoặc qua ngay → ${escapeHtml(snap.portal_target_zone_name ?? "Bản đồ kế")}</div>
          </div>
          <button data-action="enter-portal" class="shrink-0 px-2 py-1 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-[8.5px] animate-pulse">🌀 Qua Màn</button>
        </div>
      `;
    } else if (activeQuest && camp) {
      const qProg = camp.quest_progress?.[activeQuest.id] ?? 0;
      const pct = Math.min(100, Math.round((qProg / Math.max(1, activeQuest.target)) * 100));
      storyCard = `
        <div class="p-1.5 rounded bg-amber-950/40 border border-amber-500/50 space-y-0.5">
          <div class="flex items-center justify-between gap-1 text-[8.5px]">
            <span class="font-bold text-amber-200 truncate">📜 Chính tuyến ${activeQuest.stage}/3: ${escapeHtml(activeQuest.title)}</span>
            <span class="shrink-0 text-amber-300 font-bold">${qProg}/${activeQuest.target}</span>
          </div>
          <div class="h-1 bg-slate-900 rounded overflow-hidden"><div class="h-full bg-amber-400" style="width:${pct}%"></div></div>
          <div class="flex justify-between text-[7.5px] text-slate-300">
            <span class="truncate">${escapeHtml(activeQuest.description)}</span>
            <span class="shrink-0 text-cyan-300 ml-1">+${activeQuest.reward_gold}🪙 ${activeQuest.reward_keys > 0 ? `+${activeQuest.reward_keys}🔑` : ""}</span>
          </div>
        </div>
      `;
    }

    const envPct = Math.round(snap.environment.opacity * 100);
    const brightPct = Math.round((snap.environment.brightness ?? 1.0) * 100);
    const vfxPct = Math.round(snap.vfx_settings.vfx_opacity * 100);

    const zoneCards = zones
      .map((z, idx) => {
        const current = z.id === snap.active_zone_id && !snap.active_dungeon;
        const campUnlocked = unlockedSet.has(z.id);
        const lvOk = snap.player.level >= z.min_level;
        const canEnter = campUnlocked && lvOk;
        const biomeTip = z.biome_effect?.summary ? ` • ${z.biome_effect.summary}` : "";
        return `
          <div title="${escapeHtml(z.description + biomeTip)}" class="px-1.5 py-1 rounded bg-rpg-card border ${
            current ? "border-rpg-gold" : campUnlocked ? "border-rpg-border" : "border-slate-800 opacity-65"
          } flex items-center justify-between gap-1">
            <div class="min-w-0 flex items-center gap-1">
              <span class="text-[8px] font-bold text-slate-400">M${z.order ?? idx + 1}</span>
              ${renderElementBadge(z.element, true)}
              <span class="font-bold text-[8.5px] truncate">${escapeHtml(z.name)}</span>
            </div>
            ${
              current
                ? `<span class="shrink-0 text-[7.5px] font-bold text-rpg-gold">ĐANG ĐI</span>`
                : `<button data-action="select-zone" data-id="${z.id}" ${canEnter ? "" : "disabled"} class="shrink-0 px-1.5 py-0.5 rounded text-[7.5px] font-bold ${
                    canEnter ? "bg-sky-600 hover:bg-sky-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                  }">${!campUnlocked ? "🔒Ải" : !lvOk ? `Lv.${z.min_level}` : "Đến"}</button>`
            }
          </div>
        `;
      })
      .join("");

    return `${subBar}
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1 pr-0.5">
        ${storyCard}
        <div class="grid grid-cols-2 gap-1">${zoneCards}</div>
        <div class="grid grid-cols-2 gap-1">
          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-0.5">
            <div class="flex items-center justify-between text-[8px]">
              <label class="flex items-center gap-1 cursor-pointer font-bold text-slate-200">
                <input type="checkbox" data-action="toggle-env-visible" ${snap.environment.visible ? "checked" : ""} class="accent-emerald-400" />
                Mờ nền
              </label>
              <span class="text-sky-300 font-bold" data-live="env-opacity-pct">${envPct}%</span>
            </div>
            <input type="range" min="0" max="100" step="2" value="${envPct}" data-action="env-opacity" class="w-full h-1 accent-sky-400 cursor-pointer" />
            <div class="flex items-center justify-between text-[8px]">
              <span class="font-bold text-emerald-200">Độ sáng</span>
              <span class="text-emerald-300 font-bold" data-live="env-brightness-pct">${brightPct}%</span>
            </div>
            <input type="range" min="50" max="150" step="2" value="${brightPct}" data-action="env-brightness" class="w-full h-1 accent-emerald-400 cursor-pointer" />
          </div>
          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-1 flex flex-col justify-center">
            <div class="flex items-center justify-between text-[8px]">
              <label class="flex items-center gap-1 cursor-pointer font-bold text-amber-200">
                <input type="checkbox" data-action="toggle-vfx-fullscreen" ${snap.vfx_settings.fullscreen_enabled ? "checked" : ""} class="accent-amber-400" />
                VFX Chiêu cuối
              </label>
              <span class="text-amber-300 font-bold" data-live="vfx-opacity-pct">${Math.min(35, vfxPct)}%</span>
            </div>
            <input type="range" min="10" max="35" step="1" value="${Math.min(35, vfxPct)}" data-action="vfx-opacity" class="w-full h-1 accent-amber-400 cursor-pointer" />
            <label class="flex items-center gap-1 cursor-pointer text-[8px] font-bold text-cyan-200">
              <input type="checkbox" data-action="toggle-focus-mode" ${snap.vfx_settings.focus_mode ? "checked" : ""} class="accent-cyan-400" />
              Chế độ Tập trung
            </label>
          </div>
        </div>
      </div>
    `;
  }

  private renderDungeonTab(snap: GameSnapshot): string {
    const d = snap.player.dungeon ?? {
      dungeon_keys: 3,
      max_dungeon_keys: 10,
      key_regen_remaining_ms: 900000,
      highest_tower_floor: 0,
      total_clears: 0,
    };
    const active = snap.active_dungeon;
    const keyCost = snap.shop.dungeon_key_cost ?? 180;
    const hasKey = d.dungeon_keys > 0;
    const lockedByRun = Boolean(active);
    const tierMeta =
      DUNGEON_TIER_INFO.find((t) => t.tier === this.selectedDungeonTier) ?? DUNGEON_TIER_INFO[0];

    const topBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60 text-[8.5px]">
        <div class="flex items-center gap-1">
          <span class="px-1.5 py-0.5 rounded bg-sky-950 border border-sky-400/50 text-sky-300 font-bold">🔑 ${d.dungeon_keys}/${d.max_dungeon_keys}</span>
          <span class="text-slate-400">Hồi: ${formatTimeMMSS(d.key_regen_remaining_ms)}</span>
        </div>
        <div class="flex items-center gap-1">
          <button data-action="buy-dungeon-key" class="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold">+1🔑(${keyCost}🪙)</button>
          ${
            active
              ? `<button data-action="exit-dungeon" class="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold">🚪 Rời</button>`
              : ""
          }
        </div>
      </div>
    `;

    const tierSelector = `
      <div class="shrink-0 mb-1 space-y-0.5">
        <div class="grid grid-cols-5 gap-1">
          ${DUNGEON_TIER_INFO.map((t) => {
            const sel = t.tier === this.selectedDungeonTier;
            return `<button data-action="select-dungeon-tier" data-tier="${t.tier}" class="py-0.5 rounded border text-[8px] font-bold transition-colors ${
              sel
                ? t.tier === 5
                  ? "bg-red-600 border-red-300 text-white"
                  : "bg-amber-500 border-amber-300 text-slate-950"
                : `bg-rpg-card hover:bg-slate-800 ${t.color}`
            }">Tier ${t.roman}</button>`;
          }).join("")}
        </div>
        <div class="px-1.5 py-0.5 rounded bg-slate-900/90 border ${tierMeta.color} flex items-center justify-between text-[7.5px]">
          <span class="font-bold truncate">Tier ${tierMeta.roman} (${tierMeta.reqLabel}): ${tierMeta.scaleLabel}</span>
          <span class="shrink-0 ml-1 font-bold">${tierMeta.dropLabel}</span>
        </div>
      </div>
    `;

    const activeBanner = active
      ? `<div class="p-1 rounded bg-sky-950/70 border border-sky-400/70 text-[8px] flex items-center justify-between mb-1">
          <span class="font-bold text-sky-200 truncate">🏰 ${escapeHtml(active.name)}${active.kind === "endless_tower" ? ` Tầng ${active.floor}` : ""} • Đợt ${active.wave}/${active.total_waves}</span>
          <span class="text-amber-300 font-bold shrink-0">💀${active.enemies_killed} • 🪙+${active.gold_earned}</span>
        </div>`
      : "";

    const modes: {
      kind: DungeonKind;
      icon: string;
      title: string;
      record: string;
      desc: string;
      border: string;
    }[] = [
      {
        kind: "endless_tower",
        icon: "🗼",
        title: "Tháp Vô Tận",
        record: `Kỷ lục: Tầng ${d.highest_tower_floor}`,
        desc: "3 đợt quái + Boss mỗi tầng. Rương vượt tầng rơi đồ Huyền Thoại / Thần Thoại độc quyền!",
        border: "border-purple-500/60",
      },
      {
        kind: "gold_vault",
        icon: "💰",
        title: "Kho Báu Cổ Đại (60s)",
        record: `Vượt ải: ${d.total_clears}`,
        desc: "60s săn Goblin & Mimic. Hạ ≥6 mục tiêu nhận Rương Hoàn Thành + Mảnh Cổ Vật (T4-T5).",
        border: "border-amber-500/60",
      },
      {
        kind: "boss_rush",
        icon: "👑",
        title: "Đấu Trường Boss (4 Boss)",
        record: `Vượt ải: ${d.total_clears}`,
        desc: "4 Boss liên tiếp. Tỉ lệ rơi Huyền Thoại, Thần Thoại (T4-T5) & Mảnh Cổ Vật cao nhất!",
        border: "border-rose-500/60",
      },
    ];

    return `${topBar}${tierSelector}${activeBanner}
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1 pr-0.5">
        ${modes
          .map(
            (m) => `
          <div class="p-1 rounded bg-rpg-card border ${m.border} flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="font-bold text-[9px] text-slate-100">${m.icon} ${m.title}</span>
                <span class="text-[7.5px] text-cyan-300 font-bold">${m.record}</span>
              </div>
              <div class="text-[7.5px] text-slate-400 truncate">${m.desc}</div>
            </div>
            <button data-action="enter-dungeon" data-kind="${m.kind}" ${lockedByRun || !hasKey ? "disabled" : ""} class="shrink-0 px-2 py-1 rounded text-[8px] font-bold ${
              !lockedByRun && hasKey
                ? this.selectedDungeonTier >= 5
                  ? "bg-red-600 hover:bg-red-500 text-white"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "bg-slate-800 text-slate-500 cursor-not-allowed"
            }">${lockedByRun ? "Đang đi" : `Vào T${tierMeta.roman} (1🔑)`}</button>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  }

  private renderPvpTab(snap: GameSnapshot): string {
    const lp = snap.lan_pvp;
    const rec = snap.player.pvp_record ?? { wins: 0, losses: 0 };
    const st = snap.derived_stats;
    const honor = snap.player.pvp_honor ?? 0;
    const phase = lp?.phase ?? "idle";
    const localIp = lp?.local_ip ?? "127.0.0.1";
    const port = lp?.port ?? 24680;
    const rooms = lp?.discovered_rooms ?? [];

    const topBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60 text-[8.5px]">
        <span class="text-cyan-300 font-bold truncate" title="Chia sẻ IP:Port này cho máy cùng Wi-Fi/LAN">🌐 ${escapeHtml(localIp)}:${port}</span>
        <div class="flex items-center gap-1 shrink-0">
          <span title="Điểm Vinh Quang PvP dùng để chế Cổ Vật tại Shop → Lò Rèn" class="px-1 py-0.5 rounded bg-indigo-950/80 border border-indigo-400/50 text-indigo-300 font-bold">🏅${honor}</span>
          <span class="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-400/50 text-amber-300 font-bold">🏆 ${rec.wins}W-${rec.losses}L</span>
          <button data-action="lan-refresh" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold">🔄</button>
        </div>
      </div>
    `;

    const pvpStatsStrip = `
      <div class="px-1.5 py-0.5 rounded bg-slate-900/75 border border-rpg-border/60 text-[7.5px] text-slate-300 flex items-center justify-between">
        <span>🔱 Kháng Crit: <b class="text-sky-300">${Math.round((st.pvp_crit_resist ?? 0) * 100)}%</b> • Xuyên Giáp: <b class="text-amber-300">${Math.round((st.pvp_armor_pen ?? 0) * 100)}%</b> • Giảm Hồi: <b class="text-rose-300">${Math.round((st.pvp_heal_cut ?? 0) * 100)}%</b></span>
        <span class="text-emerald-300 font-bold">Thắng +25🏅 / Thua +10🏅</span>
      </div>
    `;

    if (phase === "idle") {
      const roomListHtml =
        rooms.length === 0
          ? `<div class="text-[8.5px] text-slate-400 text-center py-2">Đang tự động quét phòng LAN (UDP 24681)... Hoặc tạo phòng / nhập IP bên trên.</div>`
          : rooms
              .map(
                (r) => `
              <div class="px-2 py-1 rounded bg-rpg-card border border-purple-500/50 flex items-center justify-between gap-1">
                <div class="min-w-0">
                  <div class="font-bold text-[9px] text-purple-200 truncate">${escapeHtml(r.room_name)} (Lv.${r.level})</div>
                  <div class="text-[8px] text-slate-400">${escapeHtml(r.ip)}:${r.port}</div>
                </div>
                <button data-action="lan-join-room" data-addr="${escapeHtml(`${r.ip}:${r.port}`)}" class="shrink-0 px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold text-[8.5px]">Vào</button>
              </div>
            `
              )
              .join("");

      return `${topBar}
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1 pr-0.5">
          ${pvpStatsStrip}
          <div class="flex gap-1">
            <button data-action="lan-host" class="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[9px] shrink-0">🏠 Tạo Phòng LAN</button>
            <input type="text" data-action="lan-addr-input" value="${escapeHtml(this.lanAddrInput)}" placeholder="192.168.1.x:24680" class="flex-1 min-w-0 px-2 py-0.5 rounded bg-slate-900 border border-rpg-border text-[9px] text-slate-100 focus:outline-none focus:border-cyan-400" />
            <button data-action="lan-join" class="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold text-[9px] shrink-0">🔌 Vào</button>
          </div>
          <div class="text-[8px] text-slate-400">Phòng LAN tự động phát hiện trong cùng mạng Wi-Fi/LAN:</div>
          <div class="space-y-1">${roomListHtml}</div>
        </div>
      `;
    }

    const lf = lp?.local_fighter;
    const opp = lp?.opponent;
    const advName = (id?: string | null) =>
      id ? (this.catalog?.advanced_classes ?? []).find((a) => a.id === id)?.name ?? id : "";
    const localTag = `${(lf?.rebirth_count ?? snap.player.rebirth_count ?? 0) > 0 ? `[R${lf?.rebirth_count ?? snap.player.rebirth_count}] ` : ""}${advName(lf?.advanced_class ?? snap.player.advanced_class)}`;
    const oppTag = opp
      ? `${(opp.rebirth_count ?? 0) > 0 ? `[R${opp.rebirth_count}] ` : ""}${advName(opp.advanced_class)}`
      : "";

    return `${topBar}
      <div class="flex-1 min-h-0 flex flex-col justify-between gap-1">
        <div class="px-2 py-1 rounded bg-purple-950/60 border border-purple-400/50 text-[8.5px] text-purple-200 font-bold truncate">${escapeHtml(
          lp?.status_message ?? ""
        )}</div>
        <div class="grid grid-cols-2 gap-1.5 text-[8.5px]">
          <div class="p-1.5 rounded bg-rpg-card border border-emerald-500/50">
            <div class="font-bold text-emerald-300 truncate">${lf?.has_mythic ? "🔴" : lf?.has_legendary ? "🟠" : ""}${escapeHtml(lf?.name ?? snap.player.name)}</div>
            <div class="text-[7.5px] text-fuchsia-300 truncate">${escapeHtml(localTag || "Hệ phái cơ bản")}</div>
            <div class="text-slate-300">Lv.${lf?.level ?? snap.player.level} • HP ${lf?.hp ?? 0}/${lf?.max_hp ?? 0}</div>
            <div class="mt-0.5 font-bold ${lp?.local_ready ? "text-emerald-400" : "text-slate-400"}">${lp?.local_ready ? "✅ Sẵn sàng" : "⏳ Chưa sẵn sàng"}</div>
          </div>
          <div class="p-1.5 rounded bg-rpg-card border border-rose-500/50">
            <div class="font-bold text-rose-300 truncate">${opp ? `${opp.has_mythic ? "🔴" : opp.has_legendary ? "🟠" : ""}${escapeHtml(opp.name)}` : "Đang chờ đối thủ..."}</div>
            <div class="text-[7.5px] text-fuchsia-300 truncate">${opp ? escapeHtml(oppTag || "Hệ phái cơ bản") : "Gửi IP:Port cho bạn bè"}</div>
            <div class="text-slate-300">${opp ? `Lv.${opp.level} • HP ${opp.hp}/${opp.max_hp}` : "📡 Đang phát tín hiệu LAN"}</div>
            <div class="mt-0.5 font-bold ${lp?.peer_ready ? "text-emerald-400" : "text-slate-400"}">${opp ? (lp?.peer_ready ? "✅ Sẵn sàng" : "⏳ Chưa sẵn sàng") : ""}</div>
          </div>
        </div>
        <div class="flex gap-1.5">
          ${
            phase === "connected" || phase === "finished"
              ? `<button data-action="lan-ready" class="flex-1 py-1 rounded font-bold text-[9.5px] ${
                  lp?.local_ready
                    ? "bg-amber-600 hover:bg-amber-500 text-white"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white"
                }">${lp?.local_ready ? "Hủy Sẵn sàng" : "⚔ Sẵn sàng Đấu 1v1!"}</button>`
              : ""
          }
          <button data-action="lan-leave" class="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[9.5px]">🚪 Rời Phòng</button>
        </div>
      </div>
    `;
  }

  private renderItemStatsAndAffixes(item: InventoryItem, def: ItemDef, compareEquipped: boolean): string {
    const cur = this.effectiveItemStats(item, def);
    let eqStats = { atk: 0, def: 0, hp: 0, crit: 0 };
    if (compareEquipped && this.snapshot) {
      const eq = this.snapshot.player.equipment[def.slot];
      const eqDef = eq ? this.itemMap.get(eq.item_id) : null;
      if (eq && eqDef) eqStats = this.effectiveItemStats(eq, eqDef);
    }

    const tierStr = `Tier ${TIER_ROMAN[def.tier || 1] || def.tier} (Lv.${def.req_level || 1}+)`;
    const wtypeStr = def.weapon_type ? ` • ${WEAPON_LABELS[def.weapon_type]}` : "";
    const setStr = def.set_id ? ` • ${SET_LABELS[def.set_id] ?? def.set_id}` : "";
    const elemTag =
      def.slot === "weapon" && def.element
        ? ` ${renderElementBadge(def.element)}`
        : def.element_resist && (def.resist_value ?? 0) > 0
          ? ` <span class="px-1 rounded bg-slate-800 border border-cyan-500/40 text-cyan-300 text-[8px] font-bold">🛡+${Math.round((def.resist_value ?? 0) * 100)}% Kháng ${ELEMENT_META[def.element_resist]?.icon ?? ""}</span>`
          : "";

    const wrongClass =
      def.weapon_type &&
      this.snapshot &&
      WEAPON_OWNER_CLASS[def.weapon_type] !== this.snapshot.player.class_id;

    const advReqName = def.advanced_class_req
      ? (this.catalog?.advanced_classes ?? []).find((a) => a.id === def.advanced_class_req)?.name ??
        def.advanced_class_req
      : null;
    const advMismatch =
      Boolean(def.advanced_class_req) &&
      this.snapshot?.player.advanced_class !== def.advanced_class_req;

    const advHtml = advReqName
      ? `<div class="mt-0.5 px-1.5 py-0.5 rounded text-[8px] font-bold ${
          advMismatch
            ? "bg-rose-950/90 border border-rose-500 text-rose-300"
            : "bg-fuchsia-950/80 border border-fuchsia-400/60 text-fuchsia-300"
        }">✦ Độc quyền Class Cao Cấp: ${escapeHtml(advReqName)}</div>`
      : "";

    const compatHtml = wrongClass
      ? `<div class="mt-1 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500 text-rose-300 text-[8.5px] font-bold">⚠️ Vũ khí không phù hợp hệ phái (-65% Sát thương)</div>`
      : def.weapon_type
        ? `<div class="mt-1 text-[8.5px] text-emerald-300 font-bold">✦ Phù hợp Hệ phái (+15% Cộng hưởng)</div>`
        : "";

    const mythicHtml = def.mythic_passive
      ? `<div class="mt-1 px-1.5 py-0.5 rounded bg-red-950/90 border border-red-500 text-red-200 text-[8px] font-bold">${escapeHtml(MYTHIC_PASSIVE_LABELS[def.mythic_passive] ?? def.mythic_passive)}</div>`
      : "";

    const pvpRelicParts: string[] = [];
    if ((def.pvp_crit_resist ?? 0) > 0)
      pvpRelicParts.push(`Kháng Crit +${Math.round((def.pvp_crit_resist ?? 0) * 100)}%`);
    if ((def.pvp_armor_pen ?? 0) > 0)
      pvpRelicParts.push(`Xuyên Giáp PvP +${Math.round((def.pvp_armor_pen ?? 0) * 100)}%`);
    if ((def.pvp_heal_cut ?? 0) > 0)
      pvpRelicParts.push(`Giảm Hồi Máu -${Math.round((def.pvp_heal_cut ?? 0) * 100)}%`);
    const pvpRelicHtml =
      pvpRelicParts.length > 0
        ? `<div class="mt-0.5 text-[8px] text-amber-300 font-bold">🔱 ${pvpRelicParts.join(" • ")}</div>`
        : "";

    const passiveHtml = item.weapon_passive
      ? `<div class="mt-0.5 text-[8.5px] text-amber-300 font-bold">${PASSIVE_LABELS[item.weapon_passive]}</div>`
      : "";

    const affixHtml =
      item.affixes.length > 0
        ? `<div class="mt-0.5 space-y-0.5 text-[8.5px] text-cyan-300">${item.affixes
            .map((a) => `<div>✦ ${formatAffix(a)}</div>`)
            .join("")}</div>`
        : "";

    return `
      <div class="text-[8.5px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1">${tierStr}${wtypeStr}<span class="text-amber-300">${setStr}</span>${elemTag}</div>
      ${advHtml}
      ${compatHtml}
      ${mythicHtml}
      ${pvpRelicHtml}
      <div class="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px] mt-1 p-1 rounded bg-slate-900/75 border border-rpg-border/60">
        <div>ATK: <b>+${cur.atk}</b>${compareEquipped ? formatDiff(cur.atk - eqStats.atk) : ""}</div>
        <div>DEF: <b>+${cur.def}</b>${compareEquipped ? formatDiff(cur.def - eqStats.def) : ""}</div>
        <div>HP: <b>+${cur.hp}</b>${compareEquipped ? formatDiff(cur.hp - eqStats.hp) : ""}</div>
        <div>CRIT: <b>+${(cur.crit * 100).toFixed(0)}%</b>${compareEquipped ? formatDiff((cur.crit - eqStats.crit) * 100, "%") : ""}</div>
      </div>
      ${passiveHtml}
      ${affixHtml}
    `;
  }

  private renderRightColumn(snap: GameSnapshot): string {
    const sel = this.selection;

    // 1. Inventory Item Inspector
    if (sel?.kind === "inv") {
      const entry = snap.player.inventory.find((i) => i.instance_id === sel.instanceId);
      const def = entry ? this.itemMap.get(entry.item_id) : null;
      if (entry && def) {
        const st = RARITY_STYLES[def.rarity];
        const sellVal = this.calcItemSellPrice(entry);
        const enhCost = this.calcEnhanceCost(entry);
        const refCost = this.calcReforgeCost(entry);
        const pity = entry.enhance_pity ?? 0;
        const nextRate = enhanceRatePct(entry.enhance_level + 1, pity, this.catalog?.balance);
        const reqLv = def.req_level ?? 1;
        const effLv = snap.player.level + (snap.player.rebirth_count ?? 0) * 50;
        const levelLocked = effLv < reqLv;
        const advLocked =
          Boolean(def.advanced_class_req) &&
          snap.player.advanced_class !== def.advanced_class_req;
        const equipDisabled = levelLocked || advLocked;
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[10.5px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                  entry.enhance_level > 0 ? ` +${entry.enhance_level}` : ""
                }</span>
                <span class="shrink-0 px-1 py-0.5 rounded text-[8px] font-bold ${st.badge}">${st.label}</span>
              </div>
              ${
                levelLocked
                  ? `<div class="mt-0.5 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500/60 text-[8.5px] font-bold text-rose-300">🔒 Yêu cầu Lv.${reqLv} (hiện tại Lv.${snap.player.level})</div>`
                  : ""
              }
              ${this.renderItemStatsAndAffixes(entry, def, true)}
            </div>
            <div class="space-y-1 pt-1 shrink-0">
              <div class="flex gap-1">
                <button data-action="equip" data-id="${entry.instance_id}" ${equipDisabled ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[9.5px] ${
                  equipDisabled
                    ? "bg-slate-800 text-rose-300/80 border border-rose-500/40 cursor-not-allowed"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white"
                }">${levelLocked ? `🔒 Lv.${reqLv}` : advLocked ? "🔒 Class Cao Cấp" : "Mặc"}</button>
                <button data-action="enhance-inv" data-id="${entry.instance_id}" ${enhCost === null ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[9px] ${
                  enhCost !== null ? "bg-purple-600 hover:bg-purple-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                }">${enhCost !== null ? `+1 (${enhCost}🪙${nextRate < 100 || pity > 0 ? ` ${nextRate}%` : ""}${pity > 0 ? `★` : ""})` : "MAX +15"}</button>
              </div>
              <div class="flex gap-1">
                ${
                  refCost !== null
                    ? `<button data-action="reforge-inv" data-id="${entry.instance_id}" title="Roll lại dòng phụ & nội tại" class="px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white font-bold text-[9px]">🎲Tẩy (${refCost}🪙)</button>`
                    : ""
                }
                <button data-action="toggle-lock" data-id="${entry.instance_id}" class="px-2 py-1 rounded border text-[9px] font-bold ${
                  entry.locked
                    ? "bg-amber-950 border-amber-400 text-amber-300"
                    : "bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200"
                }">${entry.locked ? "🔒" : "🔓"}</button>
                <button data-action="sell" data-id="${entry.instance_id}" ${entry.locked ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[9px] ${
                  entry.locked ? "bg-slate-800 text-slate-500 cursor-not-allowed" : "bg-amber-600 hover:bg-amber-500 text-white"
                }">${entry.locked ? "Đã khóa" : `Bán (+${sellVal}🪙)`}</button>
              </div>
            </div>
          </div>
        `;
      }
    }

    // 2. Equipped Item Inspector
    if (sel?.kind === "equipped") {
      const eq = snap.player.equipment[sel.slot];
      const def = eq ? this.itemMap.get(eq.item_id) : null;
      if (eq && def) {
        const st = RARITY_STYLES[def.rarity];
        const enhCost = this.calcEnhanceCost(eq);
        const refCost = this.calcReforgeCost(eq);
        const pity = eq.enhance_pity ?? 0;
        const nextRate = enhanceRatePct(eq.enhance_level + 1, pity, this.catalog?.balance);
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[10.5px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                  eq.enhance_level > 0 ? ` +${eq.enhance_level}` : ""
                }</span>
                <span class="shrink-0 px-1 py-0.5 rounded text-[8px] font-bold bg-emerald-900 text-emerald-300">Đang mặc</span>
              </div>
              ${this.renderItemStatsAndAffixes(eq, def, false)}
            </div>
            <div class="space-y-1 pt-1 shrink-0">
              <div class="flex gap-1">
                <button data-action="enhance-eq" data-slot="${sel.slot}" ${enhCost === null ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[9px] ${
                  enhCost !== null ? "bg-purple-600 hover:bg-purple-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                }">${enhCost !== null ? `Cường hóa +1 (${enhCost}🪙${nextRate < 100 || pity > 0 ? ` ${nextRate}%` : ""}${pity > 0 ? `★` : ""})` : "MAX +15"}</button>
                <button data-action="unequip" data-slot="${sel.slot}" class="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[9.5px]">Tháo</button>
              </div>
              ${
                refCost !== null
                  ? `<button data-action="reforge-eq" data-slot="${sel.slot}" class="w-full py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white font-bold text-[9px]">🎲 Tẩy dòng thuộc tính (${refCost} 🪙)</button>`
                  : ""
              }
            </div>
          </div>
        `;
      }
    }

    // 3. Shop Offer Inspector
    if (sel?.kind === "shop") {
      const offer = snap.shop.offers.find((o) => o.offer_id === sel.offerId);
      const def = offer ? this.itemMap.get(offer.item.item_id) : null;
      if (offer && def) {
        const st = RARITY_STYLES[def.rarity];
        const canAfford = !offer.sold && snap.player.gold >= offer.price;
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[10.5px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</span>
                <span class="shrink-0 px-1 py-0.5 rounded text-[8px] font-bold ${st.badge}">${st.label}</span>
              </div>
              ${this.renderItemStatsAndAffixes(offer.item, def, true)}
            </div>
            <div class="pt-1.5 shrink-0">
              <button data-action="buy-offer" data-id="${offer.offer_id}" ${canAfford ? "" : "disabled"} class="w-full py-1.5 rounded font-bold text-[10px] ${
                canAfford ? "bg-amber-500 hover:bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-500 cursor-not-allowed"
              }">${offer.sold ? "Đã bán hết" : canAfford ? `Mua ngay (${offer.price} 🪙)` : `Thiếu ${offer.price - snap.player.gold} 🪙`}</button>
            </div>
          </div>
        `;
      }
    }

    // 4. Skill Inspector (Lv.1-5 Upgrade + Element + Weapon Synergy Check + Equip/Ult)
    if (sel?.kind === "skill") {
      const sk = this.skillMap.get(sel.skillId);
      if (sk) {
        const p = snap.player;
        const st = snap.derived_stats;
        const loadout = p.class_loadouts[p.class_id];
        const isEquipped = sk.is_ultimate
          ? loadout?.ultimate_skill === sk.id
          : (loadout?.active_skills ?? []).includes(sk.id);
        const curLv = p.skill_levels?.[sk.id] ?? 1;
        const maxed = curLv >= MAX_SKILL_LEVEL;
        const gCost = skillUpgradeGoldCost(curLv, this.catalog?.balance);
        const pref = sk.preferred_weapons ?? [];
        const matched =
          pref.length === 0 || (st.equipped_weapon_type !== null && pref.includes(st.equipped_weapon_type));
        const effDmgPct = Math.round(sk.damage_mult * (1 + 0.15 * (curLv - 1)) * (matched ? 100 : 60));

        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[10.5px] truncate ${sk.is_ultimate ? "text-amber-300" : "text-sky-300"}">${escapeHtml(sk.name)}</span>
                <div class="flex items-center gap-1 shrink-0">
                  ${renderElementBadge(sk.element)}
                  <span class="px-1 py-0.5 rounded text-[8px] font-bold bg-cyan-950 text-cyan-300">Lv.${curLv}/${MAX_SKILL_LEVEL}</span>
                </div>
              </div>
              <p class="text-[8.5px] text-slate-300 mt-1 leading-snug">${escapeHtml(sk.description)}</p>
              ${
                pref.length > 0
                  ? `<div class="mt-1 px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                      matched
                        ? "bg-emerald-950/70 text-emerald-300 border border-emerald-500/40"
                        : "bg-yellow-950/80 text-yellow-300 border border-yellow-500/60"
                    }">${
                      matched
                        ? `✦ Tương thích vũ khí (${pref.map((w) => WEAPON_LABELS[w]).join("/")})`
                        : `⚠ Lệch vũ khí (-40% hiệu lực) • Cần: ${pref.map((w) => WEAPON_LABELS[w]).join("/")}`
                    }</div>`
                  : ""
              }
              <div class="grid grid-cols-2 gap-1 text-[8.5px] mt-1 p-1 rounded bg-slate-900/70 border border-rpg-border/60">
                <div>Sát thương: <b class="text-amber-300">${effDmgPct}% ATK</b></div>
                <div>Hồi chiêu: <b class="text-sky-300">${sk.is_ultimate ? "100% Nộ • 60s" : `${((sk.cooldown_ms * (1 - 0.05 * (curLv - 1))) / 1000).toFixed(1)}s`}</b></div>
              </div>
            </div>
            <div class="space-y-1 pt-1 shrink-0">
              <div class="flex gap-1">
                <button data-action="upgrade-skill" data-id="${sk.id}" data-gold="0" ${maxed || p.skill_points === 0 ? "disabled" : ""} class="flex-1 py-1 rounded text-[8.5px] font-bold ${
                  !maxed && p.skill_points > 0 ? "bg-cyan-600 hover:bg-cyan-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                }">${maxed ? "MAX Lv.5" : "⬆ +1 (1 SP)"}</button>
                <button data-action="upgrade-skill" data-id="${sk.id}" data-gold="1" ${maxed || p.gold < gCost ? "disabled" : ""} class="flex-1 py-1 rounded text-[8.5px] font-bold ${
                  !maxed && p.gold >= gCost ? "bg-amber-600 hover:bg-amber-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                }">${maxed ? "MAX" : `⬆ (${gCost}🪙)`}</button>
              </div>
              <button data-action="toggle-skill-equip" data-id="${sk.id}" class="w-full py-1 rounded font-bold text-[9.5px] ${
                isEquipped
                  ? sk.is_ultimate
                    ? "bg-amber-900/80 text-amber-200 cursor-default"
                    : "bg-rose-600/90 hover:bg-rose-500 text-white"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white"
              }">${
                sk.is_ultimate
                  ? isEquipped
                    ? "★ Đang chọn làm Chiêu Cuối"
                    : "★ Chọn làm Chiêu Cuối"
                  : isEquipped
                    ? "Gỡ khỏi bộ kỹ năng"
                    : "Lắp vào bộ kỹ năng"
              }</button>
            </div>
          </div>
        `;
      }
    }

    // Default summary: Elemental Counter Cycle + Biome/Stats overview
    const st = snap.derived_stats;
    const zone = this.catalog?.zones.find((z) => z.id === snap.active_zone_id);
    const biomeSummary = zone?.biome_effect?.summary ?? "Thuộc tính môi trường trung tính";
    return `
      <div class="flex flex-col h-full justify-between text-[9px]">
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="font-bold text-amber-300">Nguyên Tố & Chỉ Số</span>
            ${renderElementBadge(st.attack_element)}
          </div>
          <div class="px-1.5 py-1 rounded bg-slate-900/80 border border-rpg-border/60 text-[8px] text-slate-200">
            <div class="font-bold text-cyan-300">Tương khắc (+25% / -15%):</div>
            <div>🔥Lửa &gt; ❄Băng &gt; ⚡Sét &gt; ☠Độc &gt; ⚔Vật Lý &gt; 🌑Bóng Tối &gt; 🔥</div>
          </div>
          <div class="text-[8px] text-slate-300 truncate" title="${escapeHtml(biomeSummary)}">🌍 ${escapeHtml(biomeSummary)}</div>
        </div>
        <div class="grid grid-cols-2 gap-1 text-[8.5px] text-cyan-300 p-1 rounded bg-slate-900/60 border border-rpg-border/50">
          <div>Hút máu: <b>${(st.lifesteal * 100).toFixed(1)}%</b></div>
          <div>Vàng rơi: <b>+${(st.gold_find * 100).toFixed(0)}%</b></div>
          <div>Magic Find: <b>+${(st.magic_find * 100).toFixed(0)}%</b></div>
          <div>Giảm CD: <b>${(st.cdr * 100).toFixed(0)}%</b></div>
          <div>Xuyên giáp: <b>${(st.armor_pen * 100).toFixed(0)}%</b></div>
          <div>Lực Ulti: <b>${(st.ult_damage_mult * 100).toFixed(0)}%</b></div>
        </div>
      </div>
    `;
  }
}
