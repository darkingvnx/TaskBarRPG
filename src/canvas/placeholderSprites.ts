import { Texture } from "pixi.js";
import type { ClassId } from "../types";
import { buildBiomeMonsterSprites } from "./biomeMonsterSprites";

export interface ClassAnimSet {
  idle: Texture[];
  run: Texture[];
  attack: Texture[];
}

export interface SpriteBank {
  heroes: Record<ClassId, ClassAnimSet>;
  customHeroes: Partial<Record<ClassId, boolean>>;
  summons: Record<string, Texture[]>;
  monsters: Record<string, Texture[]>;
  items: Record<string, Texture>;
}

const CELL = 64;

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

/**
 * Adds a crisp 1px dark pixel-art outline around all opaque sprite pixels,
 * then composites an oval soft shadow directly underneath the feet so every
 * character pops cleanly against both Dark and Light Windows Taskbars.
 */
function finalizePixelArt64(
  spriteCanvas: HTMLCanvasElement,
  shadowRx: number,
  shadowY = 60
): HTMLCanvasElement {
  const w = spriteCanvas.width;
  const h = spriteCanvas.height;
  const srcCtx = spriteCanvas.getContext("2d")!;
  const srcData = srcCtx.getImageData(0, 0, w, h);
  const s = srcData.data;

  const [out, outCtx] = createCanvas(w, h);

  // 1. Soft translucent oval ground shadow under feet
  outCtx.fillStyle = "rgba(6, 8, 15, 0.42)";
  outCtx.beginPath();
  outCtx.ellipse(w / 2, shadowY, shadowRx, 3.2, 0, 0, Math.PI * 2);
  outCtx.fill();

  // 2. Crisp 1px pixel-art black outline pass (4-neighbor silhouette)
  const outlineImg = outCtx.createImageData(w, h);
  const o = outlineImg.data;
  const isOpaque = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return s[(y * w + x) * 4 + 3] > 180;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (s[idx + 3] > 180) continue;
      if (
        isOpaque(x - 1, y) ||
        isOpaque(x + 1, y) ||
        isOpaque(x, y - 1) ||
        isOpaque(x, y + 1)
      ) {
        o[idx] = 11;
        o[idx + 1] = 13;
        o[idx + 2] = 22;
        o[idx + 3] = 255;
      }
    }
  }

  const [outlineCanvas, outlineCtx] = createCanvas(w, h);
  outlineCtx.putImageData(outlineImg, 0, 0);
  outCtx.drawImage(outlineCanvas, 0, 0);

  // 3. Draw shaded 3-tone sprite on top of outline
  outCtx.drawImage(spriteCanvas, 0, 0);
  return out;
}

function toNearest(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = "nearest";
  return tex;
}

interface ClassPalette {
  hi: string;
  mid: string;
  dk: string;
  capeHi: string;
  capeMid: string;
  capeDk: string;
  trimHi: string;
  trimDk: string;
  eye: string;
  skinHi: string;
  skinDk: string;
}

const CLASS_PALETTES: Record<ClassId, ClassPalette> = {
  knight: {
    hi: "#f1f5f9",
    mid: "#94a3b8",
    dk: "#475569",
    capeHi: "#fb7185",
    capeMid: "#e11d48",
    capeDk: "#881337",
    trimHi: "#fde047",
    trimDk: "#ca8a04",
    eye: "#38bdf8",
    skinHi: "#fde2c4",
    skinDk: "#d9a982",
  },
  archer: {
    hi: "#86efac",
    mid: "#22c55e",
    dk: "#14532d",
    capeHi: "#16a34a",
    capeMid: "#166534",
    capeDk: "#052e16",
    trimHi: "#fbbf24",
    trimDk: "#92400e",
    eye: "#fef08a",
    skinHi: "#fde2c4",
    skinDk: "#d9a982",
  },
  mage: {
    hi: "#93c5fd",
    mid: "#3b82f6",
    dk: "#1e3a8a",
    capeHi: "#818cf8",
    capeMid: "#4f46e5",
    capeDk: "#1e1b4b",
    trimHi: "#fde047",
    trimDk: "#b45309",
    eye: "#67e8f9",
    skinHi: "#ffedd5",
    skinDk: "#ddb594",
  },
  assassin: {
    hi: "#7c3aed",
    mid: "#4c1d95",
    dk: "#1e1b4b",
    capeHi: "#f43f5e",
    capeMid: "#be123c",
    capeDk: "#6b0f26",
    trimHi: "#e879f9",
    trimDk: "#701a75",
    eye: "#fb7185",
    skinHi: "#f5d6be",
    skinDk: "#c99f7e",
  },
  summoner: {
    hi: "#99f6e4",
    mid: "#14b8a6",
    dk: "#115e59",
    capeHi: "#a78bfa",
    capeMid: "#6d28d9",
    capeDk: "#2e1065",
    trimHi: "#fde047",
    trimDk: "#a16207",
    eye: "#5eead4",
    skinHi: "#ffedd5",
    skinDk: "#d9b08e",
  },
};

