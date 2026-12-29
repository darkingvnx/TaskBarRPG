import type {
  AffixKind,
  BalanceConfig,
  ClassId,
  ElementType,
  EquipSlot,
  GemKind,
  ItemAffix,
  ItemRarity,
  MythicPassive,
  WeaponPassive,
  WeaponType,
} from "../types";

export const POPUP_WIDTH = 980;
export const POPUP_HEIGHT = 500;
export const POPUP_MIN_WIDTH = 720;
export const POPUP_MIN_HEIGHT = 340;
export const POPUP_MAX_WIDTH = 1360;
export const POPUP_MAX_HEIGHT = 760;

export const PANEL_HOTKEY_PRESETS = [
  "Alt+Shift+R",
  "Ctrl+Shift+R",
  "Alt+Shift+G",
  "Ctrl+Alt+G",
  "F8",
  "F11",
];

export const GEM_META: Record<
  GemKind,
  { icon: string; name: string; short: string; color: string; effect: string }
> = {
  ruby: {
    icon: "🔴",
    name: "Hồng Ngọc",
    short: "Ruby",
    color: "text-red-300 border-red-500/60 bg-red-950/70",
    effect: "+ATK & +Sát thương Lửa",
  },
  sapphire: {
    icon: "🔵",
    name: "Lam Ngọc",
    short: "Sapphire",
    color: "text-sky-300 border-sky-500/60 bg-sky-950/70",
    effect: "+Giảm hồi chiêu & Làm chậm Băng",
  },
  topaz: {
    icon: "🟡",
    name: "Hoàng Ngọc",
    short: "Topaz",
    color: "text-yellow-300 border-yellow-500/60 bg-yellow-950/70",
    effect: "+Sét lan & +Magic Find",
  },
  emerald: {
    icon: "🟢",
    name: "Lục Ngọc",
    short: "Emerald",
    color: "text-emerald-300 border-emerald-500/60 bg-emerald-950/70",
    effect: "+Tốc đánh & Độc theo thời gian",
  },
  amethyst: {
    icon: "🟣",
    name: "Tử Ngọc",
    short: "Amethyst",
    color: "text-purple-300 border-purple-500/60 bg-purple-950/70",
    effect: "+Hút máu & Kháng Chí Mạng PvP",
  },
};

export const BOSS_KEY_PRESETS = [
  "Ctrl+Alt+H",
  "Ctrl+Shift+H",
  "Alt+Shift+H",
  "Ctrl+Alt+B",
  "F9",
  "F10",
];

export const ALL_WEAPON_TYPES: WeaponType[] = [
  "sword",
  "greatsword",
  "spear",
  "longbow",
  "crossbow",
  "twin_bow",
  "staff",
  "wand",
  "grimoire",
  "dagger",
  "twin_blades",
  "katana",
  "scepter",
  "spirit_bell",
  "ancient_tome",
];

export const ELEMENT_META: Record<
  ElementType,
  { icon: string; label: string; badge: string; counters: string }
> = {
  physical: {
    icon: "⚔",
    label: "Vật Lý",
    badge: "bg-slate-800 border-slate-400/50 text-slate-200",
    counters: "Khắc Bóng Tối (+25%)",
  },
  fire: {
    icon: "🔥",
    label: "Lửa",
    badge: "bg-orange-950/90 border-orange-400/60 text-orange-300",
    counters: "Khắc Băng (+25%)",
  },
  ice: {
    icon: "❄",
    label: "Băng",
    badge: "bg-sky-950/90 border-sky-400/60 text-sky-300",
    counters: "Khắc Sét (+25%)",
  },
  lightning: {
    icon: "⚡",
    label: "Sét",
    badge: "bg-yellow-950/90 border-yellow-400/60 text-yellow-300",
    counters: "Khắc Độc (+25%)",
  },
  poison: {
    icon: "☠",
    label: "Độc",
    badge: "bg-emerald-950/90 border-emerald-400/60 text-emerald-300",
    counters: "Khắc Vật Lý (+25%)",
  },
  shadow: {
    icon: "🌑",
    label: "Bóng Tối",
    badge: "bg-purple-950/90 border-purple-400/60 text-purple-300",
    counters: "Khắc Lửa (+25%)",
  },
};

