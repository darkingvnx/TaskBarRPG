import { Texture } from "pixi.js";
import type { ClassId } from "../types";

export interface ClassAnimSet {
  idle: Texture[];
  run: Texture[];
  attack: Texture[];
}

export interface SpriteBank {
  heroes: Record<ClassId, ClassAnimSet>;
  summons: Record<string, Texture[]>;
  monsters: Record<string, Texture[]>;
  items: Record<string, Texture>;
}

const CELL = 48;

function createCanvas(w = CELL, h = CELL): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function toNearest(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = "nearest";
  return tex;
}

interface ClassPalette {
  outline: string;
  armorHi: string;
  armorMid: string;
  armorDk: string;
  capeHi: string;
  capeDk: string;
  trim: string;
  eye: string;
  skin: string;
}

const CLASS_PALETTES: Record<ClassId, ClassPalette> = {
  knight: {
    outline: "#131624",
    armorHi: "#e2e8f0",
    armorMid: "#94a3b8",
    armorDk: "#475569",
    capeHi: "#e11d48",
    capeDk: "#9f1239",
    trim: "#facc15",
    eye: "#38bdf8",
    skin: "#fbd3b0",
  },
  archer: {
    outline: "#111c16",
    armorHi: "#4ade80",
    armorMid: "#15803d",
    armorDk: "#14532d",
    capeHi: "#166534",
    capeDk: "#052e16",
    trim: "#d97706",
    eye: "#fde047",
    skin: "#fcd7b6",
  },
  mage: {
    outline: "#10162d",
    armorHi: "#60a5fa",
    armorMid: "#2563eb",
    armorDk: "#1e3a8a",
    capeHi: "#4f46e5",
    capeDk: "#312e81",
    trim: "#fbbf24",
    eye: "#67e8f9",
    skin: "#fde2c8",
  },
  assassin: {
    outline: "#0f0d1a",
    armorHi: "#4c1d95",
    armorMid: "#2e1065",
    armorDk: "#1e1b4b",
    capeHi: "#dc2626",
    capeDk: "#7f1d1d",
    trim: "#c084fc",
    eye: "#f43f5e",
    skin: "#e2c8b0",
  },
  summoner: {
    outline: "#0d1b20",
    armorHi: "#5eead4",
    armorMid: "#0d9488",
    armorDk: "#115e59",
    capeHi: "#7c3aed",
    capeDk: "#4c1d95",
    trim: "#facc15",
    eye: "#2dd4bf",
    skin: "#f8dfc6",
  },
};