function paintHero64(
  classId: ClassId,
  anim: "idle" | "run" | "attack",
  frame: number
): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(64, 64);
  const p = CLASS_PALETTES[classId];

  let bob = 0;
  let legL = 0;
  let legR = 0;
  let capeWave = 0;
  let weaponBob = 0;

  if (anim === "idle") {
    bob = frame === 1 || frame === 2 ? 1 : 0;
    capeWave = [0, 1, 2, 1][frame];
    weaponBob = [0, 1, 1, 0][frame];
  } else if (anim === "run") {
    bob = frame === 1 || frame === 3 ? -2 : 0;
    legL = [-4, 1, 4, -1][frame];
    legR = [4, -1, -4, 1][frame];
    capeWave = [3, 5, 4, 2][frame];
  } else {
    bob = frame === 1 || frame === 2 ? 1 : -1;
    capeWave = frame === 1 || frame === 2 ? 5 : 1;
  }

  const by = 16 + bob;

  // Flowing 3-tone Cape / Cloak behind hero
  px(ctx, 14 - capeWave, by + 16, 11 + capeWave, 20, p.capeMid);
  px(ctx, 16 - capeWave, by + 17, 6 + capeWave, 10, p.capeHi);
  px(ctx, 14 - capeWave, by + 28, 10 + capeWave, 8, p.capeDk);
  if (classId === "assassin") {
    // Trailing crimson scarf ribbons
    px(ctx, 8 - capeWave, by + 14, 12 + capeWave, 3, p.capeHi);
    px(ctx, 6 - capeWave, by + 17, 9 + capeWave, 2, p.capeMid);
  }
  if (classId === "archer") {
    // Quiver + feathered arrows
    px(ctx, 17, by + 12, 5, 14, "#78350f");
    px(ctx, 18, by + 13, 2, 12, "#b45309");
    px(ctx, 17, by + 8, 2, 4, "#f8fafc");
    px(ctx, 20, by + 9, 2, 3, "#ef4444");
  }

  // Boots / Legs (3-tone shaded)
  px(ctx, 23 + legL, 47, 6, 11, p.dk);
  px(ctx, 24 + legL, 48, 3, 8, p.mid);
  px(ctx, 23 + legL, 55, 7, 3, p.trimDk);
  px(ctx, 24 + legL, 55, 4, 2, p.trimHi);

  px(ctx, 32 + legR, 47, 6, 11, p.dk);
  px(ctx, 33 + legR, 48, 4, 8, p.mid);
  px(ctx, 33 + legR, 48, 2, 6, p.hi);
  px(ctx, 32 + legR, 55, 7, 3, p.trimDk);
  px(ctx, 33 + legR, 55, 4, 2, p.trimHi);

  // Torso Armor / Robe (3-tone shading: highlight left-top, mid center, shadow right-bottom)
  px(ctx, 22, by + 16, 19, 17, p.mid);
  px(ctx, 22, by + 16, 8, 14, p.hi);
  px(ctx, 35, by + 17, 6, 16, p.dk);
  px(ctx, 22, by + 29, 19, 4, p.dk);
  // Pauldrons
  px(ctx, 18, by + 16, 6, 7, p.mid);
  px(ctx, 19, by + 16, 4, 3, p.hi);
  px(ctx, 18, by + 21, 6, 2, p.dk);
  px(ctx, 39, by + 16, 6, 7, p.mid);
  px(ctx, 40, by + 16, 4, 3, p.hi);
  px(ctx, 39, by + 21, 6, 2, p.dk);
  // Gold belt + buckle
  px(ctx, 22, by + 28, 19, 3, p.trimDk);
  px(ctx, 23, by + 28, 14, 1, p.trimHi);
  px(ctx, 29, by + 27, 5, 5, p.trimHi);
  px(ctx, 30, by + 28, 3, 3, p.dk);

  // Head / Helmet / Hood (3-tone shaded)
  px(ctx, 22, by + 1, 19, 15, p.mid);
  px(ctx, 22, by + 1, 9, 6, p.hi);
  px(ctx, 36, by + 2, 5, 14, p.dk);

  if (classId === "knight") {
    // Tall sweeping crimson crest plume
    px(ctx, 23, by - 7, 11, 7, p.capeMid);
    px(ctx, 25, by - 7, 7, 3, p.capeHi);
    px(ctx, 19, by - 4, 6, 5, p.capeDk);
    // Steel visor + glowing eyes + gold cheek trim
    px(ctx, 26, by + 7, 13, 5, "#0f172a");
    px(ctx, 29, by + 8, 2, 3, p.eye);
    px(ctx, 35, by + 8, 2, 3, p.eye);
    px(ctx, 29, by + 8, 1, 1, "#ffffff");
    px(ctx, 35, by + 8, 1, 1, "#ffffff");
    px(ctx, 26, by + 13, 12, 2, p.trimHi);
  } else if (classId === "archer") {
    px(ctx, 19, by, 22, 6, p.dk);
    px(ctx, 21, by + 1, 14, 3, p.mid);
    px(ctx, 20, by - 5, 5, 5, p.trimHi);
    px(ctx, 26, by + 6, 13, 9, p.skinHi);
    px(ctx, 26, by + 12, 13, 3, p.skinDk);
    px(ctx, 29, by + 8, 2, 3, "#14532d");
    px(ctx, 35, by + 8, 2, 3, "#14532d");
    px(ctx, 29, by + 8, 1, 1, p.eye);
    px(ctx, 35, by + 8, 1, 1, p.eye);
  } else if (classId === "mage") {
    // Tall pointed arcane hat with golden band
    px(ctx, 15, by + 3, 32, 4, p.dk);
    px(ctx, 18, by + 2, 24, 2, p.mid);
    px(ctx, 21, by - 6, 19, 8, p.mid);
    px(ctx, 23, by - 6, 9, 5, p.hi);
    px(ctx, 25, by - 11, 10, 5, p.hi);
    px(ctx, 21, by + 1, 19, 2, p.trimHi);
    px(ctx, 25, by + 7, 13, 8, p.skinHi);
    px(ctx, 25, by + 13, 13, 2, p.skinDk);
    px(ctx, 28, by + 9, 2, 3, p.eye);
    px(ctx, 34, by + 9, 2, 3, p.eye);
  } else if (classId === "assassin") {
    px(ctx, 20, by - 1, 22, 7, p.dk);
    px(ctx, 22, by, 12, 3, p.hi);
    px(ctx, 25, by + 7, 13, 4, p.skinHi);
    px(ctx, 24, by + 11, 15, 5, p.capeDk);
    px(ctx, 25, by + 11, 12, 2, p.capeMid);
    px(ctx, 28, by + 8, 2, 2, p.eye);
    px(ctx, 34, by + 8, 2, 2, p.eye);
  } else {
    // Summoner horned golden diadem & violet hood
    px(ctx, 18, by - 4, 5, 7, p.trimHi);
    px(ctx, 39, by - 4, 5, 7, p.trimHi);
    px(ctx, 21, by, 20, 6, p.capeMid);
    px(ctx, 23, by + 1, 10, 3, p.capeHi);
    px(ctx, 25, by + 7, 13, 8, p.skinHi);
    px(ctx, 28, by + 9, 2, 3, p.eye);
    px(ctx, 34, by + 9, 2, 3, p.eye);
  }

  // Signature Weapons (3-tone shaded)
  if (classId === "knight") {
    // Heater shield
    px(ctx, 19, by + 20, 9, 12, p.mid);
    px(ctx, 20, by + 21, 4, 9, p.hi);
    px(ctx, 25, by + 21, 3, 10, p.dk);
    px(ctx, 23, by + 22, 2, 8, p.trimHi);
    px(ctx, 21, by + 25, 6, 2, p.trimHi);

    if (anim === "attack" && frame === 1) {
      px(ctx, 41, by + 20, 20, 5, "#cbd5e1");
      px(ctx, 41, by + 20, 20, 2, "#ffffff");
      px(ctx, 39, by + 18, 4, 9, p.trimHi);
    } else if (anim === "attack" && frame === 0) {
      px(ctx, 37, by - 6, 5, 24, "#cbd5e1");
      px(ctx, 37, by - 6, 2, 24, "#ffffff");
      px(ctx, 35, by + 16, 9, 3, p.trimHi);
    } else {
      const sy = by + 7 + weaponBob;
      px(ctx, 43, sy, 5, 20, "#cbd5e1");
      px(ctx, 43, sy, 2, 20, "#ffffff");
      px(ctx, 40, sy + 16, 10, 3, p.trimHi);
    }
  } else if (classId === "archer") {
    const pull = anim === "attack" && frame === 1 ? 4 : 0;
    px(ctx, 43, by + 8 + weaponBob, 4, 24, "#92400e");
    px(ctx, 45, by + 11 + weaponBob, 3, 18, "#d97706");
    px(ctx, 41 - pull, by + 9 + weaponBob, 2, 22, "#e2e8f0");
    if (anim === "attack" && (frame === 1 || frame === 2)) {
      px(ctx, 38 - pull, by + 19, 22, 2, "#fef08a");
      px(ctx, 56 - pull, by + 17, 5, 6, "#38bdf8");
    }
  } else if (classId === "mage") {
    const lift = anim === "attack" && frame >= 1 ? -5 : weaponBob;
    px(ctx, 43, by + 8 + lift, 4, 30, "#78350f");
    px(ctx, 44, by + 8 + lift, 1, 30, "#b45309");
    px(ctx, 40, by + 1 + lift, 10, 10, "#0284c7");
    px(ctx, 41, by + 2 + lift, 7, 7, "#38bdf8");
    px(ctx, 43, by + 3 + lift, 4, 4, "#f0f9ff");
  } else if (classId === "assassin") {
    if (anim === "attack" && frame === 1) {
      px(ctx, 42, by + 16, 18, 3, "#e879f9");
      px(ctx, 42, by + 16, 16, 1, "#ffffff");
      px(ctx, 41, by + 24, 17, 3, "#f43f5e");
    } else {
      px(ctx, 41, by + 20 + weaponBob, 12, 3, "#c084fc");
      px(ctx, 42, by + 20 + weaponBob, 10, 1, "#f5d0fe");
      px(ctx, 13, by + 22 + weaponBob, 9, 3, "#f43f5e");
    }
  } else {
    const orbY = by + 7 + (frame % 2 === 0 ? -1 : 1);
    px(ctx, 43, by + 15, 4, 24, "#4c1d95");
    px(ctx, 40, orbY, 10, 10, "#0f766e");
    px(ctx, 41, orbY + 1, 8, 8, "#2dd4bf");
    px(ctx, 43, orbY + 3, 4, 4, "#f0fdfa");
    // Floating golden grimoire
    px(ctx, 10, by + 7 + weaponBob, 8, 9, "#eab308");
    px(ctx, 11, by + 8 + weaponBob, 6, 7, "#6d28d9");
    px(ctx, 13, by + 10 + weaponBob, 2, 3, "#fef08a");
  }

  return finalizePixelArt64(canvas, 13, 60);
}