export function renderElementBadge(el?: ElementType | null, compact = false): string {
  const key: ElementType = el && ELEMENT_META[el] ? el : "physical";
  const m = ELEMENT_META[key];
  return `<span title="${m.label} — ${m.counters}" class="px-1 py-0.2 rounded border text-[8px] font-bold ${m.badge}">${m.icon}${compact ? "" : ` ${m.label}`}</span>`;
}

export const ALL_SLOTS: EquipSlot[] = [
  "weapon",
  "armor",
  "helmet",
  "boots",
  "ring",
  "amulet",
  "relic",
];

export const RARITY_STYLES: Record<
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
    label: "Huyền Thoại",
  },
  mythic: {
    border: "border-red-500 ring-1 ring-red-500/50",
    text: "text-red-400",
    badge: "bg-red-950 text-red-300 border border-red-500/60",
    label: "Thần Thoại",
  },
};

export const SLOT_LABELS: Record<EquipSlot, string> = {
  weapon: "Vũ khí",
  armor: "Áo giáp",
  helmet: "Mũ",
  boots: "Giày",
  ring: "Nhẫn",
  amulet: "Dây chuyền",
  relic: "Cổ Vật PvP",
};

export const SLOT_ICONS: Record<EquipSlot, string> = {
  weapon: "⚔",
  armor: "🛡",
  helmet: "🪖",
  boots: "🥾",
  ring: "💍",
  amulet: "📿",
  relic: "🔱",
};

export const MYTHIC_PASSIVE_LABELS: Record<MythicPassive, string> = {
  undying_will: "🔥 Ý Chí Bất Tử: Sống sót 1 HP trong 2.5s (CD 60s)",
  crit_ult_cdr: "⚡ Bạo Kích Tụ Nộ: Mỗi Crit giảm 1s hồi Chiêu cuối",
  pvp_thorns: "🛡 Phản Chấn Thần Thoại: Phản 30% DMG trong PvP (15% PvE)",
  executioner: "☠ Kết Liễu: +35% sát thương lên mục tiêu < 35% HP",
  astral_echo: "✨ Vọng Âm Tinh Tú: 25% vọng lại kỹ năng gây 50% DMG",
  soul_harvest: "💀 Thu Hoạch Linh Hồn: Hạ quái hồi 8% HP & +15 Nộ",
};

export const DUNGEON_TIER_INFO: {
  tier: number;
  roman: string;
  reqLabel: string;
  scaleLabel: string;
  dropLabel: string;
  color: string;
}[] = [
  {
    tier: 1,
    roman: "I",
    reqLabel: "Lv.20+",
    scaleLabel: "HP ×2.5 • ATK ×1.8",
    dropLabel: "🟠1.5% Huyền Thoại",
    color: "border-emerald-500/60 text-emerald-300",
  },
  {
    tier: 2,
    roman: "II",
    reqLabel: "Lv.35+",
    scaleLabel: "HP ×5 • ATK ×2.8",
    dropLabel: "🟠3.5% Huyền Thoại",
    color: "border-sky-500/60 text-sky-300",
  },
  {
    tier: 3,
    roman: "III",
    reqLabel: "Lv.50+ (R1 hoặc Epic+10)",
    scaleLabel: "HP ×10 • ATK ×4.5",
    dropLabel: "🟠7% Huyền Thoại",
    color: "border-purple-500/60 text-purple-300",
  },
  {
    tier: 4,
    roman: "IV",
    reqLabel: "Lv.65+ • R1+",
    scaleLabel: "HP ×22 • ATK ×7.5 • 2 Nội tại",
    dropLabel: "🟠12% • 🔴0.15% Thần Thoại • 1-2🔮",
    color: "border-amber-500/70 text-amber-300",
  },
  {
    tier: 5,
    roman: "V",
    reqLabel: "ĐỊA NGỤC • R2+",
    scaleLabel: "HP ×50 • ATK ×12 • Boss 3 Phase",
    dropLabel: "🟠20% • 🔴0.5% Thần Thoại • 3-5🔮",
    color: "border-red-500/80 text-red-400",
  },
];

