import { renderClassAvatarDataUrl } from "../canvas/spriteLoader";
import type {
  AffixKind,
  ClassId,
  EquipSlot,
  GameCatalog,
  GameSnapshot,
  HitRect,
  InventoryItem,
  ItemAffix,
  ItemDef,
  ItemRarity,
  SkillDef,
} from "../types";

export type PopupTab = "inventory" | "shop" | "skills" | "map_settings";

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
  onSetSkillLoadout: (
    classId: ClassId,
    activeSkills: string[],
    ultimateSkill: string
  ) => Promise<void>;
  onCastUltimate: () => Promise<void>;
  onSetAutoUltimate: (enabled: boolean) => Promise<void>;
  onSetEnvironment: (visible: boolean, opacity: number, brightness: number) => Promise<void>;
  onSetVfxSettings: (fullscreenEnabled: boolean, vfxOpacity: number) => Promise<void>;
  onEquip: (instanceId: string) => Promise<void>;
  onUnequip: (slot: EquipSlot) => Promise<void>;
  onEnhanceItem: (instanceId: string) => Promise<void>;
  onEnhanceEquipped: (slot: EquipSlot) => Promise<void>;
  onToggleLockItem: (instanceId: string) => Promise<void>;
  onSell: (instanceId: string) => Promise<void>;
  onSellByRarity: (rarity: ItemRarity) => Promise<void>;
  onSellSelected: (instanceIds: string[]) => Promise<void>;
  onExpandInventory: () => Promise<void>;
  onBuyShopOffer: (offerId: string) => Promise<void>;
  onRefreshShop: () => Promise<void>;
  onUpgradeShop: () => Promise<void>;
  onBuyPotion: () => Promise<void>;
  onBuyBuff: () => Promise<void>;
  onSummonBoss: () => Promise<void>;
  onSelectZone: (zoneId: string) => Promise<void>;
  onTogglePause: (paused: boolean) => Promise<void>;
  onManualSave: () => Promise<void>;
  onBoundsChange: (rect: HitRect | null) => void;
}

const POPUP_WIDTH = 860;
const POPUP_HEIGHT = 264;
const MAX_ENHANCE = 10;

const ALL_SLOTS: EquipSlot[] = ["weapon", "armor", "helmet", "boots", "ring", "amulet"];

const RARITY_STYLES: Record<
  ItemRarity,
  { border: string; text: string; badge: string; label: string }
> = {
  common: {
    border: "border-zinc-500/70",
    text: "text-zinc-200",
    badge: "bg-zinc-700 text-zinc-200",
    label: "Trắng",
  },
  uncommon: {
    border: "border-emerald-500/80",
    text: "text-emerald-300",
    badge: "bg-emerald-950 text-emerald-300",
    label: "Xanh lá",
  },
  rare: {
    border: "border-sky-500/80",
    text: "text-sky-300",
    badge: "bg-sky-950 text-sky-300",
    label: "Xanh dương",
  },
  epic: {
    border: "border-purple-500/80",
    text: "text-purple-300",
    badge: "bg-purple-950 text-purple-300",
    label: "Tím",
  },
  legendary: {
    border: "border-amber-400/90",
    text: "text-amber-300",
    badge: "bg-amber-950 text-amber-300",
    label: "Cam",
  },
};

const SLOT_LABELS: Record<EquipSlot, string> = {
  weapon: "Vũ khí",
  armor: "Áo giáp",
  helmet: "Mũ",
  boots: "Giày",
  ring: "Nhẫn",
  amulet: "Cổ vật",
};

const SLOT_ICONS: Record<EquipSlot, string> = {
  weapon: "⚔",
  armor: "🛡",
  helmet: "🪖",
  boots: "🥾",
  ring: "💍",
  amulet: "📿",
};

