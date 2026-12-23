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
  TalentBranch,
  WeaponPassive,
  WeaponType,
} from "../types";

export type PopupTab = "inventory" | "shop" | "skills" | "map_settings";
type ShopSubTab = "gear" | "consumables";
type SkillSubTab = "skills" | "talents";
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
  onClaimBounty: (bountyId: string) => Promise<string>;
  onSummonBoss: () => Promise<void>;
  onSelectZone: (zoneId: string) => Promise<void>;
  onTogglePause: (paused: boolean) => Promise<void>;
  onManualSave: () => Promise<void>;
  onBoundsChange: (rect: HitRect | null) => void;
}

const POPUP_WIDTH = 880;
const POPUP_HEIGHT = 276;
const MAX_ENHANCE = 15;
const MAX_SKILL_LEVEL = 5;
const MAX_TALENT_LEVEL = 20;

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

const WEAPON_LABELS: Record<WeaponType, string> = {
  sword: "Kiếm",
  greatsword: "Trọng Kiếm",
  spear: "Thương",
  longbow: "Trường Cung",
  crossbow: "Nỏ",
  twin_bow: "Song Cung",
  staff: "Trượng",
  wand: "Đũa Phép",
  grimoire: "Sách Phép",
  dagger: "Dao Găm",
  twin_blades: "Song Đao",
  katana: "Kiếm Nhật",
  scepter: "Quyền Trượng",
  spirit_bell: "Chuông Linh Hồn",
  ancient_tome: "Cổ Thư",
};

const WEAPON_OWNER_CLASS: Record<WeaponType, ClassId> = {
  sword: "knight",
  greatsword: "knight",
  spear: "knight",
  longbow: "archer",
  crossbow: "archer",
  twin_bow: "archer",
  staff: "mage",
  wand: "mage",
  grimoire: "mage",
  dagger: "assassin",
  twin_blades: "assassin",
  katana: "assassin",
  scepter: "summoner",
  spirit_bell: "summoner",
  ancient_tome: "summoner",
};

const PASSIVE_LABELS: Record<WeaponPassive, string> = {
  frost_strike: "❄ Băng Kích (Làm chậm 30%)",
  venom_edge: "☠ Lưỡi Độc (Độc theo thời gian)",
  chain_lightning: "⚡ Sét Lan (Lan 45% DMG quái bên)",
  blood_crit: "🩸 Huyết Bạo (Crit hồi 4% HP)",
  armor_break: "🛡 Phá Giáp (-25% Giáp quái)",
  bleed_slash: "🔪 Huyết Trảm (Chảy máu cộng dồn)",
};

const SET_LABELS: Record<string, string> = {
  warlord: "Bộ Chiến Thần",
  shadow: "Bộ Sát Ảnh",
  fortune: "Bộ Hoàng Kim",
};

const AFFIX_LABELS: Record<AffixKind, string> = {
  lifesteal: "Hút máu",
  attack_speed: "Tốc đánh",
  gold_find: "Vàng rơi",
  crit_rate: "Chí mạng",
  cooldown_reduction: "Giảm hồi chiêu",
  magic_find: "Magic Find",
};

const TIER_ROMAN = ["", "I", "II", "III", "IV", "V"];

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

function enhanceRatePct(nextLevel: number): number {
  if (nextLevel <= 10) return 100;
  const table: Record<number, number> = { 11: 80, 12: 65, 13: 50, 14: 38, 15: 28 };
  return table[nextLevel] ?? 28;
}

function skillUpgradeGoldCost(curLv: number): number {
  return Math.round(160 * Math.pow(1.9, Math.max(1, curLv) - 1));
}