function paintHeroCanvas(
  classId: ClassId,
  anim: "idle" | "run" | "attack",
  frame: number
): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(48, 48);
  const p = CLASS_PALETTES[classId];

  let bob = 0;
  let legL = 0;
  let legR = 0;
  let capeFlow = 0;

  if (anim === "idle") {
    bob = frame === 1 || frame === 2 ? 1 : 0;
    capeFlow = frame >= 2 ? 2 : 0;
  } else if (anim === "run") {
    bob = frame === 1 || frame === 3 ? -1 : 0;
    legL = [-3, 1, 3, -1][frame];
    legR = [3, -1, -3, 1][frame];
    capeFlow = [2, 4, 3, 2][frame];
  } else {
    bob = frame === 1 || frame === 2 ? 1 : 0;
    capeFlow = frame === 1 || frame === 2 ? 4 : 1;
  }

  const by = 11 + bob;

  // Flowing cloak / scarf / cape behind character
  px(ctx, 11 - capeFlow, by + 13, 8 + capeFlow, 15, p.outline);
  px(ctx, 12 - capeFlow, by + 14, 7 + capeFlow, 13, p.capeHi);
  px(ctx, 12 - capeFlow, by + 22, 6 + capeFlow, 5, p.capeDk);
  if (classId === "assassin") {
    // Extra trailing crimson ninja scarf ribbon
    px(ctx, 7 - capeFlow, by + 11, 8 + capeFlow, 3, p.capeHi);
  }
  if (classId === "archer") {
    // Quiver with feathered arrows on back
    px(ctx, 13, by + 10, 4, 11, "#78350f");
    px(ctx, 13, by + 7, 2, 3, "#f8fafc");
    px(ctx, 15, by + 8, 2, 2, "#ef4444");
  }

  // Boots / Legs
  px(ctx, 17 + legL, 36, 5, 9, p.outline);
  px(ctx, 18 + legL, 37, 3, 7, p.armorDk);
  px(ctx, 18 + legL, 42, 4, 2, p.trim);
  px(ctx, 24 + legR, 36, 5, 9, p.outline);
  px(ctx, 25 + legR, 37, 3, 7, p.armorMid);
  px(ctx, 25 + legR, 42, 4, 2, p.trim);

  // Detailed Torso / Robe / Chestplate
  px(ctx, 16, by + 13, 15, 14, p.outline);
  px(ctx, 17, by + 14, 13, 12, p.armorMid);
  px(ctx, 18, by + 14, 6, 10, p.armorHi);
  px(ctx, 25, by + 15, 5, 10, p.armorDk);
  // Shoulder pauldrons
  px(ctx, 14, by + 13, 5, 5, p.outline);
  px(ctx, 15, by + 14, 3, 3, p.armorHi);
  px(ctx, 28, by + 13, 5, 5, p.outline);
  px(ctx, 29, by + 14, 3, 3, p.armorHi);
  // Belt / sash + gold buckle
  px(ctx, 17, by + 22, 13, 2, p.trim);
  px(ctx, 22, by + 21, 3, 4, p.outline);
  px(ctx, 23, by + 22, 1, 2, "#fef08a");

  // Head / Helmet / Hood / Wizard Hat
  px(ctx, 16, by + 1, 15, 13, p.outline);
  px(ctx, 17, by + 2, 13, 11, p.armorMid);
  px(ctx, 17, by + 2, 7, 4, p.armorHi);

  if (classId === "knight") {
    // Tall crimson knight plume
    px(ctx, 18, by - 5, 8, 5, p.capeHi);
    px(ctx, 15, by - 3, 5, 4, p.capeDk);
    // Steel visor + glowing eyes
    px(ctx, 20, by + 6, 9, 4, "#0f172a");
    px(ctx, 22, by + 7, 2, 2, p.eye);
    px(ctx, 26, by + 7, 2, 2, p.eye);
    px(ctx, 21, by + 11, 7, 1, p.trim);
  } else if (classId === "archer") {
    // Ranger hood + gold feather + face
    px(ctx, 14, by, 17, 5, p.armorDk);
    px(ctx, 15, by - 4, 4, 4, "#fde047");
    px(ctx, 20, by + 5, 9, 7, p.skin);
    px(ctx, 22, by + 7, 2, 2, p.outline);
    px(ctx, 26, by + 7, 2, 2, p.outline);
    px(ctx, 22, by + 7, 1, 1, p.eye);
    px(ctx, 26, by + 7, 1, 1, p.eye);
  } else if (classId === "mage") {
    // Pointed wizard hat with brim & golden star band
    px(ctx, 12, by + 2, 23, 3, p.armorDk);
    px(ctx, 15, by - 4, 15, 6, p.armorMid);
    px(ctx, 18, by - 8, 9, 4, p.armorHi);
    px(ctx, 15, by, 15, 2, p.trim);
    // Face under hat
    px(ctx, 19, by + 6, 10, 6, p.skin);
    px(ctx, 21, by + 8, 2, 2, p.eye);
    px(ctx, 26, by + 8, 2, 2, p.eye);
  } else if (classId === "assassin") {
    // Dark hood + face mask + glowing crimson eyes
    px(ctx, 15, by - 1, 17, 6, p.armorDk);
    px(ctx, 19, by + 6, 10, 3, p.skin);
    px(ctx, 18, by + 9, 12, 4, p.capeDk);
    px(ctx, 21, by + 7, 2, 2, p.eye);
    px(ctx, 26, by + 7, 2, 2, p.eye);
  } else {
    // Summoner horned mystic crown & hood
    px(ctx, 14, by - 2, 4, 5, p.trim);
    px(ctx, 29, by - 2, 4, 5, p.trim);
    px(ctx, 16, by, 15, 5, p.capeHi);
    px(ctx, 19, by + 6, 10, 6, p.skin);
    px(ctx, 21, by + 8, 2, 2, p.eye);
    px(ctx, 26, by + 8, 2, 2, p.eye);
  }

  // Class Signature Weapons & Attack Poses
  if (classId === "knight") {
    // Kite shield on off-hand
    px(ctx, 15, by + 16, 7, 9, p.outline);
    px(ctx, 16, by + 17, 5, 7, p.armorHi);
    px(ctx, 18, by + 18, 1, 5, p.trim);
    px(ctx, 17, by + 20, 3, 1, p.trim);
    if (anim === "attack" && frame === 1) {
      px(ctx, 30, by + 15, 16, 5, p.outline);
      px(ctx, 31, by + 16, 14, 3, "#f8fafc");
      px(ctx, 28, by + 14, 4, 7, p.trim);
      px(ctx, 38, by + 5, 7, 24, "rgba(250, 204, 21, 0.75)");
    } else if (anim === "attack" && frame === 0) {
      px(ctx, 27, by - 4, 5, 19, p.outline);
      px(ctx, 28, by - 3, 3, 17, "#f8fafc");
      px(ctx, 26, by + 12, 7, 3, p.trim);
    } else {
      const sy = by + 7 + (frame % 2);
      px(ctx, 31, sy, 5, 15, p.outline);
      px(ctx, 32, sy + 1, 3, 13, "#f8fafc");
      px(ctx, 29, sy + 11, 8, 3, p.trim);
    }
  } else if (classId === "archer") {
    // Curved longbow + drawn arrow
    const pull = anim === "attack" && frame === 1 ? 3 : 0;
    px(ctx, 32, by + 6, 3, 20, "#92400e");
    px(ctx, 34, by + 9, 3, 14, "#b45309");
    px(ctx, 30 - pull, by + 7, 2, 18, "#e2e8f0");
    if (anim === "attack" && (frame === 1 || frame === 2)) {
      px(ctx, 28 - pull, by + 15, 17, 2, "#fef08a");
      px(ctx, 43 - pull, by + 14, 4, 4, "#38bdf8");
    }
  } else if (classId === "mage") {
    // Arcane crystal staff
    const lift = anim === "attack" && frame >= 1 ? -4 : 0;
    px(ctx, 32, by + 6 + lift, 3, 25, "#78350f");
    px(ctx, 30, by + 1 + lift, 7, 7, p.outline);
    px(ctx, 31, by + 2 + lift, 5, 5, "#38bdf8");
    px(ctx, 32, by + 3 + lift, 3, 3, "#e0f2fe");
    if (anim === "attack" && frame === 1) {
      px(ctx, 38, by + 1 + lift, 8, 8, "rgba(56, 189, 248, 0.7)");
      px(ctx, 40, by + 3 + lift, 4, 4, "#ffffff");
    }
  } else if (classId === "assassin") {
    // Twin glowing daggers
    if (anim === "attack" && frame === 1) {
      px(ctx, 31, by + 13, 14, 3, "#e879f9");
      px(ctx, 30, by + 19, 13, 3, "#f43f5e");
      px(ctx, 37, by + 9, 8, 16, "rgba(192, 132, 252, 0.55)");
    } else {
      px(ctx, 30, by + 15, 9, 3, p.outline);
      px(ctx, 31, by + 16, 7, 1, "#e879f9");
      px(ctx, 12, by + 17, 7, 3, p.outline);
      px(ctx, 13, by + 18, 5, 1, "#f43f5e");
    }
  } else {
    // Summoner floating grimoire + glowing teal spirit orb
    const orbY = by + 7 + (frame % 2 === 0 ? -1 : 1);
    px(ctx, 31, by + 12, 3, 20, "#4c1d95");
    px(ctx, 30, orbY, 7, 7, "#0f766e");
    px(ctx, 31, orbY + 1, 5, 5, "#2dd4bf");
    px(ctx, 32, orbY + 2, 3, 3, "#ccfbf1");
    // Floating magic book behind shoulder
    px(ctx, 7, by + 6 + (frame % 2), 6, 7, "#facc15");
    px(ctx, 8, by + 7 + (frame % 2), 4, 5, "#5b21b6");
  }

  return canvas;
}

