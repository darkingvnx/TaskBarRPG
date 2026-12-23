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
    const leg = [-3, 2, 3, -2][frame];
    const y = 32 + bob;
    px(ctx, 8, y + 3, 11, 5, "#312e81");
    px(ctx, 16, y + 4, 26, 13, "#334155");
    px(ctx, 17, y + 4, 22, 5, "#64748b");
    px(ctx, 16, y + 13, 26, 4, "#1e293b");
    px(ctx, 38, y - 5, 16, 13, "#475569");
    px(ctx, 39, y - 5, 11, 4, "#94a3b8");
    px(ctx, 39, y - 10, 4, 5, "#1e293b");
    px(ctx, 46, y - 10, 4, 5, "#1e293b");
    px(ctx, 47, y - 1, 3, 3, "#22d3ee");
    px(ctx, 50, y + 3, 5, 4, "#e2e8f0");
    px(ctx, 19 + leg, 48, 5, 10, "#1e293b");
    px(ctx, 36 - leg, 48, 5, 10, "#334155");
    return toNearest(finalizePixelArt64(canvas, 15, 60));
  } else if (kind === "spirit") {
    const floatY = 18 + Math.round(Math.sin((frame / 4) * Math.PI * 2) * 4);
    px(ctx, 21, floatY, 22, 24, "#ea580c");
    px(ctx, 23, floatY + 2, 18, 20, "#f97316");
    px(ctx, 26, floatY + 5, 12, 14, "#facc15");
    px(ctx, 29, floatY + 7, 6, 7, "#fef9c3");
    px(ctx, 27, floatY + 9, 3, 3, "#0f172a");
    px(ctx, 34, floatY + 9, 3, 3, "#0f172a");
    const ox = frame % 2 === 0 ? 13 : 45;
    px(ctx, ox, floatY + 8, 5, 5, "#fde047");
    px(ctx, 58 - ox, floatY + 18, 4, 4, "#fb923c");
    return toNearest(finalizePixelArt64(canvas, 11, 60));
  } else {
    // Ancient Rune Stone Golem (64x64)
    const stomp = frame === 2 ? 2 : 0;
    const y = 13 + stomp;
    px(ctx, 19, 46, 9, 13, "#374151");
    px(ctx, 20, 46, 4, 11, "#6b7280");
    px(ctx, 36, 46, 9, 13, "#374151");
    px(ctx, 37, 46, 4, 11, "#6b7280");
    // Massive torso
    px(ctx, 15, y + 8, 34, 28, "#4b5563");
    px(ctx, 16, y + 8, 16, 13, "#9ca3af");
    px(ctx, 38, y + 10, 11, 26, "#1f2937");
    // Glowing emerald rune core
    px(ctx, 26, y + 17, 12, 12, "#065f46");
    px(ctx, 28, y + 19, 8, 8, "#34d399");
    px(ctx, 30, y + 21, 4, 4, "#ecfdf5");
    // Head
    px(ctx, 24, y, 16, 10, "#6b7280");
    px(ctx, 25, y, 8, 4, "#9ca3af");
    px(ctx, 27, y + 4, 3, 3, "#34d399");
    px(ctx, 34, y + 4, 3, 3, "#34d399");
    // Boulder fists
    px(ctx, 7, y + 15 + stomp, 8, 17, "#4b5563");
    px(ctx, 8, y + 15 + stomp, 4, 12, "#9ca3af");
    px(ctx, 49, y + 15 - stomp, 8, 17, "#374151");
    px(ctx, 50, y + 15 - stomp, 4, 12, "#6b7280");
    return toNearest(finalizePixelArt64(canvas, 18, 60));
  }
}