export function renderClassAvatarDataUrl(classId: ClassId): string {
  return paintHero64(classId, "idle", 0).toDataURL("image/png");
}

function drawSummon64(kind: "wolf" | "spirit" | "golem", frame: number): Texture {
  const [canvas, ctx] = createCanvas(64, 64);
  const bob = frame === 1 || frame === 3 ? -2 : 0;

  if (kind === "wolf") {
    // Shadow Wolf: sleek dark fur, glowing cyan eyes, swirling purple smoke tail
    const leg = [-4, 2, 4, -2][frame];
    const tailW = [-3, 0, 3, -1][frame];
    const y = 30 + bob;
    px(ctx, 4, y + 1 + tailW, 13, 6, "#581c87");
    px(ctx, 7, y + 2 + tailW, 11, 4, "#9333ea");
    px(ctx, 11, y + 3, 7, 3, "#c084fc");
    px(ctx, 2, y - 1 + tailW, 4, 3, "#a855f7");
    px(ctx, 16, y + 4, 26, 13, "#1e1b4b");
    px(ctx, 17, y + 4, 23, 6, "#334155");
    px(ctx, 19, y + 4, 16, 3, "#64748b");
    px(ctx, 16, y + 13, 26, 4, "#0f172a");
    px(ctx, 32, y - 1, 9, 12, "#312e81");
    px(ctx, 34, y, 6, 6, "#6366f1");
    px(ctx, 38, y - 6, 16, 13, "#334155");
    px(ctx, 39, y - 6, 12, 4, "#94a3b8");
    px(ctx, 39, y - 12, 4, 6, "#1e293b");
    px(ctx, 46, y - 12, 4, 6, "#1e293b");
    px(ctx, 40, y - 10, 2, 4, "#a855f7");
    px(ctx, 47, y - 10, 2, 4, "#a855f7");
    px(ctx, 46, y - 2, 4, 3, "#22d3ee");
    px(ctx, 47, y - 2, 2, 2, "#ffffff");
    px(ctx, 51, y + 2, 5, 4, "#cbd5e1");
    px(ctx, 53, y + 5, 2, 2, "#ffffff");
    px(ctx, 18 + leg, 47, 5, 11, "#1e293b");
    px(ctx, 24 - leg, 48, 4, 10, "#334155");
    px(ctx, 36 - leg, 47, 5, 11, "#334155");
    px(ctx, 42 + leg, 48, 4, 10, "#475569");
    return toNearest(finalizePixelArt64(canvas, 16, 60));
  } else if (kind === "spirit") {
    // Fire Spirit: hovering radiant core with animated sweeping flame wings
    const floatY = 17 + Math.round(Math.sin((frame / 4) * Math.PI * 2) * 4);
    const wingFlap = [-5, -1, 4, 0][frame];
    px(ctx, 6, floatY + 2 + wingFlap, 14, 7, "#dc2626");
    px(ctx, 9, floatY + 4 + wingFlap, 11, 5, "#f97316");
    px(ctx, 13, floatY + 6 + wingFlap, 8, 3, "#facc15");
    px(ctx, 44, floatY + 2 + wingFlap, 14, 7, "#dc2626");
    px(ctx, 44, floatY + 4 + wingFlap, 11, 5, "#f97316");
    px(ctx, 43, floatY + 6 + wingFlap, 8, 3, "#facc15");
    px(ctx, 27, floatY - 7, 10, 8, "#ea580c");
    px(ctx, 29, floatY - 10, 6, 7, "#facc15");
    px(ctx, 21, floatY, 22, 23, "#ea580c");
    px(ctx, 23, floatY + 2, 18, 19, "#f97316");
    px(ctx, 26, floatY + 5, 12, 13, "#facc15");
    px(ctx, 29, floatY + 7, 6, 7, "#fef9c3");
    px(ctx, 26, floatY + 9, 3, 4, "#0f172a");
    px(ctx, 35, floatY + 9, 3, 4, "#0f172a");
    px(ctx, 27, floatY + 10, 1, 2, "#ffffff");
    px(ctx, 36, floatY + 10, 1, 2, "#ffffff");
    px(ctx, 27, floatY + 23, 10, 6, "#f97316");
    px(ctx, 29, floatY + 29, 6, 5, "#facc15");
    return toNearest(finalizePixelArt64(canvas, 11, 60));
  } else {
    // Ancient Golem: massive basalt stone torso with glowing magma & teal rune cracks
    const stomp = frame === 2 ? -2 : 0;
    const arm = frame === 1 || frame === 2 ? -5 : 1;
    const y = 10 + stomp;
    px(ctx, 16, y + 12, 32, 26, "#334155");
    px(ctx, 18, y + 12, 18, 16, "#64748b");
    px(ctx, 38, y + 14, 10, 22, "#1e293b");
    // Glowing lava & ancient rune fissures
    px(ctx, 27, y + 16, 10, 10, "#ea580c");
    px(ctx, 29, y + 18, 6, 6, "#facc15");
    px(ctx, 31, y + 20, 2, 2, "#ffffff");
    px(ctx, 20, y + 18, 7, 2, "#2dd4bf");
    px(ctx, 37, y + 22, 8, 2, "#f97316");
    px(ctx, 24, y + 27, 14, 2, "#f97316");
    // Head + glowing molten/rune eyes
    px(ctx, 22, y + 2, 20, 11, "#475569");
    px(ctx, 24, y + 2, 12, 4, "#94a3b8");
    px(ctx, 26, y + 6, 4, 3, "#2dd4bf");
    px(ctx, 34, y + 6, 4, 3, "#2dd4bf");
    px(ctx, 27, y + 6, 2, 1, "#ffffff");
    px(ctx, 35, y + 6, 2, 1, "#ffffff");
    // Massive fissured stone fists
    px(ctx, 7, y + 16 + arm, 10, 21, "#475569");
    px(ctx, 8, y + 17 + arm, 5, 11, "#94a3b8");
    px(ctx, 9, y + 25 + arm, 6, 2, "#f97316");
    px(ctx, 47, y + 16 - arm, 10, 21, "#475569");
    px(ctx, 48, y + 17 - arm, 5, 11, "#94a3b8");
    px(ctx, 49, y + 25 - arm, 6, 2, "#2dd4bf");
    // Pillar legs
    px(ctx, 18, 46, 10, 13, "#334155");
    px(ctx, 36, 46, 10, 13, "#1e293b");
    px(ctx, 20, 49, 4, 2, "#f97316");
    px(ctx, 38, 49, 4, 2, "#2dd4bf");
    return toNearest(finalizePixelArt64(canvas, 20, 60));
  }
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
 * Generates high-detail 64x64 procedural Pixel Art sprites with crisp 1px black outlines,
 * 3-tone shading, and grounded oval shadows for all 5 Classes, 3 Summons, and 20 Biome Monster/Boss archetypes.
 */
export function buildPlaceholderSpriteBank(): SpriteBank {
  const classes: ClassId[] = ["knight", "archer", "mage", "assassin", "summoner"];
  const heroes = {} as Record<ClassId, ClassAnimSet>;

  for (const cid of classes) {
    heroes[cid] = {
      idle: [0, 1, 2, 3].map((f) => toNearest(paintHero64(cid, "idle", f))),
      run: [0, 1, 2, 3].map((f) => toNearest(paintHero64(cid, "run", f))),
      attack: [0, 1, 2, 3].map((f) => toNearest(paintHero64(cid, "attack", f))),
    };
  }

  const monsters = buildBiomeMonsterSprites((canvas, rx, sy = 60) =>
    toNearest(finalizePixelArt64(canvas, rx, sy))
  );

  return {
    heroes,
    customHeroes: {},
    summons: {
      wolf: [0, 1, 2, 3].map((f) => drawSummon64("wolf", f)),
      spirit: [0, 1, 2, 3].map((f) => drawSummon64("spirit", f)),
      golem: [0, 1, 2, 3].map((f) => drawSummon64("golem", f)),
    },
    monsters,
    items: {
      sword: drawItemSprite("sword"),
      armor: drawItemSprite("armor"),
      ring: drawItemSprite("ring"),
      chest: drawItemSprite("chest"),
      coin: drawItemSprite("coin"),
    },
  };
}