export function renderClassAvatarDataUrl(classId: ClassId): string {
  const canvas = paintHeroCanvas(classId, "idle", 0);
  return canvas.toDataURL("image/png");
}

function drawSummonFrame(kind: "wolf" | "spirit" | "golem", frame: number): Texture {
  const [canvas, ctx] = createCanvas(48, 48);
  const bob = frame === 1 || frame === 3 ? -2 : 0;

  if (kind === "wolf") {
    const leg = [-2, 2, 2, -2][frame];
    const y = 24 + bob;
    // Shadow wolf body & tail
    px(ctx, 6, y + 2, 8, 4, "#312e81");
    px(ctx, 12, y + 3, 21, 10, "#0f172a");
    px(ctx, 13, y + 4, 19, 8, "#334155");
    px(ctx, 14, y + 4, 14, 3, "#64748b");
    // Wolf head & pointed ears
    px(ctx, 29, y - 4, 12, 10, "#0f172a");
    px(ctx, 30, y - 3, 10, 8, "#475569");
    px(ctx, 30, y - 7, 3, 4, "#1e293b");
    px(ctx, 35, y - 7, 3, 4, "#1e293b");
    px(ctx, 36, y - 1, 2, 2, "#22d3ee"); // glowing cyan eye
    px(ctx, 38, y + 2, 4, 3, "#cbd5e1"); // fangs
    // Running paws
    px(ctx, 14 + leg, 37, 4, 8, "#1e293b");
    px(ctx, 28 - leg, 37, 4, 8, "#1e293b");
  } else if (kind === "spirit") {
    const floatY = 14 + Math.round(Math.sin((frame / 4) * Math.PI * 2) * 3);
    // Floating flame spirit + orbiting wisps
    px(ctx, 16, floatY, 16, 18, "rgba(251, 146, 60, 0.35)");
    px(ctx, 18, floatY + 2, 12, 14, "#ea580c");
    px(ctx, 20, floatY + 4, 8, 10, "#facc15");
    px(ctx, 22, floatY + 6, 4, 5, "#fef9c3");
    // Eyes
    px(ctx, 21, floatY + 7, 2, 2, "#0f172a");
    px(ctx, 26, floatY + 7, 2, 2, "#0f172a");
    // Orbiting fire sparks
    const ox = frame % 2 === 0 ? 11 : 33;
    px(ctx, ox, floatY + 6, 4, 4, "#fbbf24");
    px(ctx, 44 - ox, floatY + 14, 3, 3, "#f97316");
  } else {
    // Hulking Rune Stone Golem
    const stomp = frame === 2 ? 2 : 0;
    const y = 10 + stomp;
    // Heavy legs
    px(ctx, 14, 35, 7, 10, "#1f2937");
    px(ctx, 27, 35, 7, 10, "#1f2937");
    // Boulder torso
    px(ctx, 11, y + 6, 26, 22, "#111827");
    px(ctx, 12, y + 7, 24, 20, "#4b5563");
    px(ctx, 13, y + 8, 12, 9, "#9ca3af");
    // Glowing emerald rune core
    px(ctx, 20, y + 14, 8, 8, "#064e3b");
    px(ctx, 21, y + 15, 6, 6, "#34d399");
    px(ctx, 23, y + 17, 2, 2, "#ecfdf5");
    // Head & eyes
    px(ctx, 18, y, 12, 8, "#374151");
    px(ctx, 20, y + 3, 2, 2, "#34d399");
    px(ctx, 26, y + 3, 2, 2, "#34d399");
    // Massive stone fists
    px(ctx, 6, y + 12 + stomp, 6, 12, "#374151");
    px(ctx, 36, y + 12 - stomp, 6, 12, "#6b7280");
  }

  return toNearest(canvas);
}

