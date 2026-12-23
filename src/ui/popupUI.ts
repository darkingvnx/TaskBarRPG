import type {
  EquipSlot,
  GameCatalog,
  GameSnapshot,
  HitRect,
  InventoryItem,
  ItemDef,
  ItemRarity,
  ZoneDef,
} from "../types";

export type PopupTab = "stats" | "inventory" | "shop" | "zones";

export interface PopupCallbacks {
  onClose: () => void;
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

const POPUP_WIDTH = 430;
const POPUP_HEIGHT = 380;

const RARITY_STYLES: Record<
  ItemRarity,
  { border: string; text: string; badge: string; label: string }
> = {
  common: {
    border: "border-zinc-500/60",
    text: "text-zinc-200",
    badge: "bg-zinc-700 text-zinc-200",
    label: "Thường",
  },
  uncommon: {
    border: "border-emerald-500/70",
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
  return `<span class="${cls} ml-1 font-semibold">(${sign}${val}${suffix})</span>`;
}

export class PopupUI {
  private container: HTMLElement;
  private panelEl: HTMLDivElement;
  private callbacks: PopupCallbacks;

  private catalog: GameCatalog | null = null;
  private itemMap = new Map<string, ItemDef>();
  private snapshot: GameSnapshot | null = null;

  private isOpen = false;
  private activeTab: PopupTab = "stats";
  private selectedInvInstanceId: string | null = null;
  private selectedShopItemId: string | null = null;
  private toastMessage: string | null = null;
  private toastTimeout: number | null = null;

  private anchorX = 240;
  private taskbarHeight = 48;
  private viewportWidth = 1280;
  private lastRenderDigest = "";

  constructor(container: HTMLElement, callbacks: PopupCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.panelEl = document.createElement("div");
    this.panelEl.className =
      "hidden pointer-events-auto fixed z-30 flex flex-col bg-rpg-bg/95 backdrop-blur-md border-2 border-rpg-border rounded-lg text-slate-100 font-mono text-xs pixel-panel";
    this.panelEl.style.width = `${POPUP_WIDTH}px`;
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

    this.container.appendChild(this.panelEl);
  }

  get extraWindowHeight(): number {
    return POPUP_HEIGHT + 16;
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
    this.forceRender();
  }

  updateMetrics(viewportWidth: number, taskbarHeight: number): void {
    this.viewportWidth = Math.max(POPUP_WIDTH + 16, viewportWidth);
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
      this.forceRender();
    }, 2400);
    this.forceRender();
  }

  updateSnapshot(snapshot: GameSnapshot): void {
    this.snapshot = snapshot;
    if (!this.isOpen) return;

    // Avoid DOM rebuilds on pure positional ticks while scrolling/clicking
    const digest = [
      this.activeTab,
      this.selectedInvInstanceId ?? "",
      this.selectedShopItemId ?? "",
      this.toastMessage ?? "",
      snapshot.paused ? "1" : "0",
      snapshot.active_zone_id,
      snapshot.player.level,
      snapshot.player.exp,
      snapshot.player.gold,
      snapshot.player.current_hp,
      snapshot.derived_stats.max_hp,
      snapshot.derived_stats.atk,
      snapshot.derived_stats.def,
      snapshot.player.total_kills,
      snapshot.player.equipment.weapon?.instance_id ?? "",
      snapshot.player.equipment.armor?.instance_id ?? "",
      snapshot.player.equipment.ring?.instance_id ?? "",
      snapshot.player.inventory.length,
    ].join("|");

    if (digest !== this.lastRenderDigest) {
      this.lastRenderDigest = digest;
      this.render();
    }
  }

  private forceRender(): void {
    this.lastRenderDigest = "";
    if (this.isOpen) {
      this.render();
    }
  }

  private computePlannedRect(): HitRect {
    const left = Math.max(
      8,
      Math.min(this.viewportWidth - POPUP_WIDTH - 8, Math.round(this.anchorX - POPUP_WIDTH / 2))
    );
    return {
      x: left,
      y: 8,
      width: POPUP_WIDTH,
      height: POPUP_HEIGHT,
    };
  }