export const WEAPON_LABELS: Record<WeaponType, string> = {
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

export const WEAPON_OWNER_CLASS: Record<WeaponType, ClassId> = {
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

export const PASSIVE_LABELS: Record<WeaponPassive, string> = {
  frost_strike: "❄ Băng Kích (Làm chậm 30%)",
  venom_edge: "☠ Lưỡi Độc (Độc theo thời gian)",
  chain_lightning: "⚡ Sét Lan (Lan 45% DMG quái bên)",
  blood_crit: "🩸 Huyết Bạo (Crit hồi 4% HP)",
  armor_break: "🛡 Phá Giáp (-25% Giáp quái)",
  bleed_slash: "🔪 Huyết Trảm (Chảy máu cộng dồn)",
};

export const SET_LABELS: Record<string, string> = {
  warlord: "Bộ Chiến Thần",
  shadow: "Bộ Sát Ảnh",
  fortune: "Bộ Hoàng Kim",
};

export const AFFIX_LABELS: Record<AffixKind, string> = {
  lifesteal: "Hút máu",
  attack_speed: "Tốc đánh",
  gold_find: "Vàng rơi",
  crit_rate: "Chí mạng",
  cooldown_reduction: "Giảm hồi chiêu",
  magic_find: "Magic Find",
};

export const TIER_ROMAN = ["", "I", "II", "III", "IV", "V"];

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatExactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString("en-US");
}

/**
 * Formats large RPG numbers compactly (`1.2K`, `3.45M`, `5.67B`, `8.9T`)
 * while callers pair it with `title="${formatExactNumber(n)}"` for exact inspection.
 */
export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs < 1_000) return `${sign}${Math.round(abs)}`;
  if (abs < 1_000_000) {
    const v = abs / 1_000;
    return `${sign}${v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")}K`;
  }
  if (abs < 1_000_000_000) {
    const v = abs / 1_000_000;
    return `${sign}${v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")}M`;
  }
  if (abs < 1_000_000_000_000) {
    const v = abs / 1_000_000_000;
    return `${sign}${v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 1 : 2).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")}B`;
  }
  const v = abs / 1_000_000_000_000;
  return `${sign}${v.toFixed(2).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1")}T`;
}

export function formatTimeMMSS(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatDiff(diff: number, suffix = ""): string {
  if (Math.abs(diff) < 0.0001) return "";
  const sign = diff > 0 ? "+" : "";
  const cls = diff > 0 ? "text-emerald-400" : "text-rose-400";
  const val = Number.isInteger(diff) ? `${diff}` : diff.toFixed(1);
  return `<span class="${cls} ml-0.5 font-bold">(${sign}${val}${suffix})</span>`;
}

export function formatAffix(af: ItemAffix): string {
  const label = AFFIX_LABELS[af.kind] ?? af.kind;
  return `+${(af.value * 100).toFixed(1)}% ${label}`;
}

export function phaseBadge(phaseId: string): { icon: string; cls: string } {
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

/** Data-driven enhance rate & pity helper sourced from `GameCatalog.balance` */
export function enhanceRatePct(
  nextLevel: number,
  pityStacks = 0,
  balance?: BalanceConfig
): number {
  if (nextLevel <= 10) return 100;
  const rates = balance?.enhance.rates_above_10 ?? [0.8, 0.65, 0.5, 0.38, 0.28];
  const idx = Math.max(0, nextLevel - 11);
  const base = rates[idx] ?? rates[rates.length - 1] ?? 0.28;
  const pityBonus = pityStacks * (balance?.enhance.pity_bonus_per_fail ?? 0.12);
  return Math.round(Math.min(1, base + pityBonus) * 100);
}

export function skillUpgradeGoldCost(curLv: number, balance?: BalanceConfig): number {
  const base = balance?.upgrades.skill_base_gold ?? 160;
  const growth = balance?.upgrades.skill_gold_growth ?? 1.9;
  return Math.round(base * Math.pow(growth, Math.max(1, curLv) - 1));
}

export function talentUpgradeGoldCost(curRank: number, balance?: BalanceConfig): number {
  const base = balance?.upgrades.talent_base_gold ?? 110;
  const growth = balance?.upgrades.talent_gold_growth ?? 1.38;
  return Math.round(base * Math.pow(growth, curRank));
}