function drawMonster48(kind: "slime" | "goblin" | "skeleton", frame: number): Texture {
  const [canvas, ctx] = createCanvas(48, 48);

  if (kind === "slime") {
    const shapes: [number, number, number, number][] = [
      [10, 23, 28, 21],
      [8, 26, 32, 18],
      [12, 17, 24, 25],
      [10, 21, 28, 23],
    ];
    const [x, y, w, h] = shapes[frame];
    px(ctx, x + 3, y, w - 6, h, "#0e3b20");
    px(ctx, x, y + 4, w, h - 6, "#0e3b20");
    px(ctx, x + 4, y + 2, w - 8, h - 4, "#22c55e");
    px(ctx, x + 2, y + 6, w - 4, h - 9, "#22c55e");
    px(ctx, x + 6, y + 4, w - 12, 4, "#86efac");
    px(ctx, x + 8, y + 5, 4, 3, "#f0fdf4");
    px(ctx, x + 4, y + h - 5, w - 8, 3, "#15803d");
    const ey = y + Math.floor(h * 0.5);
    px(ctx, x + 8, ey - 2, 3, 5, "#0f172a");
    px(ctx, x + w - 11, ey - 2, 3, 5, "#0f172a");
    px(ctx, x + 8, ey - 2, 1, 2, "#ffffff");
    px(ctx, x + w - 11, ey - 2, 1, 2, "#ffffff");
  } else if (kind === "goblin") {
    const bob = frame === 1 || frame === 3 ? -1 : 0;
    const step = [-2, 2, 2, -2][frame];
    const by = 13 + bob;
    px(ctx, 16 + step, 36, 5, 9, "#141c12");
    px(ctx, 17 + step, 37, 3, 7, "#3f6212");
    px(ctx, 25 - step, 36, 5, 9, "#141c12");
    px(ctx, 26 - step, 37, 3, 7, "#65a30d");

    px(ctx, 16, by + 12, 16, 12, "#141c12");
    px(ctx, 17, by + 13, 14, 10, "#78350f");
    px(ctx, 18, by + 13, 7, 8, "#b45309");

    // Pointy ears
    px(ctx, 8, by + 3, 8, 4, "#141c12");
    px(ctx, 9, by + 4, 7, 2, "#65a30d");
    px(ctx, 32, by + 3, 8, 4, "#141c12");
    px(ctx, 32, by + 4, 7, 2, "#65a30d");

    px(ctx, 15, by, 18, 13, "#141c12");
    px(ctx, 16, by + 1, 16, 11, "#65a30d");
    px(ctx, 17, by + 2, 9, 4, "#a3e635");
    px(ctx, 19, by + 6, 3, 3, "#ef4444");
    px(ctx, 27, by + 6, 3, 3, "#ef4444");
    px(ctx, 21, by + 10, 6, 1, "#141c12");

    const atk = frame === 2 ? 3 : 0;
    px(ctx, 32 + atk, by + 14, 10, 4, "#141c12");
    px(ctx, 33 + atk, by + 15, 8, 2, "#e2e8f0");
  } else {
    const bob = frame === 1 || frame === 3 ? -1 : 0;
    const step = [-2, 2, 2, -2][frame];
    const by = 9 + bob;
    px(ctx, 17 + step, 34, 4, 11, "#0f172a");
    px(ctx, 18 + step, 35, 2, 9, "#cbd5e1");
    px(ctx, 26 - step, 34, 4, 11, "#0f172a");
    px(ctx, 27 - step, 35, 2, 9, "#f8fafc");

    px(ctx, 16, by + 15, 16, 13, "#0f172a");
    px(ctx, 23, by + 16, 2, 11, "#cbd5e1");
    px(ctx, 17, by + 17, 14, 2, "#f8fafc");
    px(ctx, 17, by + 20, 14, 2, "#f8fafc");
    px(ctx, 18, by + 23, 12, 2, "#94a3b8");

    px(ctx, 15, by, 18, 15, "#0f172a");
    px(ctx, 16, by + 1, 16, 13, "#f8fafc");
    px(ctx, 18, by + 6, 4, 4, "#0f172a");
    px(ctx, 26, by + 6, 4, 4, "#0f172a");
    px(ctx, 19, by + 7, 2, 2, "#c084fc");
    px(ctx, 27, by + 7, 2, 2, "#c084fc");
    px(ctx, 19, by + 12, 2, 2, "#0f172a");
    px(ctx, 23, by + 12, 2, 2, "#0f172a");
    px(ctx, 27, by + 12, 2, 2, "#0f172a");

    const sw = frame === 2 ? 3 : 0;
    px(ctx, 32 + sw, by + 10, 5, 17, "#0f172a");
    px(ctx, 33 + sw, by + 11, 3, 15, "#cbd5e1");
  }

  return toNearest(canvas);
}

