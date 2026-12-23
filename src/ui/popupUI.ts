import { renderClassAvatarDataUrl } from "../canvas/spriteLoader";
import type {
  ClassId,
  EquipSlot,
  GameCatalog,
  GameSnapshot,
  HitRect,
  ItemDef,
  ItemRarity,
  SkillDef,
} from "../types";

export type PopupTab = "inventory" | "skills" | "map_settings";
type BagSubTab = "bag" | "shop";

type SelectionState =
  | { kind: "inv"; instanceId: string }
  | { kind: "equipped"; slot: EquipSlot }
  | { kind: "shop"; itemId: string }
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
  onSetEnvironment: (visible: boolean, opacity: number) => Promise<void>;
  onSetVfxSettings: (fullscreenEnabled: boolean, vfxOpacity: number) => Promise<void>;
  onEquip: (instanceId: string) => Promise<void>;
  onUnequip: (slot: EquipSlot) => Promise<void>;
  onSell: (instanceId: string) => Promise<void>;
  onSellCommon: () => Promise<void>;
  onBuy: (itemId: string) => Promise<void>;
  onSelectZone: (zoneId: string) => Promise<void>;
  onTogglePause: (paused: boolean) => Promise<void>;
  onManualSave: () => Promise<void>;
  onHoverChange: (hovering: boolean) => void;
  onBoundsChange: (rect: HitRect | null) => void;
}

const POPUP_WIDTH = 840;
const POPUP_HEIGHT = 250;

const RARITY_STYLES: Record<
  ItemRarity,
  { border: string; text: string; badge: string; label: string }
> = {
  common: {
    border: "border-zinc-500/70",
    text: "text-zinc-200",
    badge: "bg-zinc-700 text-zinc-200",
    label: "Thường",
  },
  uncommon: {
    border: "border-emerald-500/80",
    text: "text-emerald-300",
    badge: "bg-emerald-950 text-emerald-300",
    label: "Tốt",
  },
  rare: {
    border: "border-sky-500/80",
    text: "text-sky-300",
    badge: "bg-sky-950 text-sky-300",
    label: "Hiếm",
  },
  epic: {
    border: "border-purple-500/80",
    text: "text-purple-300",
    badge: "bg-purple-950 text-purple-300",
    label: "Sử thi",
  },
  legendary: {
    border: "border-amber-400/90",
    text: "text-amber-300",
    badge: "bg-amber-950 text-amber-300",
    label: "Huyền thoại",
  },
};

const SLOT_LABELS: Record<EquipSlot, string> = {
  weapon: "Vũ khí",
  armor: "Giáp",
  ring: "Nhẫn",
};