  private positionPanel(): void {
    const left = Math.max(
      8,
      Math.min(this.viewportWidth - POPUP_WIDTH - 8, Math.round(this.anchorX - POPUP_WIDTH / 2))
    );
    this.panelEl.style.left = `${left}px`;
    // Always sit directly ABOVE the taskbar strip so the Hero is never obscured
    this.panelEl.style.bottom = `${Math.round(this.taskbarHeight + 8)}px`;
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

  private async handleClick(e: MouseEvent): Promise<void> {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;

    const action = target.dataset.action;
    try {
      switch (action) {
        case "close":
          this.callbacks.onClose();
          break;
        case "tab": {
          const tab = target.dataset.tab as PopupTab | undefined;
          if (tab) {
            this.activeTab = tab;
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
        case "select-inv":
          this.selectedInvInstanceId = target.dataset.id ?? null;
          this.forceRender();
          break;
        case "equip":
          if (target.dataset.id) {
            await this.callbacks.onEquip(target.dataset.id);
            this.selectedInvInstanceId = null;
            this.showToast("Đã mặc trang bị!");
          }
          break;
        case "unequip": {
          const slot = target.dataset.slot as EquipSlot | undefined;
          if (slot) {
            await this.callbacks.onUnequip(slot);
            this.showToast(`Đã tháo ${SLOT_LABELS[slot]}`);
          }
          break;
        }
        case "sell":
          if (target.dataset.id) {
            await this.callbacks.onSell(target.dataset.id);
            this.selectedInvInstanceId = null;
            this.showToast("Đã bán vật phẩm!");
          }
          break;
        case "sell-common":
          await this.callbacks.onSellCommon();
          this.selectedInvInstanceId = null;
          this.showToast("Đã bán toàn bộ đồ Thường!");
          break;
        case "select-shop":
          this.selectedShopItemId = target.dataset.id ?? null;
          this.forceRender();
          break;
        case "buy":
          if (target.dataset.id) {
            await this.callbacks.onBuy(target.dataset.id);
            this.showToast("Mua thành công! Xem trong Túi đồ.");
          }
          break;
        case "select-zone":
          if (target.dataset.id) {
            await this.callbacks.onSelectZone(target.dataset.id);
            this.showToast("Đã chuyển khu vực farm!");
          }
          break;
      }
    } catch (err) {
      this.showToast(typeof err === "string" ? err : "Không thể thực hiện thao tác");
    }
  }

  private getEquippedDef(slot: EquipSlot): ItemDef | null {
    if (!this.snapshot) return null;
    const eq = this.snapshot.player.equipment[slot];
    return eq ? this.itemMap.get(eq.item_id) ?? null : null;
  }

  private render(): void {
    const snap = this.snapshot;
    if (!snap || !this.catalog) {
      this.panelEl.innerHTML = `<div class="p-4 text-center text-slate-400">Đang tải dữ liệu RPG...</div>`;
      return;
    }

    const p = snap.player;
    const activeZone = this.catalog.zones.find((z) => z.id === snap.active_zone_id);

    const tabs: { id: PopupTab; label: string }[] = [
      { id: "stats", label: "Nhân vật" },
      { id: "inventory", label: `Túi đồ (${p.inventory.length})` },
      { id: "shop", label: "Cửa hàng" },
      { id: "zones", label: "Bản đồ" },
    ];

    const tabBar = tabs
      .map((t) => {
        const active = t.id === this.activeTab;
        return `<button data-action="tab" data-tab="${t.id}" class="flex-1 py-1.5 text-[11px] font-bold transition-colors border-b-2 ${
          active
            ? "border-rpg-gold text-rpg-gold bg-rpg-card/80"
            : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-rpg-panel/60"
        }">${t.label}</button>`;
      })
      .join("");

    let bodyHtml = "";
    if (this.activeTab === "stats") {
      bodyHtml = this.renderStatsTab(snap);
    } else if (this.activeTab === "inventory") {
      bodyHtml = this.renderInventoryTab(snap);
    } else if (this.activeTab === "shop") {
      bodyHtml = this.renderShopTab(snap);
    } else {
      bodyHtml = this.renderZonesTab(snap, this.catalog.zones);
    }

    const toastHtml = this.toastMessage
      ? `<div class="absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded bg-slate-900/95 border border-rpg-gold/70 text-rpg-gold text-[11px] shadow-lg pointer-events-none whitespace-nowrap">${escapeHtml(this.toastMessage)}</div>`
      : "";

    this.panelEl.innerHTML = `
      <div class="flex items-center justify-between px-3 py-2 bg-rpg-panel border-b border-rpg-border rounded-t-md">
        <div class="flex items-center gap-2 min-w-0">
          <span class="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold text-[10px]">LV.${p.level}</span>
          <span class="font-bold text-slate-100 truncate">${escapeHtml(p.name)}</span>
          <span class="text-[10px] text-slate-400 truncate">• ${escapeHtml(activeZone?.name ?? "")}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-rpg-gold font-bold text-[11px]">🪙 ${p.gold}</span>
          <button data-action="toggle-pause" title="${snap.paused ? "Tiếp tục" : "Tạm dừng"}" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">${snap.paused ? "▶" : "⏸"}</button>
          <button data-action="save" title="Lưu ngay" class="px-1.5 py-0.5 rounded bg-rpg-card hover:bg-slate-700 border border-rpg-border text-[10px]">💾</button>
          <button data-action="close" title="Đóng" class="px-1.5 py-0.5 rounded bg-rose-950/80 hover:bg-rose-800 border border-rose-500/40 text-rose-200 font-bold text-[10px]">✕</button>
        </div>
      </div>

      <div class="flex bg-rpg-panel/60 border-b border-rpg-border">
        ${tabBar}
      </div>

      <div class="relative flex-1 overflow-y-auto p-3 rpg-scroll">
        ${bodyHtml}
      </div>
      ${toastHtml}
    `;

    this.reportBounds();
  }

  private renderStatsTab(snap: GameSnapshot): string {
    const p = snap.player;
    const st = snap.derived_stats;
    const hpPct = Math.round((p.current_hp / Math.max(1, st.max_hp)) * 100);
    const expPct = Math.round((p.exp / Math.max(1, p.exp_to_next)) * 100);

    const equipCards = (["weapon", "armor", "ring"] as EquipSlot[])
      .map((slot) => {
        const eq = p.equipment[slot];
        const def = eq ? this.itemMap.get(eq.item_id) : null;
        if (!def) {
          return `
            <div class="p-2 rounded bg-rpg-panel/70 border border-dashed border-rpg-border flex items-center justify-between">
              <div>
                <div class="text-[10px] text-slate-400">${SLOT_ICONS[slot]} ${SLOT_LABELS[slot]}</div>
                <div class="text-slate-500 italic text-[11px]">Trống</div>
              </div>
            </div>
          `;
        }
        const style = RARITY_STYLES[def.rarity];
        return `
          <div class="p-2 rounded bg-rpg-card border ${style.border} flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-[10px] text-slate-400">${SLOT_ICONS[slot]} ${SLOT_LABELS[slot]} • <span class="${style.text}">${style.label}</span></div>
              <div class="font-bold truncate ${style.text}">${escapeHtml(def.name)}</div>
              <div class="text-[10px] text-slate-300">
                ${def.atk_bonus ? `ATK +${def.atk_bonus} ` : ""}${def.def_bonus ? `DEF +${def.def_bonus} ` : ""}${def.hp_bonus ? `HP +${def.hp_bonus} ` : ""}${def.crit_rate_bonus ? `Crit +${(def.crit_rate_bonus * 100).toFixed(0)}%` : ""}
              </div>
            </div>
            <button data-action="unequip" data-slot="${slot}" class="shrink-0 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] text-slate-200">Tháo</button>
          </div>
        `;
      })
      .join("");

    return `
      <div class="space-y-3">
        <!-- Bars -->
        <div class="p-2.5 rounded bg-rpg-panel border border-rpg-border space-y-2">
          <div>
            <div class="flex justify-between text-[11px] mb-0.5">
              <span class="text-rose-300 font-bold">HP</span>
              <span>${p.current_hp} / ${st.max_hp}</span>
            </div>
            <div class="w-full h-2 rounded bg-slate-900 overflow-hidden">
              <div class="h-full bg-rpg-hp transition-all" style="width: ${hpPct}%"></div>
            </div>
          </div>
          <div>
            <div class="flex justify-between text-[11px] mb-0.5">
              <span class="text-sky-300 font-bold">EXP</span>
              <span>${p.exp} / ${p.exp_to_next} (${expPct}%)</span>
            </div>
            <div class="w-full h-2 rounded bg-slate-900 overflow-hidden">
              <div class="h-full bg-rpg-exp transition-all" style="width: ${expPct}%"></div>
            </div>
          </div>
        </div>

        <!-- Core Stats Grid -->
        <div class="grid grid-cols-2 gap-2">
          <div class="p-2 rounded bg-rpg-card border border-rpg-border flex justify-between">
            <span class="text-slate-400">⚔ ATK</span>
            <span class="font-bold text-amber-300">${st.atk} <span class="text-[10px] text-slate-400">(${p.base_atk}+${st.atk - p.base_atk})</span></span>
          </div>
          <div class="p-2 rounded bg-rpg-card border border-rpg-border flex justify-between">
            <span class="text-slate-400">🛡 DEF</span>
            <span class="font-bold text-sky-300">${st.def} <span class="text-[10px] text-slate-400">(${p.base_def}+${st.def - p.base_def})</span></span>
          </div>
          <div class="p-2 rounded bg-rpg-card border border-rpg-border flex justify-between">
            <span class="text-slate-400">💥 Crit Rate</span>
            <span class="font-bold text-rose-300">${(st.crit_rate * 100).toFixed(1)}%</span>
          </div>
          <div class="p-2 rounded bg-rpg-card border border-rpg-border flex justify-between">
            <span class="text-slate-400">☠ Đã diệt</span>
            <span class="font-bold text-emerald-300">${p.total_kills}</span>
          </div>
        </div>

        <!-- Equipment Slots -->
        <div class="space-y-1.5">
          <div class="text-[11px] font-bold text-slate-300 uppercase tracking-wider">Trang bị đang mặc</div>
          ${equipCards}
        </div>
      </div>
    `;
  }

  private renderCompareBlock(candidate: ItemDef): string {
    const equipped = this.getEquippedDef(candidate.slot);
    const dAtk = candidate.atk_bonus - (equipped?.atk_bonus ?? 0);
    const dDef = candidate.def_bonus - (equipped?.def_bonus ?? 0);
    const dHp = candidate.hp_bonus - (equipped?.hp_bonus ?? 0);
    const dCrit = (candidate.crit_rate_bonus - (equipped?.crit_rate_bonus ?? 0)) * 100;

    return `
      <div class="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] mt-1.5">
        <div>ATK: <span class="font-bold">+${candidate.atk_bonus}</span>${formatDiff(dAtk)}</div>
        <div>DEF: <span class="font-bold">+${candidate.def_bonus}</span>${formatDiff(dDef)}</div>
        <div>HP: <span class="font-bold">+${candidate.hp_bonus}</span>${formatDiff(dHp)}</div>
        <div>Crit: <span class="font-bold">+${(candidate.crit_rate_bonus * 100).toFixed(0)}%</span>${formatDiff(dCrit, "%")}</div>
      </div>
      <div class="text-[10px] text-slate-400 mt-1">
        So với đang mặc: <span class="text-slate-200">${equipped ? escapeHtml(equipped.name) : "Trống"}</span>
      </div>
    `;
  }

  private renderInventoryTab(snap: GameSnapshot): string {
    const inv = snap.player.inventory;
    let selectedEntry: InventoryItem | undefined = inv.find(
      (i) => i.instance_id === this.selectedInvInstanceId
    );
    if (!selectedEntry && inv.length > 0) {
      selectedEntry = inv[0];
      this.selectedInvInstanceId = selectedEntry.instance_id;
    }

    const selectedDef = selectedEntry ? this.itemMap.get(selectedEntry.item_id) ?? null : null;

    const listHtml =
      inv.length === 0
        ? `<div class="p-6 text-center text-slate-400 bg-rpg-panel/60 rounded border border-rpg-border">
             Túi đồ đang trống.<br/><span class="text-[10px]">Tiêu diệt quái trên Taskbar hoặc mở Cửa hàng để kiếm trang bị!</span>
           </div>`
        : `<div class="grid grid-cols-2 gap-1.5 max-h-[145px] overflow-y-auto pr-1 rpg-scroll">
            ${inv
              .map((entry) => {
                const def = this.itemMap.get(entry.item_id);
                if (!def) return "";
                const st = RARITY_STYLES[def.rarity];
                const active = entry.instance_id === selectedEntry?.instance_id;
                return `
                  <button data-action="select-inv" data-id="${entry.instance_id}" class="text-left p-2 rounded border transition-colors ${st.border} ${
                    active ? "bg-slate-700/80 ring-1 ring-rpg-gold" : "bg-rpg-card hover:bg-slate-800"
                  }">
                    <div class="flex items-center justify-between gap-1">
                      <span class="truncate font-bold text-[11px] ${st.text}">${SLOT_ICONS[def.slot]} ${escapeHtml(def.name)}</span>
                    </div>
                    <div class="text-[10px] text-slate-400 flex justify-between mt-0.5">
                      <span>${SLOT_LABELS[def.slot]}</span>
                      <span class="text-amber-300">🪙${def.sell_value}</span>
                    </div>
                  </button>
                `;
              })
              .join("")}
          </div>`;

    const detailHtml =
      selectedEntry && selectedDef
        ? (() => {
            const st = RARITY_STYLES[selectedDef.rarity];
            return `
              <div class="p-2.5 rounded bg-rpg-panel border ${st.border} mt-2">
                <div class="flex items-center justify-between gap-2">
                  <div class="font-bold ${st.text}">${escapeHtml(selectedDef.name)}</div>
                  <span class="px-1.5 py-0.5 rounded text-[10px] ${st.badge}">${st.label}</span>
                </div>
                <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(selectedDef.description)}</div>
                ${this.renderCompareBlock(selectedDef)}
                <div class="flex gap-2 mt-2.5">
                  <button data-action="equip" data-id="${selectedEntry.instance_id}" class="flex-1 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]">Mặc trang bị</button>
                  <button data-action="sell" data-id="${selectedEntry.instance_id}" class="px-3 py-1.5 rounded bg-amber-600/80 hover:bg-amber-500 text-white font-bold text-[11px]">Bán (+${selectedDef.sell_value}🪙)</button>
                </div>
              </div>
            `;
          })()
        : "";

    return `
      <div>
        <div class="flex items-center justify-between mb-2">
          <span class="text-[11px] text-slate-400">Sức chứa: ${inv.length} / 48</span>
          <button data-action="sell-common" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] text-amber-300">Bán nhanh đồ Thường</button>
        </div>
        ${listHtml}
        ${detailHtml}
      </div>
    `;
  }

  private renderShopTab(snap: GameSnapshot): string {
    const shopItems = (this.catalog?.items ?? []).filter((i) => i.in_shop);
    let selected = shopItems.find((i) => i.id === this.selectedShopItemId);
    if (!selected && shopItems.length > 0) {
      selected = shopItems[0];
      this.selectedShopItemId = selected.id;
    }

    const listHtml = shopItems
      .map((item) => {
        const st = RARITY_STYLES[item.rarity];
        const active = item.id === selected?.id;
        const canAfford = snap.player.gold >= item.buy_value;
        return `
          <button data-action="select-shop" data-id="${item.id}" class="text-left p-2 rounded border transition-colors ${st.border} ${
            active ? "bg-slate-700/80 ring-1 ring-rpg-gold" : "bg-rpg-card hover:bg-slate-800"
          }">
            <div class="font-bold text-[11px] truncate ${st.text}">${SLOT_ICONS[item.slot]} ${escapeHtml(item.name)}</div>
            <div class="flex justify-between text-[10px] mt-0.5">
              <span class="text-slate-400">${SLOT_LABELS[item.slot]}</span>
              <span class="${canAfford ? "text-rpg-gold" : "text-rose-400"} font-bold">🪙${item.buy_value}</span>
            </div>
          </button>
        `;
      })
      .join("");

    const detailHtml = selected
      ? (() => {
          const st = RARITY_STYLES[selected.rarity];
          const canAfford = snap.player.gold >= selected.buy_value;
          return `
            <div class="p-2.5 rounded bg-rpg-panel border ${st.border} mt-2">
              <div class="flex items-center justify-between">
                <div class="font-bold ${st.text}">${escapeHtml(selected.name)}</div>
                <span class="px-1.5 py-0.5 rounded text-[10px] ${st.badge}">${st.label}</span>
              </div>
              <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(selected.description)}</div>
              ${this.renderCompareBlock(selected)}
              <button data-action="buy" data-id="${selected.id}" ${canAfford ? "" : "disabled"} class="w-full mt-2.5 py-1.5 rounded font-bold text-[11px] ${
                canAfford
                  ? "bg-amber-500 hover:bg-amber-400 text-slate-950"
                  : "bg-slate-800 text-slate-500 cursor-not-allowed"
              }">${canAfford ? `Mua ngay (${selected.buy_value} Vàng)` : `Thiếu ${selected.buy_value - snap.player.gold} Vàng`}</button>
            </div>
          `;
        })()
      : "";

    return `
      <div>
        <div class="grid grid-cols-2 gap-1.5 max-h-[155px] overflow-y-auto pr-1 rpg-scroll">
          ${listHtml}
        </div>
        ${detailHtml}
      </div>
    `;
  }

  private renderZonesTab(snap: GameSnapshot, zones: ZoneDef[]): string {
    return `
      <div class="space-y-2.5">
        ${zones
          .map((zone) => {
            const isCurrent = zone.id === snap.active_zone_id;
            const unlocked = snap.player.level >= zone.min_level;
            return `
              <div class="p-2.5 rounded bg-rpg-card border ${
                isCurrent ? "border-rpg-gold ring-1 ring-rpg-gold/40" : "border-rpg-border"
              }">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background: ${zone.accent_color}"></span>
                    <span class="font-bold text-slate-100">${escapeHtml(zone.name)}</span>
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">Lv.${zone.recommended_level}+</span>
                  </div>
                  ${
                    isCurrent
                      ? `<span class="text-[10px] font-bold text-rpg-gold">ĐANG FARM</span>`
                      : `<button data-action="select-zone" data-id="${zone.id}" ${unlocked ? "" : "disabled"} class="px-2.5 py-1 rounded text-[10px] font-bold ${
                          unlocked
                            ? "bg-sky-600 hover:bg-sky-500 text-white"
                            : "bg-slate-800 text-slate-500 cursor-not-allowed"
                        }">${unlocked ? "Di chuyển" : `Khóa (Lv.${zone.min_level})`}</button>`
                  }
                </div>
                <p class="text-[10px] text-slate-400 mt-1">${escapeHtml(zone.description)}</p>
                <div class="flex gap-3 text-[10px] text-slate-300 mt-1.5">
                  <span>🪙 Vàng x${zone.gold_multiplier.toFixed(1)}</span>
                  <span>✨ EXP x${zone.exp_multiplier.toFixed(1)}</span>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }
}