function drawItemSprite(kind: "sword" | "armor" | "ring" | "chest" | "coin"): Texture {
  const [canvas, ctx] = createCanvas(32, 32);
  const outline = "#141622";

  if (kind === "sword") {
    for (let i = 0; i < 14; i++) {
      px(ctx, 8 + i, 21 - i, 4, 4, outline);
    }
    for (let i = 0; i < 14; i++) {
      px(ctx, 9 + i, 22 - i, 2, 2, "#f1f5f9");
    }
    px(ctx, 8, 19, 8, 3, outline);
    px(ctx, 9, 20, 6, 1, "#facc15");
    px(ctx, 6, 22, 5, 5, outline);
    px(ctx, 7, 23, 3, 3, "#b45309");
  } else if (kind === "armor") {
    px(ctx, 7, 7, 18, 18, outline);
    px(ctx, 8, 8, 16, 16, "#e2e8f0");
    px(ctx, 9, 10, 5, 11, "#f8fafc");
    px(ctx, 17, 10, 6, 12, "#94a3b8");
    px(ctx, 9, 18, 14, 2, "#facc15");
  } else if (kind === "ring") {
    px(ctx, 9, 11, 14, 13, outline);
    px(ctx, 10, 12, 12, 11, "#facc15");
    px(ctx, 12, 14, 8, 7, outline);
    ctx.clearRect(13, 15, 6, 5);
    px(ctx, 13, 7, 6, 6, outline);
    px(ctx, 14, 8, 4, 4, "#ffffff");
  } else if (kind === "chest") {
    px(ctx, 6, 11, 20, 15, outline);
    px(ctx, 7, 12, 18, 5, "#b45309");
    px(ctx, 7, 17, 18, 8, "#92400e");
    px(ctx, 7, 16, 18, 2, "#facc15");
    px(ctx, 14, 15, 4, 5, outline);
    px(ctx, 15, 16, 2, 3, "#fef08a");
  } else {
    px(ctx, 9, 9, 14, 14, outline);
    px(ctx, 10, 10, 12, 12, "#eab308");
    px(ctx, 11, 11, 10, 10, "#facc15");
    px(ctx, 14, 12, 4, 8, "#fef08a");
  }

  return toNearest(canvas);
}