function talentUpgradeGoldCost(curRank: number): number {
  return Math.round(110 * Math.pow(1.38, curRank));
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
  private shopSubTab: ShopSubTab = "gear";
  private skillSubTab: SkillSubTab = "skills";
  private mapSubTab: MapSubTab = "zones";
  private selection: SelectionState = null;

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
          `${i.instance_id}:${i.enhance_level}:${i.locked ? 1 : 0}:${i.affixes.length}:${i.weapon_passive ?? ""}`
      )
      .join(",");
    const eqKey = ALL_SLOTS.map((s) => {
      const e = p.equipment[s];
      return e ? `${e.instance_id}:${e.enhance_level}:${e.weapon_passive ?? ""}` : "";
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

    const digest = [
      this.activeTab,
      this.shopSubTab,
      this.skillSubTab,
      this.mapSubTab,
      this.selection ? JSON.stringify(this.selection) : "none",
      `${this.multiSelectMode ? 1 : 0}:${[...this.selectedBulkIds].join(",")}`,
      snapshot.paused ? "1" : "0",
      snapshot.active_zone_id,
      p.class_id,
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
      loadout ? `${loadout.active_skills.join(",")}:${loadout.ultimate_skill}` : "",
      snapshot.environment.visible ? "1" : "0",
      snapshot.vfx_settings.fullscreen_enabled ? "1" : "0",
      snapshot.threat_level,
      snapshot.time_phase.id,
      snapshot.derived_stats.weapon_compatible ? "1" : "0",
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
    const rarityMult = def && (def.rarity === "common" || def.rarity === "uncommon") ? 0.7 : 1.0;
    const enhMult = 1 + 0.15 * item.enhance_level;
    const shopMult = 1 + (this.snapshot?.shop.sell_bonus_pct ?? 0) / 100;
    return Math.max(1, Math.round(base * rarityMult * enhMult * shopMult));
  }

  private calcEnhanceCost(item: InventoryItem): number | null {
    if (item.enhance_level >= MAX_ENHANCE) return null;
    const rarity = this.itemMap.get(item.item_id)?.rarity ?? "common";
    const baseMap: Record<ItemRarity, number> = {
      common: 32,
      uncommon: 65,
      rare: 130,
      epic: 260,
      legendary: 480,
    };
    const next = item.enhance_level + 1;
    const hiMult = next > 10 ? 1 + (next - 10) * 0.35 : 1;
    return Math.round(baseMap[rarity] * Math.pow(next, 1.55) * hiMult);
  }

  private calcReforgeCost(item: InventoryItem): number | null {
    const def = this.itemMap.get(item.item_id);
    if (!def || def.rarity === "common" || def.rarity === "uncommon") return null;
    const base = def.rarity === "rare" ? 90 : def.rarity === "epic" ? 220 : 460;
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
        const opacity = this.snapshot?.vfx_settings.vfx_opacity ?? 0.32;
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
    const pb = phaseBadge(snap.time_phase.id);
    const claimableBounties = (p.bounties ?? []).filter((b) => b.progress >= b.target).length;

    this.panelEl.innerHTML = `
      <!-- Header (32px) -->
      <div class="h-8 shrink-0 flex items-center justify-between px-2.5 bg-rpg-panel border-b border-rpg-border gap-1.5">
        <div class="flex items-center gap-1 min-w-0">
          <span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 font-bold text-[10px]">LV.${p.level}</span>
          <span data-live="sp" class="px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-400/40 text-cyan-300 font-bold text-[9.5px]">✨ ${p.skill_points} SP</span>
          <span title="${escapeHtml(snap.time_phase.bonus_desc)}" class="px-1.5 py-0.5 rounded border text-[9px] font-bold truncate ${pb.cls}">${pb.icon} ${escapeHtml(snap.time_phase.name)}</span>
          <span title="Threat Level: Quái mạnh dần & +EXP/+MF" class="px-1.5 py-0.5 rounded bg-rose-950/70 border border-rose-500/40 text-rose-300 text-[9px] font-bold">🔥 T${snap.threat_level}/10</span>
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

    const classOptions = (this.catalog?.classes ?? [])
      .map(
        (c) =>
          `<option value="${c.id}" ${c.id === p.class_id ? "selected" : ""}>${escapeHtml(c.name)}</option>`
      )
      .join("");

    const equipSlotsHtml = ALL_SLOTS.map((slot) => {
      const eq = p.equipment[slot];
      const def = eq ? this.itemMap.get(eq.item_id) : null;
      const selected = this.selection?.kind === "equipped" && this.selection.slot === slot;
      const isBadWeapon = slot === "weapon" && !st.weapon_compatible;
      const borderCls = isBadWeapon
        ? "border-rose-500 animate-pulse"
        : def
          ? RARITY_STYLES[def.rarity].border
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
          <div class="flex items-center justify-between text-[9px] leading-none">
            <span>${SLOT_ICONS[slot]}</span>${enhBadge}
          </div>
          <div class="text-[8px] truncate mt-0.5 font-semibold ${textCls}">${
            def ? escapeHtml(SLOT_LABELS[slot]) : "Trống"
          }</div>
        </button>
      `;
    }).join("");

    // Weapon compatibility alert OR Resonance + Potions strip
    const compatBanner = !st.weapon_compatible
      ? `<div class="px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500 text-rose-300 text-[8.5px] font-bold truncate" title="${escapeHtml(st.weapon_warning ?? "")}">⚠️ Sai vũ khí (-65% DMG)</div>`
      : st.weapon_resonance
        ? `<div class="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-[8px] truncate" title="${escapeHtml(st.weapon_resonance)}">✦ ${escapeHtml(st.weapon_resonance)}</div>`
        : "";

    const setBadges = (st.active_sets ?? [])
      .filter((s) => s.count >= 2)
      .map(
        (s) =>
          `<span title="${escapeHtml(s.summary)}" class="px-1 rounded bg-amber-950/80 border border-amber-400/50 text-amber-300 text-[8px] font-bold">${escapeHtml(s.name)} ${s.count}/4</span>`
      )
      .join(" ");

    const cons = p.consumables ?? { small_potions: 0, large_potions: 0 };

    return `
      <div class="flex items-center gap-1.5">
        <div class="w-10 h-10 shrink-0 rounded bg-slate-900/90 border border-rpg-border flex items-center justify-center overflow-hidden">
          <img src="${avatarUrl}" alt="${p.class_id}" class="w-9 h-9" style="image-rendering: pixelated;" />
        </div>
        <div class="flex-1 min-w-0 space-y-0.5">
          <select data-action="select-class" class="w-full bg-rpg-card border border-rpg-border rounded px-1 py-0.5 text-[9.5px] font-bold text-amber-300 focus:outline-none">
            ${classOptions}
          </select>
          <div class="space-y-0.5 text-[8px]">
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

      <div class="grid grid-cols-2 gap-1 text-[8.5px]">
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">ATK</span><span data-live="atk" class="font-bold ${st.weapon_compatible ? "text-amber-300" : "text-rose-400"}">${st.atk}</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">DEF</span><span data-live="def" class="font-bold text-sky-300">${st.def}</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">CRIT</span><span data-live="crit" class="font-bold text-rose-300">${(st.crit_rate * 100).toFixed(0)}%</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">SPD</span><span data-live="spd" class="font-bold text-emerald-300">${st.speed.toFixed(2)}x</span></div>
      </div>

      <div class="flex items-center justify-between gap-1 text-[8px] text-slate-300">
        <span title="Tự động uống khi HP < 35% (hồi 10s)">🧪 ${cons.small_potions}N / ${cons.large_potions}L</span>
        <div class="flex gap-0.5 truncate">${setBadges}</div>
      </div>

      <div class="grid grid-cols-3 gap-1">${equipSlotsHtml}</div>
    `;
  }

  private renderMiddleColumn(snap: GameSnapshot, claimableBounties: number): string {
    const tabs: { id: PopupTab; label: string }[] = [
      { id: "inventory", label: `Túi (${snap.player.inventory.length}/${snap.player.inventory_capacity})` },
      { id: "shop", label: `Shop Lv.${snap.shop.level}` },
      { id: "skills", label: snap.player.skill_points > 0 ? `Kỹ Năng (${snap.player.skill_points})` : "Kỹ Năng" },
      { id: "map_settings", label: claimableBounties > 0 ? `Bản Đồ (${claimableBounties}!)` : "Bản Đồ" },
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

    const subBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="subtab-shop" data-sub="gear" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.shopSubTab === "gear" ? "bg-amber-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Trang bị & Rương</button>
          <button data-action="subtab-shop" data-sub="consumables" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.shopSubTab === "consumables" ? "bg-emerald-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Tiêu hao (${cons.small_potions + cons.large_potions})</button>
        </div>
        <div class="flex items-center gap-1 text-[8.5px]">
          ${
            shop.upgrade_cost !== null
              ? `<button data-action="upgrade-shop" class="px-1.5 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-bold">⬆Lv.${shop.level + 1} (${shop.upgrade_cost}🪙)</button>`
              : `<span class="text-amber-300 font-bold">MAX</span>`
          }
          <button data-action="refresh-shop" title="Làm mới món hàng" class="px-1.5 py-0.5 rounded bg-sky-700 hover:bg-sky-600 text-white font-bold">🔄${shop.refresh_cost}🪙</button>
        </div>
      </div>
    `;

    if (this.shopSubTab === "consumables") {
      return `${subBar}
        <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1.5 pr-0.5">
          <div class="text-[8.5px] text-emerald-300 px-1">🧪 Bình Máu tự động uống khi HP &lt; 35% (hồi chiêu 10s).</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button data-action="buy-small-potion" class="p-1.5 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-500/50 text-left">
              <div class="flex justify-between font-bold text-[9.5px] text-rose-200"><span>🧪 Bình Máu Nhỏ</span><span class="text-amber-300">🪙${shop.small_potion_cost}</span></div>
              <div class="text-[8px] text-slate-300 mt-0.5">Hồi 40% HP • Đang có: <b class="text-white">${cons.small_potions}</b></div>
            </button>
            <button data-action="buy-large-potion" class="p-1.5 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-400/70 text-left">
              <div class="flex justify-between font-bold text-[9.5px] text-rose-100"><span>🧪 Bình Máu Lớn</span><span class="text-amber-300">🪙${shop.large_potion_cost}</span></div>
              <div class="text-[8px] text-slate-300 mt-0.5">Hồi 75% HP • Đang có: <b class="text-white">${cons.large_potions}</b></div>
            </button>
            <button data-action="buy-buff" class="p-1.5 rounded bg-amber-950/70 hover:bg-amber-900 border border-amber-500/50 text-left">
              <div class="flex justify-between font-bold text-[9.5px] text-amber-200"><span>⚔ Thuốc Cuồng Lực</span><span class="text-amber-300">🪙${shop.buff_cost}</span></div>
              <div class="text-[8px] text-slate-300 mt-0.5">+25% ATK trong 5 phút</div>
            </button>
            <button data-action="buy-luck-buff" class="p-1.5 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/50 text-left">
              <div class="flex justify-between font-bold text-[9.5px] text-emerald-200"><span>🍀 Thuốc May Mắn</span><span class="text-amber-300">🪙${shop.luck_buff_cost}</span></div>
              <div class="text-[8px] text-slate-300 mt-0.5">+30% Magic Find trong 5 phút</div>
            </button>
          </div>
        </div>
      `;
    }

    const mysteryRow = `
      <div class="shrink-0 grid grid-cols-2 gap-1 mb-1">
        <button data-action="buy-mystery-box" data-cls="1" class="px-2 py-1 rounded bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-400/60 text-indigo-200 text-[8.5px] font-bold flex justify-between">
          <span>🎁 Rương Class (Lv.${shop.level})</span><span class="text-amber-300">🪙${shop.mystery_box_cost}</span>
        </button>
        <button data-action="buy-mystery-box" data-cls="0" class="px-2 py-1 rounded bg-purple-950/80 hover:bg-purple-900 border border-purple-400/60 text-purple-200 text-[8.5px] font-bold flex justify-between">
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

    const subBar = `
      <div class="shrink-0 flex items-center justify-between gap-1 mb-1 pb-1 border-b border-rpg-border/60">
        <div class="flex items-center gap-1">
          <button data-action="subtab-skill" data-sub="skills" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.skillSubTab === "skills" ? "bg-sky-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Chiêu thức (8)</button>
          <button data-action="subtab-skill" data-sub="talents" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.skillSubTab === "talents" ? "bg-amber-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">Thiên Phú (4)</button>
        </div>
        <label class="flex items-center gap-1 cursor-pointer text-[8.5px] text-amber-300">
          <input type="checkbox" data-action="toggle-auto-ult" ${p.auto_ultimate ? "checked" : ""} class="accent-amber-400" />
          Auto Ulti
        </label>
      </div>
    `;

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
              const gCost = talentUpgradeGoldCost(b.rank);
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

    const classSkills = (this.catalog?.skills ?? []).filter((s) => s.class_id === p.class_id);
    const loadout = p.class_loadouts[p.class_id];
    const activeIds = new Set(loadout?.active_skills ?? []);
    const ultId = loadout?.ultimate_skill ?? "";

    const renderCard = (sk: SkillDef) => {
      const equipped = sk.is_ultimate ? ultId === sk.id : activeIds.has(sk.id);
      const selected = this.selection?.kind === "skill" && this.selection.skillId === sk.id;
      const skLv = p.skill_levels?.[sk.id] ?? 1;
      const pref = sk.preferred_weapons ?? [];
      const weaponMatch =
        pref.length === 0 || (st.equipped_weapon_type !== null && pref.includes(st.equipped_weapon_type));
      return `
        <button data-action="select-skill" data-id="${sk.id}" class="w-full text-left px-1.5 py-1 rounded border flex items-center justify-between gap-1 transition-colors ${
          !weaponMatch
            ? "border-yellow-500/70 bg-yellow-950/25"
            : sk.is_ultimate
              ? "border-amber-400/80 bg-amber-950/30"
              : equipped
                ? "border-emerald-500/80 bg-emerald-950/30"
                : "border-rpg-border bg-rpg-card hover:bg-slate-800"
        } ${selected ? "ring-1 ring-rpg-gold" : ""}">
          <div class="min-w-0">
            <div class="font-bold text-[9px] truncate ${sk.is_ultimate ? "text-amber-300" : "text-slate-100"}">${
              sk.is_ultimate ? "★ " : ""
            }${escapeHtml(sk.name)} <span class="text-cyan-300">Lv.${skLv}</span></div>
            <div class="text-[8px] truncate ${weaponMatch ? "text-slate-400" : "text-yellow-300"}">${
              !weaponMatch
                ? `⚠ Cần: ${pref.map((w) => WEAPON_LABELS[w]).join("/")}`
                : sk.is_ultimate
                  ? "Chiêu Cuối (100% Nộ)"
                  : `${(sk.cooldown_ms / 1000).toFixed(1)}s • ${(sk.damage_mult * 100).toFixed(0)}%`
            }</div>
          </div>
          <span class="shrink-0 px-1 py-0.5 rounded text-[8px] font-bold ${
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
          }">Bản Đồ & Cài Đặt</button>
          <button data-action="subtab-map" data-sub="bounties" class="px-2 py-0.5 rounded text-[9px] font-bold ${
            this.mapSubTab === "bounties" ? "bg-amber-500 text-slate-950" : "bg-rpg-card text-slate-300"
          }">🎯 Truy Nã${readyCount > 0 ? ` (${readyCount}✓)` : ""}</button>
        </div>
        <button data-action="summon-boss" ${snap.monsters.some((m) => m.is_boss) ? "disabled" : ""} class="px-1.5 py-0.5 rounded font-bold text-[8.5px] ${
          snap.monsters.some((m) => m.is_boss)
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
    const envPct = Math.round(snap.environment.opacity * 100);
    const brightPct = Math.round((snap.environment.brightness ?? 1.0) * 100);
    const vfxPct = Math.round(snap.vfx_settings.vfx_opacity * 100);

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
              <span class="font-bold text-[9px] truncate">${escapeHtml(z.name)}</span>
              <span class="text-[8px] text-slate-400">Lv.${z.recommended_level}+</span>
            </div>
            ${
              current
                ? `<span class="shrink-0 text-[8px] font-bold text-rpg-gold">ĐANG FARM</span>`
                : `<button data-action="select-zone" data-id="${z.id}" ${unlocked ? "" : "disabled"} class="shrink-0 px-2 py-0.5 rounded text-[8px] font-bold ${
                    unlocked ? "bg-sky-600 hover:bg-sky-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                  }">${unlocked ? "Đến" : `Lv.${z.min_level}`}</button>`
            }
          </div>
        `;
      })
      .join("");

    return `${subBar}
      <div class="flex-1 min-h-0 overflow-y-auto rpg-scroll space-y-1.5 pr-0.5">
        <div class="grid grid-cols-2 gap-1">${zoneCards}</div>
        <div class="grid grid-cols-2 gap-1.5">
          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-1">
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
                VFX Ulti Full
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

    const tierStr = `Tier ${TIER_ROMAN[def.tier || 1] || def.tier} (Lv.${def.req_level || 1}+)`;
    const wtypeStr = def.weapon_type ? ` • ${WEAPON_LABELS[def.weapon_type]}` : "";
    const setStr = def.set_id ? ` • ${SET_LABELS[def.set_id] ?? def.set_id}` : "";

    const wrongClass =
      def.weapon_type &&
      this.snapshot &&
      WEAPON_OWNER_CLASS[def.weapon_type] !== this.snapshot.player.class_id;

    const compatHtml = wrongClass
      ? `<div class="mt-1 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500 text-rose-300 text-[8.5px] font-bold">⚠️ Vũ khí không phù hợp hệ phái (-65% Sát thương)</div>`
      : def.weapon_type
        ? `<div class="mt-1 text-[8.5px] text-emerald-300 font-bold">✦ Phù hợp Hệ phái (+15% Cộng hưởng)</div>`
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
      <div class="text-[8.5px] text-slate-400 mt-0.5">${tierStr}${wtypeStr}<span class="text-amber-300">${setStr}</span></div>
      ${compatHtml}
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
        const nextRate = enhanceRatePct(entry.enhance_level + 1);
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[10.5px] truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}${
                  entry.enhance_level > 0 ? ` +${entry.enhance_level}` : ""
                }</span>
                <span class="shrink-0 px-1 py-0.5 rounded text-[8px] font-bold ${st.badge}">${st.label}</span>
              </div>
              ${this.renderItemStatsAndAffixes(entry, def, true)}
            </div>
            <div class="space-y-1 pt-1 shrink-0">
              <div class="flex gap-1">
                <button data-action="equip" data-id="${entry.instance_id}" class="flex-1 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[9.5px]">Mặc</button>
                <button data-action="enhance-inv" data-id="${entry.instance_id}" ${enhCost === null ? "disabled" : ""} class="flex-1 py-1 rounded font-bold text-[9px] ${
                  enhCost !== null ? "bg-purple-600 hover:bg-purple-500 text-white" : "bg-slate-800 text-slate-500 cursor-not-allowed"
                }">${enhCost !== null ? `+1 (${enhCost}🪙${nextRate < 100 ? ` ${nextRate}%` : ""})` : "MAX +15"}</button>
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
        const nextRate = enhanceRatePct(eq.enhance_level + 1);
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
                }">${enhCost !== null ? `Cường hóa +1 (${enhCost}🪙${nextRate < 100 ? ` ${nextRate}%` : ""})` : "MAX +15"}</button>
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

    // 4. Skill Inspector (Lv.1-5 Upgrade + Weapon Synergy Check + Equip/Ult)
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
        const gCost = skillUpgradeGoldCost(curLv);
        const pref = sk.preferred_weapons ?? [];
        const matched =
          pref.length === 0 || (st.equipped_weapon_type !== null && pref.includes(st.equipped_weapon_type));
        const effDmgPct = Math.round(sk.damage_mult * (1 + 0.15 * (curLv - 1)) * (matched ? 100 : 60));

        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0 overflow-y-auto rpg-scroll pr-0.5">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-[10.5px] truncate ${sk.is_ultimate ? "text-amber-300" : "text-sky-300"}">${escapeHtml(sk.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[8px] font-bold bg-cyan-950 text-cyan-300">Lv.${curLv}/${MAX_SKILL_LEVEL}</span>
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

    // Default summary
    const st = snap.derived_stats;
    return `
      <div class="flex flex-col h-full justify-center space-y-1.5 text-[9.5px]">
        <div class="font-bold text-amber-300">Khung giờ: ${escapeHtml(snap.time_phase.name)} (${snap.time_phase.hour}:00)</div>
        <div class="text-slate-300">${escapeHtml(snap.time_phase.bonus_desc)}</div>
        <div class="grid grid-cols-2 gap-1 pt-1 text-[9px] text-cyan-300">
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