const SLOT_ICONS: Record<EquipSlot, string> = {
  weapon: "⚔",
  armor: "🛡",
  ring: "💍",
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDiff(diff: number, suffix = ""): string {
  if (Math.abs(diff) < 0.0001) return "";
  const sign = diff > 0 ? "+" : "";
  const cls = diff > 0 ? "text-emerald-400" : "text-rose-400";
  const val = Number.isInteger(diff) ? `${diff}` : diff.toFixed(1);
  return `<span class="${cls} ml-1 font-bold">(${sign}${val}${suffix})</span>`;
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
  private bagSubTab: BagSubTab = "bag";
  private selection: SelectionState = null;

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

    // Fixed horizontal bar (840x250, overflow-hidden), anchored strictly above Windows Taskbar
    this.panelEl = document.createElement("div");
    this.panelEl.className =
      "hidden pointer-events-auto fixed z-30 flex flex-col bg-rpg-bg/95 backdrop-blur-md border-2 border-rpg-border rounded-lg text-slate-100 font-mono text-[11px] pixel-panel overflow-hidden";
    this.panelEl.style.width = `${POPUP_WIDTH}px`;
    this.panelEl.style.maxWidth = "calc(100vw - 16px)";
    this.panelEl.style.height = `${POPUP_HEIGHT}px`;

    this.panelEl.addEventListener("mouseenter", () => {
      this.callbacks.onHoverChange(true);
    });
    this.panelEl.addEventListener("mouseleave", () => {
      this.callbacks.onHoverChange(false);
    });
    this.panelEl.addEventListener("click", (e) => {
      void this.handleClick(e);
    });
    this.panelEl.addEventListener("change", (e) => {
      void this.handleChange(e);
    });
    this.panelEl.addEventListener("input", (e) => {
      void this.handleInput(e);
    });

    this.container.appendChild(this.panelEl);
  }

  get extraWindowHeight(): number {
    return POPUP_HEIGHT + 12;
  }

  get opened(): boolean {
    return this.isOpen;
  }

  setCatalog(catalog: GameCatalog): void {
    this.catalog = catalog;
    this.itemMap.clear();
    for (const item of catalog.items) {
      this.itemMap.set(item.id, item);
    }
    this.skillMap.clear();
    for (const skill of catalog.skills) {
      this.skillMap.set(skill.id, skill);
    }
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
    this.callbacks.onHoverChange(false);
    this.callbacks.onBoundsChange(null);
  }

  showToast(message: string): void {
    this.toastMessage = message;
    if (this.toastTimeout !== null) {
      window.clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = window.setTimeout(() => {
      this.toastMessage = null;
      this.updateToastInPlace();
    }, 2200);
    this.updateToastInPlace();
  }

  updateSnapshot(snapshot: GameSnapshot): void {
    this.snapshot = snapshot;
    if (!this.isOpen) return;

    this.ensureValidSelection();

    // Structural digest intentionally EXCLUDES rapidly ticking HP/EXP/Rage/Gold
    // so DOM buttons are NEVER destroyed mid-click during 30Hz ticks!
    const loadout = snapshot.player.class_loadouts[snapshot.player.class_id];
    const invKey = snapshot.player.inventory.map((i) => i.instance_id).join(",");
    const selKey = this.selection ? JSON.stringify(this.selection) : "none";
    const digest = [
      this.activeTab,
      this.bagSubTab,
      selKey,
      snapshot.paused ? "1" : "0",
      snapshot.active_zone_id,
      snapshot.player.class_id,
      snapshot.player.level,
      snapshot.player.auto_ultimate ? "1" : "0",
      snapshot.player.equipment.weapon?.instance_id ?? "",
      snapshot.player.equipment.armor?.instance_id ?? "",
      snapshot.player.equipment.ring?.instance_id ?? "",
      invKey,
      loadout ? `${loadout.active_skills.join(",")}:${loadout.ultimate_skill}` : "",
      snapshot.environment.visible ? "1" : "0",
      snapshot.vfx_settings.fullscreen_enabled ? "1" : "0",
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
      if (this.snapshot) {
        this.patchLiveMetrics(this.snapshot);
      }
    }
  }

  private computePlannedRect(): HitRect {
    const effW = Math.min(POPUP_WIDTH, this.viewportWidth - 16);
    const left = Math.max(
      8,
      Math.min(this.viewportWidth - effW - 8, Math.round(this.anchorX - effW / 2))
    );
    const top = Math.max(8, Math.round(this.viewportHeight - this.taskbarHeight - 6 - POPUP_HEIGHT));
    return {
      x: left,
      y: top,
      width: effW,
      height: POPUP_HEIGHT,
    };
  }

  private positionPanel(): void {
    const effW = Math.min(POPUP_WIDTH, this.viewportWidth - 16);
    const left = Math.max(
      8,
      Math.min(this.viewportWidth - effW - 8, Math.round(this.anchorX - effW / 2))
    );
    this.panelEl.style.left = `${left}px`;
    // Strictly glued directly above the Windows Taskbar strip
    this.panelEl.style.bottom = `${Math.round(this.taskbarHeight + 6)}px`;
  }

  private reportBounds(): void {
    if (!this.isOpen) {
      this.callbacks.onBoundsChange(null);
      return;
    }
    const r = this.panelEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      this.callbacks.onBoundsChange({
        x: r.left,
        y: r.top,
        width: r.width,
        height: r.height,
      });
    } else {
      this.callbacks.onBoundsChange(this.computePlannedRect());
    }
  }

  private ensureValidSelection(): void {
    const snap = this.snapshot;
    if (!snap || !this.catalog) return;

    if (this.selection?.kind === "inv") {
      const targetId = this.selection.instanceId;
      const exists = snap.player.inventory.some((i) => i.instance_id === targetId);
      if (!exists) this.selection = null;
    } else if (this.selection?.kind === "equipped") {
      if (!snap.player.equipment[this.selection.slot]) {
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
        const firstSkill = this.catalog.skills.find(
          (s) => s.class_id === snap.player.class_id
        );
        if (firstSkill) {
          this.selection = { kind: "skill", skillId: firstSkill.id };
        }
      } else if (this.activeTab === "inventory" && this.bagSubTab === "bag") {
        if (snap.player.inventory.length > 0) {
          this.selection = {
            kind: "inv",
            instanceId: snap.player.inventory[0].instance_id,
          };
        } else if (snap.player.equipment.weapon) {
          this.selection = { kind: "equipped", slot: "weapon" };
        }
      } else if (this.activeTab === "inventory" && this.bagSubTab === "shop") {
        const firstShop = this.catalog.items.find((i) => i.in_shop);
        if (firstShop) {
          this.selection = { kind: "shop", itemId: firstShop.id };
        }
      }
    }
  }

  private async handleChange(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement | HTMLSelectElement | null;
    if (!el) return;

    try {
      if (el.dataset.action === "select-class") {
        const classId = el.value as ClassId;
        this.selection = null;
        await this.callbacks.onSelectClass(classId);
        this.showToast("Đã chuyển hệ phái!");
      } else if (el.dataset.action === "toggle-auto-ult") {
        await this.callbacks.onSetAutoUltimate((el as HTMLInputElement).checked);
      } else if (el.dataset.action === "toggle-env-visible") {
        const opacity = this.snapshot?.environment.opacity ?? 0.55;
        await this.callbacks.onSetEnvironment((el as HTMLInputElement).checked, opacity);
      } else if (el.dataset.action === "toggle-vfx-fullscreen") {
        const opacity = this.snapshot?.vfx_settings.vfx_opacity ?? 0.35;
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
      const visible = this.snapshot?.environment.visible ?? true;
      await this.callbacks.onSetEnvironment(visible, pct / 100);
    } else if (el.dataset.action === "vfx-opacity") {
      const pct = Number(el.value);
      const label = this.panelEl.querySelector<HTMLElement>('[data-live="vfx-opacity-pct"]');
      if (label) label.textContent = `${pct}%`;
      const enabled = this.snapshot?.vfx_settings.fullscreen_enabled ?? true;
      await this.callbacks.onSetVfxSettings(enabled, pct / 100);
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
            if (tab === "skills") {
              const first = this.catalog?.skills.find(
                (s) => s.class_id === this.snapshot?.player.class_id
              );
              this.selection = first ? { kind: "skill", skillId: first.id } : null;
            } else if (tab === "inventory") {
              this.selection = null;
              this.ensureValidSelection();
            }
            this.forceRender();
          }
          break;
        }
        case "bag-subtab": {
          const sub = target.dataset.sub as BagSubTab | undefined;
          if (sub) {
            this.bagSubTab = sub;
            this.selection = null;
            this.ensureValidSelection();
            this.forceRender();
          }
          break;
        }
        case "toggle-pause":
          if (this.snapshot) {
            await this.callbacks.onTogglePause(!this.snapshot.paused);
          }
          break;
        case "save":
          await this.callbacks.onManualSave();
          this.showToast("Đã lưu tiến trình!");
          break;
        case "cast-ult":
          await this.callbacks.onCastUltimate();
          this.showToast("Kích hoạt Chiêu Cuối!");
          break;
        case "select-inv":
          if (target.dataset.id) {
            this.selection = { kind: "inv", instanceId: target.dataset.id };
            this.forceRender();
          }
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
            this.selection = { kind: "shop", itemId: target.dataset.id };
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
          if (target.dataset.id && this.snapshot) {
            await this.toggleSkillInLoadout(target.dataset.id);
          }
          break;
        case "equip":
          if (target.dataset.id) {
            await this.callbacks.onEquip(target.dataset.id);
            this.selection = null;
            this.ensureValidSelection();
            this.showToast("Đã mặc trang bị & cập nhật chỉ số!");
          }
          break;
        case "unequip": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot) {
            await this.callbacks.onUnequip(slot);
            this.selection = null;
            this.ensureValidSelection();
            this.showToast(`Đã tháo ${SLOT_LABELS[slot]}!`);
          }
          break;
        }
        case "sell":
          if (target.dataset.id) {
            await this.callbacks.onSell(target.dataset.id);
            this.selection = null;
            this.ensureValidSelection();
            this.showToast("Đã bán vật phẩm!");
          }
          break;
        case "sell-common":
          await this.callbacks.onSellCommon();
          this.selection = null;
          this.ensureValidSelection();
          this.showToast("Đã bán toàn bộ đồ Thường!");
          break;
        case "buy":
          if (target.dataset.id) {
            await this.callbacks.onBuy(target.dataset.id);
            this.showToast("Mua thành công! Đã thêm vào Túi Đồ.");
          }
          break;
        case "select-zone":
          if (target.dataset.id) {
            await this.callbacks.onSelectZone(target.dataset.id);
            this.showToast("Đã chuyển khu vực!");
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
        if (active.length >= 3) {
          active.shift();
        }
        active.push(skill.id);
      }
    }

    await this.callbacks.onSetSkillLoadout(classId, active, ult);
    this.showToast("Đã cập nhật bộ kỹ năng!");
  }

  private getEquippedDef(slot: EquipSlot): ItemDef | null {
    if (!this.snapshot) return null;
    const eq = this.snapshot.player.equipment[slot];
    return eq ? this.itemMap.get(eq.item_id) ?? null : null;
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
    setText("hp-text", `${p.current_hp}/${st.max_hp}`);
    setWidth("hp-bar", (p.current_hp / Math.max(1, st.max_hp)) * 100);
    setText("exp-text", `${p.exp}/${p.exp_to_next}`);
    setWidth("exp-bar", (p.exp / Math.max(1, p.exp_to_next)) * 100);
    setText("rage-text", `${Math.round(p.rage)}%`);
    setWidth("rage-bar", p.rage);
    setText("atk", `${st.atk}`);
    setText("def", `${st.def}`);
    setText("crit", `${(st.crit_rate * 100).toFixed(0)}%`);
    setText("spd", `${st.speed.toFixed(2)}x`);
    setText("kills", `☠ ${p.total_kills}`);

    const ultBtn = this.panelEl.querySelector<HTMLButtonElement>('[data-live="ult-btn"]');
    if (ultBtn) {
      const ready = p.rage >= 100;
      ultBtn.disabled = !ready;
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
      this.panelEl.innerHTML = `<div class="p-4 text-center text-slate-400">Đang tải Taskbar RPG v2.5...</div>`;
      return;
    }

    const p = snap.player;
    const activeZone = this.catalog.zones.find((z) => z.id === snap.active_zone_id);

    this.panelEl.innerHTML = `
      <!-- Compact Fixed Header (32px) with Prominent Exit Game Button -->
      <div class="h-8 shrink-0 flex items-center justify-between px-3 bg-rpg-panel border-b border-rpg-border">
        <div class="flex items-center gap-2 min-w-0">
          <span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-300 font-bold text-[10px]">LV.${p.level}</span>
          <span class="font-bold text-slate-100 truncate">TASKBAR RPG <span class="text-sky-400 text-[10px]">v2.5</span></span>
          <span class="text-[10px] text-slate-400 truncate">• ${escapeHtml(activeZone?.name ?? "")}</span>
          <span data-live="kills" class="text-[10px] text-emerald-300">☠ ${p.total_kills}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span data-live="gold" class="px-2 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-rpg-gold font-bold text-[11px]">🪙 ${p.gold}</span>
          <button data-action="cast-ult" data-live="ult-btn" title="Tung Chiêu Cuối (Nộ 100%)" class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-500 text-[10px]">⚡ Nộ</button>
          <button data-action="toggle-pause" title="${snap.paused ? "Tiếp tục" : "Tạm dừng"}" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">${snap.paused ? "▶" : "⏸"}</button>
          <button data-action="save" title="Lưu ngay" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">💾</button>
          <button data-action="close" title="Ẩn bảng nhân vật" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[10px]">Ẩn</button>
          <button data-action="exit-app" title="Thoát hoàn toàn Taskbar RPG" class="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 border border-rose-400/60 text-white font-bold text-[10px]">Thoát ✕</button>
        </div>
      </div>

      <!-- 3-Column Parallel Horizontal Grid (fixed remaining 216px, overflow-hidden) -->
      <div class="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 overflow-hidden">
        <!-- LEFT COLUMN (3/12): Avatar, Class Switcher, Bars, Stats, 3 Equipment Slots -->
        <div class="col-span-3 flex flex-col justify-between bg-rpg-panel/80 border border-rpg-border rounded p-2 overflow-hidden">
          ${this.renderLeftColumn(snap)}
        </div>

        <!-- MIDDLE COLUMN (5/12): Fast Tabs [Túi Đồ] [Kỹ Năng] [Bản Đồ & Cài Đặt] -->
        <div class="col-span-5 flex flex-col bg-rpg-panel/80 border border-rpg-border rounded overflow-hidden min-h-0">
          ${this.renderMiddleColumn(snap)}
        </div>

        <!-- RIGHT COLUMN (4/12): Selected Item / Skill Inspector & Action Buttons -->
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

    const equipSlotsHtml = (["weapon", "armor", "ring"] as EquipSlot[])
      .map((slot) => {
        const eq = p.equipment[slot];
        const def = eq ? this.itemMap.get(eq.item_id) : null;
        const selected =
          this.selection?.kind === "equipped" && this.selection.slot === slot;
        const borderCls = def ? RARITY_STYLES[def.rarity].border : "border-dashed border-slate-600";
        const textCls = def ? RARITY_STYLES[def.rarity].text : "text-slate-500";
        return `
          <button data-action="select-equipped" data-slot="${slot}" title="${def ? escapeHtml(def.name) : `${SLOT_LABELS[slot]} trống`}" class="flex-1 min-w-0 px-1 py-1 rounded border bg-rpg-card hover:bg-slate-800 transition-colors ${borderCls} ${
            selected ? "ring-1 ring-rpg-gold" : ""
          }">
            <div class="text-[10px] leading-none text-slate-400">${SLOT_ICONS[slot]}</div>
            <div class="text-[9px] truncate mt-0.5 font-semibold ${textCls}">${
              def ? escapeHtml(def.name.split(" ").slice(-2).join(" ")) : "Trống"
            }</div>
          </button>
        `;
      })
      .join("");

    return `
      <!-- Top: Avatar + Class Selector -->
      <div class="flex items-center gap-2">
        <div class="w-12 h-12 shrink-0 rounded bg-slate-900/90 border border-rpg-border flex items-center justify-center overflow-hidden">
          <img src="${avatarUrl}" alt="${p.class_id}" class="w-11 h-11" style="image-rendering: pixelated;" />
        </div>
        <div class="flex-1 min-w-0 space-y-1">
          <select data-action="select-class" class="w-full bg-rpg-card border border-rpg-border rounded px-1.5 py-0.5 text-[11px] font-bold text-amber-300 focus:outline-none focus:border-rpg-gold">
            ${classOptions}
          </select>
          <!-- Mini HP / EXP / Rage bars -->
          <div class="space-y-0.5 text-[9px]">
            <div class="flex items-center gap-1">
              <span class="w-6 text-rose-300 font-bold">HP</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="hp-bar" class="h-full bg-rpg-hp" style="width:100%"></div></div>
              <span data-live="hp-text" class="w-12 text-right text-slate-300">${p.current_hp}/${st.max_hp}</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-6 text-sky-300 font-bold">EXP</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="exp-bar" class="h-full bg-rpg-exp" style="width:0%"></div></div>
              <span data-live="exp-text" class="w-12 text-right text-slate-300">${p.exp}/${p.exp_to_next}</span>
            </div>
            <div class="flex items-center gap-1">
              <span class="w-6 text-amber-300 font-bold">NỘ</span>
              <div class="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden"><div data-live="rage-bar" class="h-full bg-amber-400" style="width:0%"></div></div>
              <span data-live="rage-text" class="w-12 text-right text-amber-300">${Math.round(p.rage)}%</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Total Stats 2x2 -->
      <div class="grid grid-cols-2 gap-1 text-[10px]">
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">ATK</span><span data-live="atk" class="font-bold text-amber-300">${st.atk}</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">DEF</span><span data-live="def" class="font-bold text-sky-300">${st.def}</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">CRIT</span><span data-live="crit" class="font-bold text-rose-300">${(st.crit_rate * 100).toFixed(0)}%</span></div>
        <div class="px-1.5 py-0.5 rounded bg-rpg-card border border-rpg-border/70 flex justify-between"><span class="text-slate-400">SPD</span><span data-live="spd" class="font-bold text-emerald-300">${st.speed.toFixed(2)}x</span></div>
      </div>

      <!-- 3 Equipped Slots -->
      <div class="space-y-0.5">
        <div class="text-[9px] text-slate-400 uppercase tracking-wider">Trang bị đang mặc (click để Tháo)</div>
        <div class="flex gap-1">${equipSlotsHtml}</div>
      </div>
    `;
  }

  private renderMiddleColumn(snap: GameSnapshot): string {
    const tabs: { id: PopupTab; label: string }[] = [
      { id: "inventory", label: `Túi Đồ (${snap.player.inventory.length})` },
      { id: "skills", label: "Kỹ Năng" },
      { id: "map_settings", label: "Bản Đồ & Cài Đặt" },
    ];

    const tabBar = tabs
      .map((t) => {
        const active = t.id === this.activeTab;
        return `<button data-action="tab" data-tab="${t.id}" class="flex-1 py-1.5 text-[10px] font-bold border-b-2 transition-colors ${
          active
            ? "border-rpg-gold text-rpg-gold bg-rpg-card/90"
            : "border-transparent text-slate-400 hover:text-slate-200"
        }">${t.label}</button>`;
      })
      .join("");

    let content = "";
    if (this.activeTab === "inventory") {
      content = this.renderBagOrShopList(snap);
    } else if (this.activeTab === "skills") {
      content = this.renderSkillsList(snap);
    } else {
      content = this.renderMapSettingsTab(snap);
    }

    return `
      <div class="flex shrink-0 bg-slate-900/60 border-b border-rpg-border">${tabBar}</div>
      <div class="flex-1 min-h-0 p-2 overflow-y-auto rpg-scroll">${content}</div>
    `;
  }

  private renderBagOrShopList(snap: GameSnapshot): string {
    const headerRow = `
      <div class="flex items-center justify-between mb-1.5">
        <div class="flex gap-1">
          <button data-action="bag-subtab" data-sub="bag" class="px-2 py-0.5 rounded text-[10px] font-bold ${
            this.bagSubTab === "bag"
              ? "bg-sky-600 text-white"
              : "bg-rpg-card text-slate-400 hover:text-slate-200"
          }">Túi Đồ (${snap.player.inventory.length}/48)</button>
          <button data-action="bag-subtab" data-sub="shop" class="px-2 py-0.5 rounded text-[10px] font-bold ${
            this.bagSubTab === "shop"
              ? "bg-amber-600 text-white"
              : "bg-rpg-card text-slate-400 hover:text-slate-200"
          }">Cửa Hàng</button>
        </div>
        ${
          this.bagSubTab === "bag"
            ? `<button data-action="sell-common" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[9px] text-amber-300">Bán rác</button>`
            : `<span class="text-[9px] text-slate-400">Chọn món để mua</span>`
        }
      </div>
    `;

    if (this.bagSubTab === "bag") {
      const inv = snap.player.inventory;
      if (inv.length === 0) {
        return `${headerRow}<div class="p-4 text-center text-slate-400 text-[10px]">Túi đồ trống. Hãy đánh quái hoặc chuyển sang <b>Cửa Hàng</b>!</div>`;
      }
      const grid = inv
        .map((entry) => {
          const def = this.itemMap.get(entry.item_id);
          if (!def) return "";
          const st = RARITY_STYLES[def.rarity];
          const active =
            this.selection?.kind === "inv" && this.selection.instanceId === entry.instance_id;
          return `
            <button data-action="select-inv" data-id="${entry.instance_id}" class="text-left p-1.5 rounded border transition-colors ${st.border} ${
              active ? "bg-slate-700/90 ring-1 ring-rpg-gold" : "bg-rpg-card hover:bg-slate-800"
            }">
              <div class="truncate font-bold text-[10px] ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</div>
              <div class="flex justify-between text-[9px] text-slate-400 mt-0.5">
                <span>${SLOT_LABELS[def.slot]}</span>
                <span class="text-amber-300">🪙${def.sell_value}</span>
              </div>
            </button>
          `;
        })
        .join("");
      return `${headerRow}<div class="grid grid-cols-2 gap-1.5">${grid}</div>`;
    }

    const shopItems = (this.catalog?.items ?? []).filter((i) => i.in_shop);
    const shopGrid = shopItems
      .map((item) => {
        const st = RARITY_STYLES[item.rarity];
        const active = this.selection?.kind === "shop" && this.selection.itemId === item.id;
        const canAfford = snap.player.gold >= item.buy_value;
        return `
          <button data-action="select-shop" data-id="${item.id}" class="text-left p-1.5 rounded border transition-colors ${st.border} ${
            active ? "bg-slate-700/90 ring-1 ring-rpg-gold" : "bg-rpg-card hover:bg-slate-800"
          }">
            <div class="truncate font-bold text-[10px] ${st.text}">${SLOT_ICONS[item.slot]} ${escapeHtml(item.name)}</div>
            <div class="flex justify-between text-[9px] mt-0.5">
              <span class="text-slate-400">${SLOT_LABELS[item.slot]}</span>
              <span class="${canAfford ? "text-rpg-gold" : "text-rose-400"} font-bold">🪙${item.buy_value}</span>
            </div>
          </button>
        `;
      })
      .join("");
    return `${headerRow}<div class="grid grid-cols-2 gap-1.5">${shopGrid}</div>`;
  }

  private renderSkillsList(snap: GameSnapshot): string {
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
        <button data-action="select-skill" data-id="${sk.id}" class="w-full text-left px-2 py-1.5 rounded border flex items-center justify-between gap-2 transition-colors ${
          sk.is_ultimate
            ? "border-amber-400/80 bg-amber-950/30"
            : equipped
              ? "border-emerald-500/80 bg-emerald-950/30"
              : "border-rpg-border bg-rpg-card hover:bg-slate-800"
        } ${selected ? "ring-1 ring-rpg-gold" : ""}">
          <div class="min-w-0">
            <div class="font-bold text-[10px] truncate ${sk.is_ultimate ? "text-amber-300" : "text-slate-100"}">${
              sk.is_ultimate ? "★ " : ""
            }${escapeHtml(sk.name)}</div>
            <div class="text-[9px] text-slate-400">${
              sk.is_ultimate ? "Chiêu Cuối (100% Nộ)" : `Hồi ${(sk.cooldown_ms / 1000).toFixed(1)}s • ${(sk.damage_mult * 100).toFixed(0)}% ATK`
            }</div>
          </div>
          <span class="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold ${
            equipped ? "bg-emerald-600/80 text-white" : "bg-slate-800 text-slate-400"
          }">${equipped ? "Đang lắp" : "Chưa lắp"}</span>
        </button>
      `;
    };

    return `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-[9px] text-slate-400">
          <span>Chiêu thường đang lắp: <b class="text-emerald-300">${activeIds.size}/3</b></span>
          <label class="flex items-center gap-1 cursor-pointer text-amber-300">
            <input type="checkbox" data-action="toggle-auto-ult" ${snap.player.auto_ultimate ? "checked" : ""} class="accent-amber-400" />
            Tự tung Chiêu Cuối
          </label>
        </div>
        <div class="grid grid-cols-2 gap-1">${normals.map(renderCard).join("")}</div>
        <div class="space-y-1">${ults.map(renderCard).join("")}</div>
      </div>
    `;
  }

  private renderMapSettingsTab(snap: GameSnapshot): string {
    const zones = this.catalog?.zones ?? [];
    const envPct = Math.round(snap.environment.opacity * 100);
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
              <span class="font-bold text-[10px] truncate">${escapeHtml(z.name)}</span>
              <span class="text-[9px] text-slate-400">Lv.${z.recommended_level}+ • 🪙x${z.gold_multiplier.toFixed(1)}</span>
            </div>
            ${
              current
                ? `<span class="shrink-0 text-[9px] font-bold text-rpg-gold">ĐANG FARM</span>`
                : `<button data-action="select-zone" data-id="${z.id}" ${unlocked ? "" : "disabled"} class="shrink-0 px-2 py-0.5 rounded text-[9px] font-bold ${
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
      <div class="space-y-1.5">
        <div class="space-y-1">${zoneCards}</div>

        <!-- Environment Opacity (0%-100%) + Full-Screen VFX Opacity (10%-80%) -->
        <div class="grid grid-cols-2 gap-1.5">
          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-1">
            <div class="flex items-center justify-between text-[9px]">
              <label class="flex items-center gap-1 cursor-pointer font-bold text-slate-200">
                <input type="checkbox" data-action="toggle-env-visible" ${snap.environment.visible ? "checked" : ""} class="accent-emerald-400" />
                Môi trường
              </label>
              <span class="text-sky-300 font-bold" data-live="env-opacity-pct">${envPct}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="2"
              value="${envPct}"
              data-action="env-opacity"
              class="w-full h-1 accent-sky-400 cursor-pointer"
            />
          </div>

          <div class="p-1.5 rounded bg-slate-900/80 border border-rpg-border space-y-1">
            <div class="flex items-center justify-between text-[9px]">
              <label class="flex items-center gap-1 cursor-pointer font-bold text-amber-200">
                <input type="checkbox" data-action="toggle-vfx-fullscreen" ${snap.vfx_settings.fullscreen_enabled ? "checked" : ""} class="accent-amber-400" />
                VFX Full màn
              </label>
              <span class="text-amber-300 font-bold" data-live="vfx-opacity-pct">${vfxPct}%</span>
            </div>
            <input
              type="range"
              min="10"
              max="80"
              step="2"
              value="${vfxPct}"
              data-action="vfx-opacity"
              class="w-full h-1 accent-amber-400 cursor-pointer"
            />
          </div>
        </div>
      </div>
    `;
  }

  private renderCompareStats(candidate: ItemDef): string {
    const equipped = this.getEquippedDef(candidate.slot);
    const dAtk = candidate.atk_bonus - (equipped?.atk_bonus ?? 0);
    const dDef = candidate.def_bonus - (equipped?.def_bonus ?? 0);
    const dHp = candidate.hp_bonus - (equipped?.hp_bonus ?? 0);
    const dCrit = (candidate.crit_rate_bonus - (equipped?.crit_rate_bonus ?? 0)) * 100;

    return `
      <div class="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] mt-1.5 p-1.5 rounded bg-slate-900/70 border border-rpg-border/60">
        <div>ATK: <b>+${candidate.atk_bonus}</b>${formatDiff(dAtk)}</div>
        <div>DEF: <b>+${candidate.def_bonus}</b>${formatDiff(dDef)}</div>
        <div>HP: <b>+${candidate.hp_bonus}</b>${formatDiff(dHp)}</div>
        <div>CRIT: <b>+${(candidate.crit_rate_bonus * 100).toFixed(0)}%</b>${formatDiff(dCrit, "%")}</div>
      </div>
    `;
  }

  private renderRightColumn(snap: GameSnapshot): string {
    const sel = this.selection;

    // 1. Selected Inventory Item -> Always show crisp [Mặc] and [Bán] buttons!
    if (sel?.kind === "inv") {
      const entry = snap.player.inventory.find((i) => i.instance_id === sel.instanceId);
      const def = entry ? this.itemMap.get(entry.item_id) : null;
      if (entry && def) {
        const st = RARITY_STYLES[def.rarity];
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-xs truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold ${st.badge}">${st.label}</span>
              </div>
              <div class="text-[10px] text-slate-400 mt-0.5 line-clamp-2">${escapeHtml(def.description)}</div>
              ${this.renderCompareStats(def)}
            </div>
            <div class="flex gap-1.5 pt-2 shrink-0">
              <button data-action="equip" data-id="${entry.instance_id}" class="flex-1 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shadow">Mặc</button>
              <button data-action="sell" data-id="${entry.instance_id}" class="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] shadow">Bán (+${def.sell_value}🪙)</button>
            </div>
          </div>
        `;
      }
    }

    // 2. Selected Equipped Slot Item -> Show [Tháo] button
    if (sel?.kind === "equipped") {
      const eq = snap.player.equipment[sel.slot];
      const def = eq ? this.itemMap.get(eq.item_id) : null;
      if (eq && def) {
        const st = RARITY_STYLES[def.rarity];
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-xs truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-900 text-emerald-300">Đang mặc</span>
              </div>
              <div class="text-[10px] text-slate-400 mt-0.5 line-clamp-2">${escapeHtml(def.description)}</div>
              <div class="grid grid-cols-2 gap-1 text-[10px] mt-1.5 p-1.5 rounded bg-slate-900/70 border border-rpg-border/60">
                <div>ATK: <b class="text-amber-300">+${def.atk_bonus}</b></div>
                <div>DEF: <b class="text-sky-300">+${def.def_bonus}</b></div>
                <div>HP: <b class="text-rose-300">+${def.hp_bonus}</b></div>
                <div>CRIT: <b class="text-emerald-300">+${(def.crit_rate_bonus * 100).toFixed(0)}%</b></div>
              </div>
            </div>
            <div class="flex gap-1.5 pt-2 shrink-0">
              <button data-action="unequip" data-slot="${sel.slot}" class="flex-1 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] shadow">Tháo trang bị</button>
            </div>
          </div>
        `;
      }
    }

    // 3. Selected Shop Item -> Show stat compare + [Mua ngay]
    if (sel?.kind === "shop") {
      const def = this.itemMap.get(sel.itemId);
      if (def) {
        const st = RARITY_STYLES[def.rarity];
        const canAfford = snap.player.gold >= def.buy_value;
        return `
          <div class="flex flex-col h-full justify-between">
            <div class="min-h-0">
              <div class="flex items-center justify-between gap-1">
                <span class="font-bold text-xs truncate ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold ${st.badge}">${st.label}</span>
              </div>
              <div class="text-[10px] text-slate-400 mt-0.5 line-clamp-2">${escapeHtml(def.description)}</div>
              ${this.renderCompareStats(def)}
            </div>
            <div class="pt-2 shrink-0">
              <button data-action="buy" data-id="${def.id}" ${canAfford ? "" : "disabled"} class="w-full py-1.5 rounded font-bold text-[11px] ${
                canAfford
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                  : "bg-slate-800 text-slate-500 cursor-not-allowed"
              }">${canAfford ? `Mua ngay (${def.buy_value} 🪙)` : `Thiếu ${def.buy_value - snap.player.gold} 🪙`}</button>
            </div>
          </div>
        `;
      }
    }

    // 4. Selected Skill -> Show details + [Lắp / Gỡ] or [Tung Chiêu Cuối]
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
                <span class="font-bold text-xs truncate ${sk.is_ultimate ? "text-amber-300" : "text-sky-300"}">${escapeHtml(sk.name)}</span>
                <span class="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                  sk.is_ultimate ? "bg-amber-950 text-amber-300" : "bg-sky-950 text-sky-300"
                }">${sk.is_ultimate ? "Chiêu Cuối" : "Chiêu Thường"}</span>
              </div>
              <p class="text-[10px] text-slate-300 mt-1 leading-relaxed">${escapeHtml(sk.description)}</p>
              <div class="grid grid-cols-2 gap-1 text-[10px] mt-1.5 p-1.5 rounded bg-slate-900/70 border border-rpg-border/60">
                <div>Sát thương: <b class="text-amber-300">${(sk.damage_mult * 100).toFixed(0)}% ATK</b></div>
                <div>Hồi chiêu: <b class="text-sky-300">${sk.is_ultimate ? "100% Nộ" : `${(sk.cooldown_ms / 1000).toFixed(1)}s`}</b></div>
                <div>Phạm vi: <b class="text-emerald-300">${sk.aoe_radius >= 5000 ? "Toàn màn" : `${Math.round(sk.aoe_radius)}px`}</b></div>
                <div>Số hit: <b class="text-purple-300">${sk.hits}x</b></div>
              </div>
            </div>
            <div class="flex gap-1.5 pt-2 shrink-0">
              ${
                sk.is_ultimate
                  ? `<button data-action="cast-ult" ${snap.player.rage >= 100 ? "" : "disabled"} class="flex-1 py-1.5 rounded font-bold text-[11px] ${
                      snap.player.rage >= 100
                        ? "bg-amber-400 hover:bg-amber-300 text-slate-950"
                        : "bg-slate-800 text-slate-400 cursor-not-allowed"
                    }">${snap.player.rage >= 100 ? "⚡ Tung Chiêu Cuối!" : `Đang tích Nộ (${Math.round(snap.player.rage)}%)`}</button>`
                  : `<button data-action="toggle-skill-equip" data-id="${sk.id}" class="flex-1 py-1.5 rounded font-bold text-[11px] ${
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

    // Default helpful hint
    const cls = this.catalog?.classes.find((c) => c.id === snap.player.class_id);
    return `
      <div class="flex flex-col h-full justify-center text-center px-2 space-y-1.5">
        <div class="text-xs font-bold text-amber-300">${escapeHtml(cls?.name ?? "Hiệp Sĩ")} — ${escapeHtml(cls?.title ?? "")}</div>
        <div class="text-[10px] text-slate-400">${escapeHtml(cls?.description ?? "")}</div>
        <div class="text-[10px] text-sky-300 pt-1">Chọn vật phẩm ở <b>Túi Đồ</b> hoặc <b>Trang bị</b> để Mặc / Tháo / Bán, hoặc bấm <b>Kỹ Năng</b> để tùy biến chiêu thức.</div>
      </div>
    `;
  }
}