function drawMonster64(kind: "slime" | "goblin" | "skeleton", frame: number): Texture {
  const [canvas, ctx] = createCanvas(64, 64);

  if (kind === "slime") {
    const shapes: [number, number, number, number][] = [
      [14, 30, 36, 28],
      [11, 34, 42, 24],
      [17, 23, 30, 33],
      [14, 28, 36, 30],
    ];
    const [x, y, w, h] = shapes[frame];
    px(ctx, x + 4, y, w - 8, h, "#22c55e");
    px(ctx, x, y + 6, w, h - 8, "#22c55e");
    // 3-tone shading: bright top highlight, mid body, deep underside
    px(ctx, x + 6, y + 2, w - 12, 6, "#86efac");
    px(ctx, x + 9, y + 4, 6, 4, "#f0fdf4");
    px(ctx, x + 2, y + h - 7, w - 4, 6, "#15803d");
    // Cute expressive eyes
    const ey = y + Math.floor(h * 0.5);
    px(ctx, x + 10, ey - 2, 4, 6, "#0f172a");
    px(ctx, x + w - 14, ey - 2, 4, 6, "#0f172a");
    px(ctx, x + 10, ey - 2, 2, 2, "#ffffff");
    px(ctx, x + w - 14, ey - 2, 2, 2, "#ffffff");
    return toNearest(finalizePixelArt64(canvas, 15, 60));
  } else if (kind === "goblin") {
    const bob = frame === 1 || frame === 3 ? -2 : 0;
    const step = [-3, 2, 3, -2][frame];
    const by = 18 + bob;
    px(ctx, 22 + step, 47, 6, 11, "#3f6212");
    px(ctx, 34 - step, 47, 6, 11, "#65a30d");
    // Tunic 3-tone
    px(ctx, 21, by + 16, 21, 15, "#92400e");
    px(ctx, 22, by + 16, 9, 13, "#d97706");
    px(ctx, 36, by + 17, 6, 14, "#451a03");
    // Pointy ears
    px(ctx, 10, by + 4, 11, 5, "#65a30d");
    px(ctx, 11, by + 4, 8, 2, "#a3e635");
    px(ctx, 43, by + 4, 11, 5, "#4d7c0f");
    // Head 3-tone
    px(ctx, 20, by, 23, 17, "#65a30d");
    px(ctx, 21, by + 1, 11, 6, "#a3e635");
    px(ctx, 37, by + 2, 6, 14, "#3f6212");
    px(ctx, 25, by + 8, 4, 4, "#ef4444");
    px(ctx, 35, by + 8, 4, 4, "#ef4444");
    px(ctx, 26, by + 8, 1, 1, "#fef08a");
    px(ctx, 36, by + 8, 1, 1, "#fef08a");
    px(ctx, 28, by + 14, 8, 2, "#141c12");
    // Jagged dagger
    const atk = frame === 2 ? 4 : 0;
    px(ctx, 43 + atk, by + 19, 13, 4, "#cbd5e1");
    px(ctx, 43 + atk, by + 19, 13, 2, "#ffffff");
    return toNearest(finalizePixelArt64(canvas, 13, 60));
  } else {
    const bob = frame === 1 || frame === 3 ? -2 : 0;
    const step = [-3, 2, 3, -2][frame];
    const by = 13 + bob;
    px(ctx, 23 + step, 45, 5, 13, "#cbd5e1");
    px(ctx, 35 - step, 45, 5, 13, "#f8fafc");
    // Ribcage
    px(ctx, 22, by + 19, 20, 16, "#1e293b");
    px(ctx, 30, by + 20, 4, 15, "#cbd5e1");
    px(ctx, 23, by + 21, 18, 3, "#f8fafc");
    px(ctx, 23, by + 26, 18, 3, "#e2e8f0");
    px(ctx, 24, by + 31, 16, 3, "#94a3b8");
    // Skull 3-tone
    px(ctx, 20, by, 23, 19, "#e2e8f0");
    px(ctx, 21, by + 1, 12, 8, "#ffffff");
    px(ctx, 37, by + 3, 6, 15, "#94a3b8");
    px(ctx, 24, by + 8, 5, 5, "#0f172a");
    px(ctx, 34, by + 8, 5, 5, "#0f172a");
    px(ctx, 25, by + 9, 3, 3, "#c084fc");
    px(ctx, 35, by + 9, 3, 3, "#c084fc");
    px(ctx, 25, by + 16, 2, 3, "#0f172a");
    px(ctx, 30, by + 16, 2, 3, "#0f172a");
    px(ctx, 35, by + 16, 2, 3, "#0f172a");
    // Bone blade
    const sw = frame === 2 ? 4 : 0;
    px(ctx, 43 + sw, by + 13, 5, 22, "#cbd5e1");
    px(ctx, 43 + sw, by + 13, 2, 22, "#ffffff");
    return toNearest(finalizePixelArt64(canvas, 13, 60));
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

function drawExtraMonster64(
  kind: "wisp" | "bat" | "dragon" | "leviathan",
  frame: number
): Texture {
  const [canvas, ctx] = createCanvas(64, 64);
  const flap = frame === 1 || frame === 2 ? -5 : 4;

  if (kind === "wisp") {
    const floatY = 18 + Math.round(Math.sin((frame / 4) * Math.PI * 2) * 4);
    px(ctx, 20, floatY, 24, 24, "#10b981");
    px(ctx, 23, floatY + 3, 18, 18, "#6ee7b7");
    px(ctx, 27, floatY + 7, 10, 10, "#ecfdf5");
    // Glowing wings
    px(ctx, 10, floatY + 6 + flap, 10, 8, "#34d399");
    px(ctx, 44, floatY + 6 + flap, 10, 8, "#34d399");
    px(ctx, 26, floatY + 10, 3, 3, "#0f172a");
    px(ctx, 35, floatY + 10, 3, 3, "#0f172a");
    return toNearest(finalizePixelArt64(canvas, 10, 60));
  } else if (kind === "bat") {
    const by = 20 + (frame % 2 === 0 ? -2 : 2);
    // Crystalline flapping wings
    px(ctx, 6, by + 2 + flap, 18, 12, "#0284c7");
    px(ctx, 9, by + 4 + flap, 13, 6, "#7dd3fc");
    px(ctx, 40, by + 2 + flap, 18, 12, "#0284c7");
    px(ctx, 42, by + 4 + flap, 13, 6, "#7dd3fc");
    // Body & pointed ears
    px(ctx, 24, by + 4, 16, 16, "#1e293b");
    px(ctx, 26, by + 6, 12, 10, "#334155");
    px(ctx, 24, by - 2, 4, 6, "#38bdf8");
    px(ctx, 36, by - 2, 4, 6, "#38bdf8");
    px(ctx, 27, by + 10, 3, 3, "#f43f5e");
    px(ctx, 34, by + 10, 3, 3, "#f43f5e");
    return toNearest(finalizePixelArt64(canvas, 11, 60));
  } else if (kind === "dragon") {
    // Winged Crystal Dragon World Boss (64x64)
    const by = 12 + (frame % 2 === 0 ? -2 : 2);
    // Massive crystalline wings
    px(ctx, 4, by + 6 + flap, 20, 22, "#0369a1");
    px(ctx, 7, by + 8 + flap, 14, 14, "#38bdf8");
    px(ctx, 40, by + 6 + flap, 20, 22, "#0369a1");
    px(ctx, 43, by + 8 + flap, 14, 14, "#7dd3fc");
    // Armored torso & tail
    px(ctx, 20, by + 18, 24, 24, "#0284c7");
    px(ctx, 23, by + 20, 14, 16, "#7dd3fc");
    px(ctx, 28, by + 25, 8, 8, "#f0f9ff"); // glowing heart
    // Horned dragon head
    px(ctx, 22, by + 2, 20, 16, "#0369a1");
    px(ctx, 24, by + 4, 14, 10, "#38bdf8");
    px(ctx, 20, by - 5, 5, 8, "#facc15");
    px(ctx, 39, by - 5, 5, 8, "#facc15");
    px(ctx, 26, by + 9, 4, 4, "#fef08a");
    px(ctx, 34, by + 9, 4, 4, "#fef08a");
    return toNearest(finalizePixelArt64(canvas, 20, 60));
  } else {
    // Coiled Abyssal Leviathan World Boss (64x64)
    const wave = frame % 2 === 0 ? -2 : 2;
    px(ctx, 10, 34 + wave, 44, 18, "#0e7490");
    px(ctx, 14, 36 + wave, 36, 10, "#22d3ee");
    px(ctx, 20, 14, 24, 24, "#155e75");
    px(ctx, 23, 16, 16, 18, "#06b6d4");
    // Radiant aquatic fins
    px(ctx, 10, 14 + flap, 10, 16, "#67e8f9");
    px(ctx, 44, 14 + flap, 10, 16, "#67e8f9");
    // Glowing abyssal eyes & fangs
    px(ctx, 25, 20, 4, 4, "#facc15");
    px(ctx, 35, 20, 4, 4, "#facc15");
    px(ctx, 24, 29, 3, 5, "#ffffff");
    px(ctx, 37, 29, 3, 5, "#ffffff");
    return toNearest(finalizePixelArt64(canvas, 22, 60));
  }
}

/**
 * Generates high-detail 64x64 procedural Pixel Art sprites with crisp 1px black outlines,
 * 3-tone shading, and grounded oval shadows for all 5 Classes, 3 Summons, and 7 Monster/Boss archetypes.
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

  return {
    heroes,
    summons: {
      wolf: [0, 1, 2, 3].map((f) => drawSummon64("wolf", f)),
      spirit: [0, 1, 2, 3].map((f) => drawSummon64("spirit", f)),
      golem: [0, 1, 2, 3].map((f) => drawSummon64("golem", f)),
    },
    monsters: {
      slime: [0, 1, 2, 3].map((f) => drawMonster64("slime", f)),
      goblin: [0, 1, 2, 3].map((f) => drawMonster64("goblin", f)),
      skeleton: [0, 1, 2, 3].map((f) => drawMonster64("skeleton", f)),
      wisp: [0, 1, 2, 3].map((f) => drawExtraMonster64("wisp", f)),
      bat: [0, 1, 2, 3].map((f) => drawExtraMonster64("bat", f)),
      dragon: [0, 1, 2, 3].map((f) => drawExtraMonster64("dragon", f)),
      leviathan: [0, 1, 2, 3].map((f) => drawExtraMonster64("leviathan", f)),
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