const AFFIX_LABELS: Record<AffixKind, string> = {
  lifesteal: "Hút máu",
  attack_speed: "Tốc đánh",
  gold_find: "Vàng rơi",
  crit_rate: "Chí mạng",
  cooldown_reduction: "Giảm hồi chiêu",
  magic_find: "Magic Find",
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTimeMMSS(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatDiff(diff: number, suffix = ""): string {
  if (Math.abs(diff) < 0.0001) return "";
  const sign = diff > 0 ? "+" : "";
  const cls = diff > 0 ? "text-emerald-400" : "text-rose-400";
  const val = Number.isInteger(diff) ? `${diff}` : diff.toFixed(1);
  return `<span class="${cls} ml-0.5 font-bold">(${sign}${val}${suffix})</span>`;
}

function formatAffix(af: ItemAffix): string {
  const label = AFFIX_LABELS[af.kind] ?? af.kind;
  return `+${(af.value * 100).toFixed(1)}% ${label}`;
}

function phaseBadge(phaseId: string): { icon: string; cls: string } {
  switch (phaseId) {
    case "dawn":
      return { icon: "☀", cls: "bg-amber-950/80 border-amber-400/50 text-amber-300" };
    case "treasure_hunt":
      return { icon: "💰", cls: "bg-yellow-950/80 border-yellow-400/60 text-yellow-300" };
    case "elite_wave":
      return { icon: "⚡", cls: "bg-orange-950/80 border-orange-400/60 text-orange-300" };
    default:
      return { icon: "🩸", cls: "bg-rose-950/80 border-rose-400/60 text-rose-300" };
  }
}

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
  private selection: SelectionState = null;

  // Bulk Multi-Select state in Inventory
  private multiSelectMode = false;
  private selectedBulkIds = new Set<string>();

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
    }, 2300);
    this.updateToastInPlace();
  }

  updateSnapshot(snapshot: GameSnapshot): void {
    this.snapshot = snapshot;
    if (!this.isOpen) return;

    // Prune stale multi-select IDs
    const invIds = new Set(snapshot.player.inventory.map((i) => i.instance_id));
    for (const id of [...this.selectedBulkIds]) {
      if (!invIds.has(id)) this.selectedBulkIds.delete(id);
    }

    this.ensureValidSelection();

    const loadout = snapshot.player.class_loadouts[snapshot.player.class_id];
    const invKey = snapshot.player.inventory
      .map((i) => `${i.instance_id}:${i.enhance_level}:${i.locked ? 1 : 0}`)
      .join(",");
    const eqKey = ALL_SLOTS.map((s) => {
      const e = snapshot.player.equipment[s];
      return e ? `${e.instance_id}:${e.enhance_level}` : "";
    }).join(",");
    const shopKey = `${snapshot.shop.level}|${snapshot.shop.offers
      .map((o) => `${o.offer_id}:${o.sold ? 1 : 0}`)
      .join(",")}`;
    const selKey = this.selection ? JSON.stringify(this.selection) : "none";
    const bulkKey = `${this.multiSelectMode ? 1 : 0}:${[...this.selectedBulkIds].join(",")}`;

    const digest = [
      this.activeTab,
      selKey,
      bulkKey,
      snapshot.paused ? "1" : "0",
      snapshot.active_zone_id,
      snapshot.player.class_id,
      snapshot.player.level,
      snapshot.player.inventory_capacity,
      snapshot.player.auto_ultimate ? "1" : "0",
      eqKey,
      invKey,
      shopKey,
      loadout ? `${loadout.active_skills.join(",")}:${loadout.ultimate_skill}` : "",
      snapshot.environment.visible ? "1" : "0",
      snapshot.vfx_settings.fullscreen_enabled ? "1" : "0",
      snapshot.threat_level,
      snapshot.time_phase.id,
    ].join("|");

    if (digest !== this.lastStructureDigest) {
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
    const top = Math.max(8, Math.round(this.viewportHeight - this.taskbarHeight - 6 - POPUP_HEIGHT));
    return { x: left, y: top, width: effW, height: POPUP_HEIGHT };
  }

  private positionPanel(): void {
    const effW = Math.min(POPUP_WIDTH, this.viewportWidth - 16);
    const left = Math.max(
      8,
      Math.min(this.viewportWidth - effW - 8, Math.round(this.anchorX - effW / 2))
    );
    this.panelEl.style.left = `${left}px`;
    this.panelEl.style.bottom = `${Math.round(this.taskbarHeight + 6)}px`;
  }

  private reportBounds(): void {
    if (!this.isOpen) {
      this.callbacks.onBoundsChange(null);
      return;
    }
    const r = this.panelEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      this.callbacks.onBoundsChange({ x: r.left, y: r.top, width: r.width, height: r.height });
    } else {
      this.callbacks.onBoundsChange(this.computePlannedRect());
    }
  }

  private ensureValidSelection(): void {
    const snap = this.snapshot;
    if (!snap || !this.catalog) return;

    if (this.selection?.kind === "inv") {
      const targetId = this.selection.instanceId;
      if (!snap.player.inventory.some((i) => i.instance_id === targetId)) {
        this.selection = null;
      }
    } else if (this.selection?.kind === "equipped") {
      if (!snap.player.equipment[this.selection.slot]) {
        this.selection = null;
      }
    } else if (this.selection?.kind === "shop") {
      const oid = this.selection.offerId;
      if (!snap.shop.offers.some((o) => o.offer_id === oid)) {
        this.selection = null;
      }
    } else if (this.selection?.kind === "skill") {
      const sk = this.skillMap.get(this.selection.skillId);
      if (!sk || sk.class_id !== snap.player.class_id) {
        this.selection = null;
      }
    }

    if (!this.selection) {
      if (this.activeTab === "skills") {
        const firstSkill = this.catalog.skills.find((s) => s.class_id === snap.player.class_id);
        if (firstSkill) this.selection = { kind: "skill", skillId: firstSkill.id };
      } else if (this.activeTab === "shop") {
        const firstOffer = snap.shop.offers.find((o) => !o.sold) ?? snap.shop.offers[0];
        if (firstOffer) this.selection = { kind: "shop", offerId: firstOffer.offer_id };
      } else if (this.activeTab === "inventory") {
        if (snap.player.inventory.length > 0) {
          this.selection = { kind: "inv", instanceId: snap.player.inventory[0].instance_id };
        } else if (snap.player.equipment.weapon) {
          this.selection = { kind: "equipped", slot: "weapon" };
        }
      }
    }
  }

  private calcItemSellPrice(item: InventoryItem): number {
    const def = this.itemMap.get(item.item_id);
    const base = def?.sell_value ?? 10;
    const enhMult = 1 + 0.15 * item.enhance_level;
    const shopMult = 1 + ((this.snapshot?.shop.sell_bonus_pct ?? 0) / 100);
    return Math.max(1, Math.round(base * enhMult * shopMult));
  }

  private calcEnhanceCost(item: InventoryItem): number | null {
    if (item.enhance_level >= MAX_ENHANCE) return null;
    const rarity = this.itemMap.get(item.item_id)?.rarity ?? "common";
    const baseMap: Record<ItemRarity, number> = {
      common: 30,
      uncommon: 60,
      rare: 120,
      epic: 240,
      legendary: 450,
    };
    return Math.round(baseMap[rarity] * Math.pow(item.enhance_level + 1, 1.55));
  }

  private effectiveItemStats(item: InventoryItem, def: ItemDef) {
    const mult = 1 + 0.1 * item.enhance_level;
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
      if (el.dataset.action === "select-class") {
        this.selection = null;
        await this.callbacks.onSelectClass(el.value as ClassId);
        this.showToast("Đã chuyển hệ phái!");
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
        const opacity = this.snapshot?.vfx_settings.vfx_opacity ?? 0.30;
        await this.callbacks.onSetVfxSettings((el as HTMLInputElement).checked, opacity);
      }
    } catch (err) {
      this.showToast(typeof err === "string" ? err : "Lỗi cập nhật cài đặt");
    }
  }

  private async handleInput(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement | null;
    if (!el) return;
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
        pct / 100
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
          }
          break;
        }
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
            this.selection = { kind: "inv", instanceId: id };
            this.forceRender();
          } else {
            this.selection = { kind: "inv", instanceId: id };
            this.forceRender();
          }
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
            await this.callbacks.onEnhanceItem(target.dataset.id);
            this.showToast("Cường hóa +1 thành công!");
          }
          break;
        case "enhance-eq": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot) {
            await this.callbacks.onEnhanceEquipped(slot);
            this.showToast("Cường hóa trang bị đang mặc +1!");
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
        case "buy-potion":
          await this.callbacks.onBuyPotion();
          this.showToast("Đã uống Bình Máu (+65% HP)!");
          break;
        case "buy-buff":
          await this.callbacks.onBuyBuff();
          this.showToast("Kích hoạt Buff +25% ATK & +20% Vàng/EXP (3 phút)!");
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
        if (active.length >= 3) active.shift();
        active.push(skill.id);
      }
    }

    await this.callbacks.onSetSkillLoadout(classId, active, ult);
    this.showToast("Đã cập nhật bộ kỹ năng!");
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

    const buffEl = this.panelEl.querySelector<HTMLElement>('[data-live="buff-badge"]');
    if (buffEl) {
      if (p.buff_remaining_ms > 0) {
        buffEl.textContent = `⚡Buff ${formatTimeMMSS(p.buff_remaining_ms)}`;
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
      this.panelEl.innerHTML = `<div class="p-4 text-center text-slate-400">Đang tải Taskbar RPG v3.0...</div>`;
      return;
    }

    const p = snap.player;
    const pb = phaseBadge(snap.time_phase.id);

    this.panelEl.innerHTML = `
      <!-- Header (32px): Level, Time Phase, Threat, Boss Timer, Gold, Exit Game -->
      <div class="h-8 shrink-0 flex items-center justify-between px-2.5 bg-rpg-panel border-b border-rpg-border gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 font-bold text-[10px]">LV.${p.level}</span>
          <span title="${escapeHtml(snap.time_phase.bonus_desc)}" class="px-1.5 py-0.5 rounded border text-[9px] font-bold truncate ${pb.cls}">${pb.icon} ${escapeHtml(snap.time_phase.name)}</span>
          <span title="Mỗi 5 phút +1 bậc: Quái +15% HP/+12% ATK • +15% EXP/+10% MF" class="px-1.5 py-0.5 rounded bg-rose-950/70 border border-rose-500/40 text-rose-300 text-[9px] font-bold">🔥 Threat ${snap.threat_level}/10</span>
          <span data-live="boss-cd" title="Đếm ngược Boss Thế Giới" class="px-1.5 py-0.5 rounded bg-purple-950/70 border border-purple-400/40 text-purple-200 text-[9px] font-bold">👑 ${formatTimeMMSS(snap.boss_spawn_remaining_ms)}</span>
          <span data-live="buff-badge" class="hidden px-1.5 py-0.5 rounded bg-emerald-950 border border-emerald-400/50 text-emerald-300 text-[9px] font-bold"></span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <span data-live="gold" class="px-2 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-rpg-gold font-bold text-[10px]">🪙 ${p.gold}</span>
          <button data-action="cast-ult" data-live="ult-btn" title="Tung Chiêu Cuối (Nộ 100%)" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-500 text-[10px]">⚡Nộ</button>
          <button data-action="toggle-pause" title="${snap.paused ? "Tiếp tục" : "Tạm dừng"}" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">${snap.paused ? "▶" : "⏸"}</button>
          <button data-action="save" title="Lưu ngay" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">💾</button>
          <button data-action="close" title="Ẩn bảng" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[10px]">Ẩn</button>
          <button data-action="exit-app" title="Thoát hoàn toàn Taskbar RPG" class="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 border border-rose-400/60 text-white font-bold text-[10px]">Thoát ✕</button>
        </div>
      </div>

      <!-- Fixed 3-Column Horizontal Grid (overflow-hidden) -->
      <div class="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 overflow-hidden">
        <div class="col-span-3 flex flex-col justify-between bg-rpg-panel/80 border border-rpg-border rounded p-1.5 overflow-hidden">
          ${this.renderLeftColumn(snap)}
        </div>
        <div class="col-span-5 flex flex-col bg-rpg-panel/80 border border-rpg-border rounded overflow-hidden min-h-0">
          ${this.renderMiddleColumn(snap)}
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

    const classOptions = (this.catalog?.classes ?? [])
      .map(
        (c) =>
          `<option value="${c.id}" ${c.id === p.class_id ? "selected" : ""}>${escapeHtml(c.name)}</option>`
      )
      .join("");

    // 6 Equipment Slots in crisp 2x3 Grid
    const equipSlotsHtml = ALL_SLOTS.map((slot) => {
      const eq = p.equipment[slot];
      const def = eq ? this.itemMap.get(eq.item_id) : null;
      const selected = this.selection?.kind === "equipped" && this.selection.slot === slot;
      const borderCls = def ? RARITY_STYLES[def.rarity].border : "border-dashed border-slate-600";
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
          <div class="flex items-center justify-between text-[9px] leading-none">
            <span>${SLOT_ICONS[slot]}</span>${enhBadge}
          </div>
          <div class="text-[8px] truncate mt-0.5 font-semibold ${textCls}">${
            def ? escapeHtml(SLOT_LABELS[slot]) : "Trống"
          }</div>
        </button>
      `;
    }).join("");

    return `
      <div class="flex items-center gap-1.5">
        <div class="w-11 h-11 shrink-0 rounded bg-slate-900/90 border border-rpg-border flex items-center justify-center overflow-hidden">
          <img src="${avatarUrl}" alt="${p.class_id}" class="w-10 h-10" style="image-rendering: pixelated;" />
        </div>
        <div class="flex-1 min-w-0 space-y-0.5">
          <select data-action="select-class" class="w-full bg-rpg-card border border-rpg-border rounded px-1 py-0.5 text-[10px] font-bold text-amber-300 focus:outline-none">
            ${classOptions}
          </select>
          <div class="space-y-0.5 text-[8px]">
            <div class="flex items-center gap-1">
              <span class="w-5 text-rose-300 font-bold">HP</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="hp-bar" class="h-full bg-rpg-hp" style="width:100%"></div></div>
              <span data-live="hp-text" class="w-11 text-right text-slate-300">${p.current_hp}/${st.max_hp}</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-5 text-sky-300 font-bold">EXP</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="exp-bar" class="h-full bg-rpg-exp" style="width:0%"></div></div>
              <span data-live="exp-text" class="w-11 text-right text-slate-300">${p.exp}/${p.exp_to_next}</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-5 text-amber-300 font-bold">NỘ</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="rage-bar" class="h-full bg-amber-400" style="width:0%"></div></div>
              <span data-live="rage-text" class="w-11 text-right text-amber-300">${Math.round(p.rage)}%</span>
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-1 text-[9px]">
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">ATK</span><span data-live="atk" class="font-bold text-amber-300">${st.atk}</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">DEF</span><span data-live="def" class="font-bold text-sky-300">${st.def}</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">CRIT</span><span data-live="crit" class="font-bold text-rose-300">${(st.crit_rate * 100).toFixed(0)}%</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">SPD</span><span data-live="spd" class="font-bold text-emerald-300">${st.speed.toFixed(2)}x</span></div>
      </div>

      <!-- 6 Equipment Slots (2x3 Grid) -->
      <div class="grid grid-cols-3 gap-1">${equipSlotsHtml}</div>
    `;
  }

  private renderMiddleColumn(snap: GameSnapshot): string {
    const tabs: { id: PopupTab; label: string }[] = [
      {
        id: "inventory",
        label: `Túi (${snap.player.inventory.length}/${snap.player.inventory_capacity})`,
      },
      { id: "shop", label: `Cửa Hàng Lv.${snap.shop.level}` },
      { id: "skills", label: "Kỹ Năng" },
      { id: "map_settings", label: "Bản Đồ" },
    ];

    const tabBar = tabs
      .map((t) => {
        const active = t.id === this.activeTab;
        return `<button data-action="tab" data-tab="${t.id}" class="flex-1 py-1.5 text-[9.5px] font-bold border-b-2 transition-colors truncate px-1 ${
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
        ? `<button data-action="expand-inventory" title="Mở rộng thêm +8 ô kho (tối đa 100)" class="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold text-[9px]">+8 Kho (${expandCost}🪙)</button>`
        : `<span class="text-[9px] text-emerald-400 font-bold">Kho MAX 100</span>`;

    const toolbar = `
      <div class="shrink-0 flex flex-wrap items-center justify-between gap-1 mb-1.5 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="sell-rarity" data-rarity="common" ${rCommon.count === 0 ? "disabled" : ""} title="Bán hết đồ Trắng không khóa (+${rCommon.gold}🪙)" class="px-1.5 py-0.5 rounded border border-zinc-500/60 text-[8.5px] font-bold ${
            rCommon.count > 0 ? "bg-zinc-800 hover:bg-zinc-700 text-zinc-200" : "bg-slate-900 text-slate-600 cursor-not-allowed"
          }">Trắng(${rCommon.count})</button>
          <button data-action="sell-rarity" data-rarity="uncommon" ${rUncommon.count === 0 ? "disabled" : ""} title="Bán hết đồ Xanh lá không khóa (+${rUncommon.gold}🪙)" class="px-1.5 py-0.5 rounded border border-emerald-500/60 text-[8.5px] font-bold ${
            rUncommon.count > 0 ? "bg-emerald-950 hover:bg-emerald-900 text-emerald-300" : "bg-slate-900 text-slate-600 cursor-not-allowed"
          }">Lá(${rUncommon.count})</button>
          <button data-action="sell-rarity" data-rarity="rare" ${rRare.count === 0 ? "disabled" : ""} title="Bán hết đồ Xanh dương không khóa (+${rRare.gold}🪙)" class="px-1.5 py-0.5 rounded border border-sky-500/60 text-[8.5px] font-bold ${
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
        ? `<div class="flex-1 flex items-center justify-center text-slate-400 text-[10px]">Túi đồ trống. Tiêu diệt quái hoặc mở Cửa Hàng!</div>`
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
                return `
                  <button data-action="select-inv" data-id="${entry.instance_id}" class="text-left p-1.5 rounded border transition-colors ${st.border} ${
                    isBulkChecked
                      ? "bg-amber-900/50 ring-1 ring-amber-400"
                      : isSelected
                        ? "bg-slate-700/90 ring-1 ring-rpg-gold"
                        : "bg-rpg-card hover:bg-slate-800"
                  }">
                    <div class="flex items-center justify-between gap-1">
                      <span class="truncate font-bold text-[9.5px] ${st.text}">${
                        this.multiSelectMode ? (isBulkChecked ? "☑ " : "☐ ") : ""
                      }${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                        entry.enhance_level > 0 ? ` +${entry.enhance_level}` : ""
                      }</span>
                      ${entry.locked ? `<span class="text-[9px] shrink-0">🔒</span>` : ""}
                    </div>
                    <div class="flex justify-between text-[8.5px] text-slate-400 mt-0.5">
                      <span>${SLOT_LABELS[def.slot]}${entry.affixes.length > 0 ? ` • ${entry.affixes.length} dòng` : ""}</span>
                      <span class="text-amber-300">🪙${sellVal}</span>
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
        <div class="shrink-0 pt-1.5 mt-1 border-t border-rpg-border/60">
          <button data-action="sell-selected" class="w-full py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px]">
            Bán các món đã chọn (${this.selectedBulkIds.size} món • +${totalGold} 🪙)
          </button>
        </div>
      `;
    }

    return `${toolbar}${body}${bulkFooter}`;
  }

  private renderShopTab(snap: GameSnapshot): string {
    const shop = snap.shop;
    const upgradeBtn =
      shop.upgrade_cost !== null
        ? `<button data-action="upgrade-shop" class="px-1.5 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold text-[9px]">⬆ Lv.${shop.level + 1} (${shop.upgrade_cost}🪙)</button>`
        : `<span class="text-[9px] text-amber-300 font-bold">SHOP MAX</span>`;

    const topBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1.5 text-[9px]">
          <span class="text-amber-300 font-bold">Lv.${shop.level}/${shop.max_level}</span>
          <span class="text-emerald-300" title="Tăng giá bán đồ từ túi">+${shop.sell_bonus_pct.toFixed(0)}% bán</span>
          ${upgradeBtn}
        </div>
        <div class="flex items-center gap-1">
          <span data-live="shop-cd" class="text-[9px] text-slate-400">⏱ ${formatTimeMMSS(shop.refresh_remaining_ms)}</span>
          <button data-action="refresh-shop" class="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold text-[9px]">🔄 (${shop.refresh_cost}🪙)</button>
        </div>
      </div>
    `;

    const consumables = `
      <div class="shrink-0 grid grid-cols-2 gap-1 mb-1.5">
        <button data-action="buy-potion" class="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-500/50 text-rose-200 text-[9px] font-bold flex justify-between">
          <span>🧪 Bình Máu (+65%)</span><span class="text-amber-300">🪙${shop.potion_cost}</span>
        </button>
        <button data-action="buy-buff" class="px-2 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/50 text-emerald-200 text-[9px] font-bold flex justify-between">
          <span>⚡ Buff ATK 3p</span><span class="text-amber-300">🪙${shop.buff_cost}</span>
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
                <div class="truncate font-bold text-[9.5px] ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</div>
                <div class="flex justify-between text-[8.5px] mt-0.5">
                  <span class="text-slate-400">${o.sold ? "Đã mua" : `${SLOT_LABELS[def.slot]}${o.item.affixes.length ? ` • ${o.item.affixes.length} dòng` : ""}`}</span>
                  <span class="${canAfford ? "text-rpg-gold" : "text-rose-400"} font-bold">🪙${o.price}</span>
                </div>
              </button>
            `;
          })
          .join("")}
      </div>
    `;

    return `${topBar}${consumables}${offersGrid}`;
  }

  private renderSkillsTab(snap: GameSnapshot): string {
    const classId = snap.player.class_id;
    const classSkills = (this.catalog?.skills ?? []).filter((s) => s.class_id === classId);
    const loadout = snap.player.class_loadouts[classId];
    const activeIds = new Set(loadout?.active_skills ?? []);
    const ultId = loadout?.ultimate_skill ?? "";

    const normals = classSkills.filter((s) => !s.is_ultimate);
    const ults = classSkills.filter((s) => s.is_ultimate);

    const renderCard = (sk: SkillDef) => {
      const equipped = sk.is_ultimate ? ultId === sk.id : activeIds.has(sk.id);
      const selected = this.selection?.kind === "skill" && this.selection.skillId === sk.id;
      return `
        <button data-action="select-skill" data-id="${sk.id}" class="w-full text-left px-2 py-1 rounded border flex items-center justify-between gap-1 transition-colors ${
          sk.is_ultimate
            ? "border-amber-400/80 bg-amber-950/30"
            : equipped
              ? "border-emerald-500/80 bg-emerald-950/30"
              : "border-rpg-border bg-rpg-card hover:bg-slate-800"
        } ${selected ? "ring-1 ring-rpg-gold" : ""}">
          <div class="min-w-0">
            <div class="font-bold text-[9.5px] truncate ${sk.is_ultimate ? "text-amber-300" : "text-slate-100"}">${
              sk.is_ultimate ? "★ " : ""
            }${escapeHtml(sk.name)}</div>
            <div class="text-[8.5px] text-slate-400">${
              sk.is_ultimate ? "Chiêu Cuối (100% Nộ)" : `${(sk.cooldown_ms / 1000).toFixed(1)}s • ${(sk.damage_mult * 100).toFixed(0)}% ATK`
            }</div>
          </div>
          <span class="shrink-0 px-1 py-0.5 rounded text-[8.5px] font-bold ${
            equipped ? "bg-emerald-600/80 text-white" : "bg-slate-800 text-slate-400"
          }">${equipped ? "Lắp" : "Tắt"}</span>
        </button>
      `;
    };

    return `
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1.5">
        <div class="flex items-center justify-between text-[9px] text-slate-400">
          <span>Chiêu thường: <b class="text-emerald-300">${activeIds.size}/3</b></span>
          <label class="flex items-center gap-1 cursor-pointer text-amber-300">
            <input type="checkbox" data-action="toggle-auto-ult" ${snap.player.auto_ultimate ? "checked" : ""} class="accent-amber-400" />
            Tự tung Chiêu Cuối
          </label>
        </div>
        <div class="grid grid-cols-2 gap-1">${normals.map(renderCard).join("")}</div>
        <div>${ults.map(renderCard).join("")}</div>
      </div>
    `;
  }

  private renderMapSettingsTab(snap: GameSnapshot): string {
    const zones = this.catalog?.zones ?? [];
    const envPct = Math.round(snap.environment.opacity * 100);
    const brightPct = Math.round((snap.environment.brightness ?? 1.0) * 100);
    const vfxPct = Math.round(snap.vfx_settings.vfx_opacity * 100);
    const hasBoss = snap.monsters.some((m) => m.is_boss);

    const zoneCards = zones
      .map((z) => {
        const current = z.id === snap.active_zone_id;
        const unlocked = snap.player.level >= z.min_level;
        return `
          <div class="px-2 py-1 rounded bg-rpg-card border ${
            current ? "border-rpg-gold" : "border-rpg-border"
          } flex items-center justify-between gap-2">
            <div class="min-w-0 flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${z.accent_color}"></span>
              <span class="font-bold text-[9.5px] truncate">${escapeHtml(z.name)}</span>
              <span class="text-[8.5px] text-slate-400">Lv.${z.recommended_level}+ • 🪙x${z.gold_multiplier.toFixed(1)}</span>
            </div>
            ${
              current
                ? `<span class="shrink-0 text-[8.5px] font-bold text-rpg-gold">ĐANG FARM</span>`
                : `<button data-action="select-zone" data-id="${z.id}" ${unlocked ? "" : "disabled"} class="shrink-0 px-2 py-0.5 rounded text-[8.5px] font-bold ${
                    unlocked
                      ? "bg-sky-600 hover:bg-sky-500 text-white"
                      : "bg-slate-800 text-slate-500 cursor-not-allowed"
                  }">${unlocked ? "Đến" : `Lv.${z.min_level}`}</button>`
            }
          </div>
        `;
      })
      .join("");

    return `
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1.5 pr-0.5">
        <div class="space-y-1">${zoneCards}</div>
        <button data-action="summon-boss" ${hasBoss ? "disabled" : ""} class="w-full py-1 rounded font-bold text-[10px] ${
          hasBoss
            ? "bg-slate-800 text-slate-500 cursor-not-allowed"
            : "bg-rose-600 hover:bg-rose-500 text-white"
        }">${hasBoss ? "👑 Boss Thế Giới đang chiến đấu!" : "👑 Triệu hồi Boss Thế Giới ngay"}</button>

        <div class="grid grid-cols-2 gap-1.5">
          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-1">
            <div class="flex items-center justify-between text-[8.5px]">
              <label class="flex items-center gap-1 cursor-pointer font-bold text-slate-200">
                <input type="checkbox" data-action="toggle-env-visible" ${snap.environment.visible ? "checked" : ""} class="accent-emerald-400" />
                Độ mờ nền
              </label>
              <span class="text-sky-300 font-bold" data-live="env-opacity-pct">${envPct}%</span>
            </div>
            <input type="range" min="0" max="100" step="2" value="${envPct}" data-action="env-opacity" class="w-full h-1 accent-sky-400 cursor-pointer" />
            <div class="flex items-center justify-between text-[8.5px] pt-0.5">
              <span class="font-bold text-emerald-200">Độ sáng nền</span>
              <span class="text-emerald-300 font-bold" data-live="env-brightness-pct">${brightPct}%</span>
            </div>
            <input type="range" min="50" max="150" step="2" value="${brightPct}" data-action="env-brightness" class="w-full h-1 accent-emerald-400 cursor-pointer" />
          </div>

          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-1 flex flex-col justify-center">
            <div class="flex items-center justify-between text-[8.5px]">
              <label class="flex items-center gap-1 cursor-pointer font-bold text-amber-200">
                <input type="checkbox" data-action="toggle-vfx-fullscreen" ${snap.vfx_settings.fullscreen_enabled ? "checked" : ""} class="accent-amber-400" />
                VFX Ulti Full màn
              </label>
              <span class="text-amber-300 font-bold" data-live="vfx-opacity-pct">${vfxPct}%</span>
            </div>
            <input type="range" min="10" max="80" step="2" value="${vfxPct}" data-action="vfx-opacity" class="w-full h-1 accent-amber-400 cursor-pointer" />
          </div>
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

    const affixHtml =
      item.affixes.length > 0
        ? `<div class="mt-1 space-y-0.5 text-[9.5px] text-cyan-300">${item.affixes
            .map((a) => `<div>✦ ${formatAffix(a)}</div>`)
            .join("")}</div>`
        : "";

    return `
      <div class="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9.5px] mt-1 p-1.5 rounded bg-slate-900/75 border border-rpg-border/60">
        <div>ATK: <b>+${cur.atk}</b>${compareEquipped ? formatDiff(cur.atk - eqStats.atk) : ""}</div>
        <div>DEF: <b>+${cur.def}</b>${compareEquipped ? formatDiff(cur.def - eqStats.def) : ""}</div>
        <div>HP: <b>+${cur.hp}</b>${compareEquipped ? formatDiff(cur.hp - eqStats.hp) : ""}</div>
        <div>CRIT: <b>+${(cur.crit * 100).toFixed(0)}%</b>${compareEquipped ? formatDiff((cur.crit - eqStats.crit) * 100, "%") : ""}</div>
      </div>
      ${affixHtml}
    `;
  }

  private renderRightColumn(snap: GameSnapshot): string {
    const sel = this.selection;

    // 1. Inventory Item Inspector -> [Mặc], [Cường hóa +1], [Khóa], [Bán]
    if (sel?.kind === "inv") {
      const entry = snap.player.inventory.find((i) => i.instance_id === sel.instanceId);
      const def = entry ? this.itemMap.get(entry.item_id) : null;
      if (entry && def) {
        const st = RARITY_STYLES[def.rarity];
        const sellVal = this.calcItemSellPrice(entry);
        const enhCost = this.calcEnhanceCost(entry);
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[11px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                  entry.enhance_level > 0 ? ` +${entry.enhance_level}` : ""
                }</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[8.5px] font-bold ${st.badge}">${st.label}</span>
              </div>
              ${this.renderItemStatsAndAffixes(entry, def, true)}
            </div>
            <div class="space-y-1 pt-1.5 shrink-0">
              <div class="flex gap-1">
                <button data-action="equip" data-id="${entry.instance_id}" class="flex-1 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px]">Mặc</button>
                <button data-action="enhance-inv" data-id="${entry.instance_id}" ${enhCost === null ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[10px] ${
                  enhCost !== null
                    ? "bg-purple-600 hover:bg-purple-500 text-white"
                    : "bg-slate-800 text-slate-500 cursor-not-allowed"
                }">${enhCost !== null ? `Cường hóa +1 (${enhCost}🪙)` : "MAX +10"}</button>
              </div>
              <div class="flex gap-1">
                <button data-action="toggle-lock" data-id="${entry.instance_id}" class="px-2.5 py-1 rounded border text-[10px] font-bold ${
                  entry.locked
                    ? "bg-amber-950 border-amber-400 text-amber-300"
                    : "bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200"
                }">${entry.locked ? "🔒 Đã khóa" : "🔓 Khóa"}</button>
                <button data-action="sell" data-id="${entry.instance_id}" ${entry.locked ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[10px] ${
                  entry.locked
                    ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                    : "bg-amber-600 hover:bg-amber-500 text-white"
                }">${entry.locked ? "Đang khóa" : `Bán (+${sellVal}🪙)`}</button>
              </div>
            </div>
          </div>
        `;
      }
    }

    // 2. Equipped Item Inspector -> [Cường hóa +1], [Tháo]
    if (sel?.kind === "equipped") {
      const eq = snap.player.equipment[sel.slot];
      const def = eq ? this.itemMap.get(eq.item_id) : null;
      if (eq && def) {
        const st = RARITY_STYLES[def.rarity];
        const enhCost = this.calcEnhanceCost(eq);
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[11px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                  eq.enhance_level > 0 ? ` +${eq.enhance_level}` : ""
                }</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-emerald-900 text-emerald-300">Đang mặc</span>
              </div>
              ${this.renderItemStatsAndAffixes(eq, def, false)}
            </div>
            <div class="flex gap-1.5 pt-1.5 shrink-0">
              <button data-action="enhance-eq" data-slot="${sel.slot}" ${enhCost === null ? "disabled" : ""} class="flex-1 py-1.5 rounded font-bold text-[10px] ${
                enhCost !== null
                  ? "bg-purple-600 hover:bg-purple-500 text-white"
                  : "bg-slate-800 text-slate-500 cursor-not-allowed"
              }">${enhCost !== null ? `Cường hóa +1 (${enhCost}🪙)` : "MAX +10"}</button>
              <button data-action="unequip" data-slot="${sel.slot}" class="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px]">Tháo</button>
            </div>
          </div>
        `;
      }
    }

    // 3. Shop Offer Inspector -> Affixes + Stat Comparison + [Mua ngay]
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
                <span class="font-bold text-[11px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[8.5px] font-bold ${st.badge}">${st.label}</span>
              </div>
              ${this.renderItemStatsAndAffixes(offer.item, def, true)}
            </div>
            <div class="pt-1.5 shrink-0">
              <button data-action="buy-offer" data-id="${offer.offer_id}" ${canAfford ? "" : "disabled"} class="w-full py-1.5 rounded font-bold text-[10.5px] ${
                canAfford
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                  : "bg-slate-800 text-slate-500 cursor-not-allowed"
              }">${offer.sold ? "Đã bán hết" : canAfford ? `Mua ngay (${offer.price} 🪙)` : `Thiếu ${offer.price - snap.player.gold} 🪙`}</button>
            </div>
          </div>
        `;
      }
    }

    // 4. Skill Inspector
    if (sel?.kind === "skill") {
      const sk = this.skillMap.get(sel.skillId);
      if (sk) {
        const loadout = snap.player.class_loadouts[snap.player.class_id];
        const isEquipped = sk.is_ultimate
          ? loadout?.ultimate_skill === sk.id
          : (loadout?.active_skills ?? []).includes(sk.id);
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[11px] truncate ${sk.is_ultimate ? "text-amber-300" : "text-sky-300"}">${escapeHtml(sk.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                  sk.is_ultimate ? "bg-amber-950 text-amber-300" : "bg-sky-950 text-sky-300"
                }">${sk.is_ultimate ? "Chiêu Cuối" : "Thường"}</span>
              </div>
              <p class="text-[9.5px] text-slate-300 mt-1 leading-snug">${escapeHtml(sk.description)}</p>
              <div class="grid grid-cols-2 gap-1 text-[9.5px] mt-1.5 p-1.5 rounded bg-slate-900/70 border border-rpg-border/60">
                <div>Sát thương: <b class="text-amber-300">${(sk.damage_mult * 100).toFixed(0)}% ATK</b></div>
                <div>Hồi chiêu: <b class="text-sky-300">${sk.is_ultimate ? "100% Nộ • 60s" : `${(sk.cooldown_ms / 1000).toFixed(1)}s`}</b></div>
              </div>
            </div>
            <div class="pt-1.5 shrink-0">
              ${
                sk.is_ultimate
                  ? (() => {
                      const cdSec = Math.ceil((snap.player.ultimate_cooldown_ms ?? 0) / 1000);
                      const ready = snap.player.rage >= 100 && cdSec === 0;
                      const label =
                        cdSec > 0
                          ? `Đang hồi Chiêu Cuối (${cdSec}s)`
                          : ready
                            ? "⚡ Tung Chiêu Cuối!"
                            : `Đang tích Nộ (${Math.round(snap.player.rage)}%)`;
                      return `<button data-action="cast-ult" ${ready ? "" : "disabled"} class="w-full py-1.5 rounded font-bold text-[10.5px] ${
                        ready
                          ? "bg-amber-400 hover:bg-amber-300 text-slate-950"
                          : "bg-slate-800 text-slate-400 cursor-not-allowed"
                      }">${label}</button>`;
                    })()
                  : `<button data-action="toggle-skill-equip" data-id="${sk.id}" class="w-full py-1.5 rounded font-bold text-[10.5px] ${
                      isEquipped
                        ? "bg-rose-600/90 hover:bg-rose-500 text-white"
                        : "bg-emerald-600 hover:bg-emerald-500 text-white"
                    }">${isEquipped ? "Gỡ khỏi bộ kỹ năng" : "Lắp vào bộ kỹ năng"}</button>`
              }
            </div>
          </div>
        `;
      }
    }

    // Default summary showing active Time Phase & Magic Find / Lifesteal
    const st = snap.derived_stats;
    return `
      <div class="flex flex-col h-full justify-center space-y-1.5 text-[10px]">
        <div class="font-bold text-amber-300">Khung giờ: ${escapeHtml(snap.time_phase.name)} (${snap.time_phase.hour}:00)</div>
        <div class="text-slate-300">${escapeHtml(snap.time_phase.bonus_desc)}</div>
        <div class="grid grid-cols-2 gap-1 pt-1 text-[9.5px] text-cyan-300">
          <div>Hút máu: <b>${(st.lifesteal * 100).toFixed(1)}%</b></div>
          <div>Vàng rơi: <b>+${(st.gold_find * 100).toFixed(0)}%</b></div>
          <div>Magic Find: <b>+${(st.magic_find * 100).toFixed(0)}%</b></div>
          <div>Giảm CD: <b>${(st.cdr * 100).toFixed(0)}%</b></div>
        </div>
      </div>
    `;
  }
}