/**
 * Generates high-detail 48x48 procedural Pixel Art sprites for all 5 Classes
 * (Knight, Archer, Mage, Assassin, Summoner), 3 Summon units (Wolf, Spirit, Golem),
 * 3 detailed Monsters, and 5 Item sprites.
 */
export function buildPlaceholderSpriteBank(): SpriteBank {
  const classes: ClassId[] = ["knight", "archer", "mage", "assassin", "summoner"];
  const heroes = {} as Record<ClassId, ClassAnimSet>;

  for (const cid of classes) {
    heroes[cid] = {
      idle: [0, 1, 2, 3].map((f) => toNearest(paintHeroCanvas(cid, "idle", f))),
      run: [0, 1, 2, 3].map((f) => toNearest(paintHeroCanvas(cid, "run", f))),
      attack: [0, 1, 2, 3].map((f) => toNearest(paintHeroCanvas(cid, "attack", f))),
    };
  }

  return {
    heroes,
    summons: {
      wolf: [0, 1, 2, 3].map((f) => drawSummonFrame("wolf", f)),
      spirit: [0, 1, 2, 3].map((f) => drawSummonFrame("spirit", f)),
      golem: [0, 1, 2, 3].map((f) => drawSummonFrame("golem", f)),
    },
    monsters: {
      slime: [0, 1, 2, 3].map((f) => drawMonster48("slime", f)),
      goblin: [0, 1, 2, 3].map((f) => drawMonster48("goblin", f)),
      skeleton: [0, 1, 2, 3].map((f) => drawMonster48("skeleton", f)),
    },
    items: {
      sword: drawItemSprite("sword"),
      armor: drawItemSprite("armor"),
      ring: drawItemSprite("ring"),
      chest: drawItemSprite("chest"),
      coin: drawItemSprite("coin"),
    },
  };
}
