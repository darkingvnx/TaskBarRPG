import { Texture } from "pixi.js";

export interface SpriteBank {
  hero: {
    idle: Texture[];
    run: Texture[];
    attack: Texture[];
  };
  monsters: Record<string, Texture[]>;
  items: Record<string, Texture>;
}

function createCanvas(w = 32, h = 32): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function rect(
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

function canvasToNearestTexture(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = "nearest";
  return tex;
}

function drawHeroFrame(anim: "idle" | "run" | "attack", frame: number): Texture {
  const [canvas, ctx] = createCanvas(32, 32);
  const outline = "#161824";
  const steelHi = "#e2e8f0";
  const steelMid = "#94a3b8";
  const steelDk = "#475569";
  const gold = "#facc15";
  const capeHi = "#e11d48";
  const capeDk = "#9f1239";
  const visor = "#1e293b";
  const eye = "#38bdf8";
  const bladeHi = "#f8fafc";
  const slashFx = "rgba(254, 240, 138, 0.85)";

  let bob = 0;
  let legL = 0;
  let legR = 0;
  let capeShift = 0;

  if (anim === "idle") {
    bob = frame === 1 || frame === 2 ? 1 : 0;
    capeShift = frame >= 2 ? 1 : 0;
  } else if (anim === "run") {
    bob = frame === 1 || frame === 3 ? -1 : 0;
    legL = [-2, 1, 2, -1][frame];
    legR = [2, -1, -2, 1][frame];
    capeShift = frame === 1 || frame === 2 ? 2 : 1;
  } else {
    bob = frame === 1 || frame === 2 ? 1 : 0;
    capeShift = frame === 1 || frame === 2 ? 2 : 0;
  }

  const by = 6 + bob;

  // Cape
  rect(ctx, 7 - capeShift, by + 9, 5 + capeShift, 10, outline);
  rect(ctx, 8 - capeShift, by + 10, 4 + capeShift, 8, capeHi);
  rect(ctx, 8 - capeShift, by + 15, 3 + capeShift, 3, capeDk);

  // Legs
  rect(ctx, 11 + legL, 24, 4, 6, outline);
  rect(ctx, 12 + legL, 25, 2, 4, steelDk);
  rect(ctx, 16 + legR, 24, 4, 6, outline);
  rect(ctx, 17 + legR, 25, 2, 4, steelMid);

  // Torso
  rect(ctx, 10, by + 9, 11, 10, outline);
  rect(ctx, 11, by + 10, 9, 8, steelMid);
  rect(ctx, 12, by + 10, 4, 7, steelHi);
  rect(ctx, 11, by + 15, 9, 2, gold);

  // Helmet & plume
  rect(ctx, 12, by - 3, 5, 3, capeHi);
  rect(ctx, 10, by, 11, 10, outline);
  rect(ctx, 11, by + 1, 9, 8, steelMid);
  rect(ctx, 11, by + 1, 5, 3, steelHi);
  rect(ctx, 13, by + 4, 7, 3, visor);
  rect(ctx, 15, by + 5, 1, 1, eye);
  rect(ctx, 18, by + 5, 1, 1, eye);

  // Sword
  if (anim === "attack") {
    if (frame === 0) {
      rect(ctx, 18, by + 8, 4, 3, gold);
      rect(ctx, 15, by - 4, 4, 13, outline);
      rect(ctx, 16, by - 3, 2, 11, bladeHi);
    } else if (frame === 1) {
      rect(ctx, 19, by + 11, 4, 3, gold);
      rect(ctx, 21, by + 10, 10, 4, outline);
      rect(ctx, 22, by + 11, 8, 2, bladeHi);
      rect(ctx, 26, by + 3, 4, 14, slashFx);
    } else if (frame === 2) {
      rect(ctx, 19, by + 12, 4, 3, gold);
      rect(ctx, 21, by + 13, 9, 4, outline);
      rect(ctx, 22, by + 14, 7, 2, "#bae6fd");
    } else {
      rect(ctx, 19, by + 11, 3, 3, gold);
      rect(ctx, 21, by + 5, 4, 9, outline);
      rect(ctx, 22, by + 6, 2, 7, bladeHi);
    }
  } else {
    const swY = by + 5 + (frame === 1 || frame === 2 ? 1 : 0);
    rect(ctx, 19, swY + 7, 4, 3, gold);
    rect(ctx, 21, swY, 4, 9, outline);
    rect(ctx, 22, swY + 1, 2, 7, bladeHi);
  }

  return canvasToNearestTexture(canvas);
}

function drawSlimeFrame(frame: number): Texture {
  const [canvas, ctx] = createCanvas(32, 32);
  const shapes: [number, number, number, number][] = [
    [7, 15, 18, 14],
    [6, 17, 20, 12],
    [8, 11, 16, 16],
    [7, 14, 18, 15],
  ];
  const [x, y, w, h] = shapes[frame];
  rect(ctx, x + 2, y, w - 4, h, "#103820");
  rect(ctx, x, y + 3, w, h - 4, "#103820");
  rect(ctx, x + 3, y + 1, w - 6, h - 2, "#22c55e");
  rect(ctx, x + 1, y + 4, w - 2, h - 6, "#22c55e");
  rect(ctx, x + 4, y + 2, w - 8, 3, "#86efac");
  rect(ctx, x + 5, y + 3, 3, 2, "#f0fdf4");
  const ey = y + Math.floor(h / 2);
  rect(ctx, x + 5, ey - 1, 2, 3, "#0f172a");
  rect(ctx, x + w - 7, ey - 1, 2, 3, "#0f172a");
  return canvasToNearestTexture(canvas);
}

function drawGoblinFrame(frame: number): Texture {
  const [canvas, ctx] = createCanvas(32, 32);
  const bob = frame === 1 || frame === 3 ? -1 : 0;
  const step = [-1, 1, 1, -1][frame];
  const by = 9 + bob;

  rect(ctx, 11 + step, 24, 4, 6, "#181e14");
  rect(ctx, 12 + step, 25, 2, 4, "#3f6212");
  rect(ctx, 17 - step, 24, 4, 6, "#181e14");
  rect(ctx, 18 - step, 25, 2, 4, "#65a30d");

  rect(ctx, 11, by + 8, 10, 8, "#181e14");
  rect(ctx, 12, by + 9, 8, 6, "#78350f");

  rect(ctx, 6, by + 2, 5, 3, "#181e14");
  rect(ctx, 7, by + 3, 4, 1, "#65a30d");
  rect(ctx, 21, by + 2, 5, 3, "#181e14");
  rect(ctx, 21, by + 3, 4, 1, "#65a30d");

  rect(ctx, 10, by, 12, 9, "#181e14");
  rect(ctx, 11, by + 1, 10, 7, "#65a30d");
  rect(ctx, 12, by + 1, 6, 3, "#a3e635");
  rect(ctx, 13, by + 4, 2, 2, "#ef4444");
  rect(ctx, 18, by + 4, 2, 2, "#ef4444");

  const atk = frame === 2 ? 2 : 0;
  rect(ctx, 21 + atk, by + 9, 7, 3, "#181e14");
  rect(ctx, 22 + atk, by + 10, 5, 1, "#cbd5e1");
  return canvasToNearestTexture(canvas);
}

function drawSkeletonFrame(frame: number): Texture {
  const [canvas, ctx] = createCanvas(32, 32);
  const bob = frame === 1 || frame === 3 ? -1 : 0;
  const step = [-1, 1, 1, -1][frame];
  const by = 6 + bob;

  rect(ctx, 12 + step, 23, 3, 7, "#111827");
  rect(ctx, 13 + step, 24, 1, 5, "#cbd5e1");
  rect(ctx, 17 - step, 23, 3, 7, "#111827");
  rect(ctx, 18 - step, 24, 1, 5, "#f8fafc");

  rect(ctx, 11, by + 10, 10, 9, "#111827");
  rect(ctx, 15, by + 11, 2, 7, "#cbd5e1");
  rect(ctx, 12, by + 11, 8, 1, "#f8fafc");
  rect(ctx, 12, by + 13, 8, 1, "#f8fafc");

  rect(ctx, 10, by, 12, 10, "#111827");
  rect(ctx, 11, by + 1, 10, 8, "#f8fafc");
  rect(ctx, 12, by + 4, 3, 3, "#111827");
  rect(ctx, 17, by + 4, 3, 3, "#111827");
  rect(ctx, 13, by + 5, 1, 1, "#c084fc");
  rect(ctx, 18, by + 5, 1, 1, "#c084fc");

  const sw = frame === 2 ? 2 : 0;
  rect(ctx, 21 + sw, by + 7, 4, 11, "#111827");
  rect(ctx, 22 + sw, by + 8, 2, 9, "#94a3b8");
  return canvasToNearestTexture(canvas);
}

function drawItemSprite(kind: "sword" | "armor" | "ring" | "chest" | "coin"): Texture {
  const [canvas, ctx] = createCanvas(32, 32);
  const outline = "#141622";

  if (kind === "sword") {
    for (let i = 0; i < 14; i++) {
      rect(ctx, 8 + i, 21 - i, 4, 4, outline);
    }
    for (let i = 0; i < 14; i++) {
      rect(ctx, 9 + i, 22 - i, 2, 2, "#f1f5f9");
    }
    rect(ctx, 8, 19, 8, 3, outline);
    rect(ctx, 9, 20, 6, 1, "#facc15");
    rect(ctx, 6, 22, 5, 5, outline);
    rect(ctx, 7, 23, 3, 3, "#b45309");
  } else if (kind === "armor") {
    rect(ctx, 7, 7, 18, 18, outline);
    rect(ctx, 8, 8, 16, 16, "#e2e8f0");
    rect(ctx, 9, 10, 5, 11, "#f8fafc");
    rect(ctx, 17, 10, 6, 12, "#94a3b8");
    rect(ctx, 9, 18, 14, 2, "#facc15");
  } else if (kind === "ring") {
    rect(ctx, 9, 11, 14, 13, outline);
    rect(ctx, 10, 12, 12, 11, "#facc15");
    rect(ctx, 12, 14, 8, 7, outline);
    ctx.clearRect(13, 15, 6, 5);
    rect(ctx, 13, 7, 6, 6, outline);
    rect(ctx, 14, 8, 4, 4, "#ffffff");
  } else if (kind === "chest") {
    rect(ctx, 6, 11, 20, 15, outline);
    rect(ctx, 7, 12, 18, 5, "#b45309");
    rect(ctx, 7, 17, 18, 8, "#92400e");
    rect(ctx, 7, 16, 18, 2, "#facc15");
    rect(ctx, 14, 15, 4, 5, outline);
    rect(ctx, 15, 16, 2, 3, "#fef08a");
  } else {
    rect(ctx, 9, 9, 14, 14, outline);
    rect(ctx, 10, 10, 12, 12, "#eab308");
    rect(ctx, 11, 11, 10, 10, "#facc15");
    rect(ctx, 14, 12, 4, 8, "#fef08a");
  }

  return canvasToNearestTexture(canvas);
}

/**
 * Generates crisp 32x32 procedural Pixel Art placeholder sprites directly on Canvas.
 * Used as an instant fallback if external Texture Atlas files are missing or customized.
 */
export function buildPlaceholderSpriteBank(): SpriteBank {
  return {
    hero: {
      idle: [0, 1, 2, 3].map((f) => drawHeroFrame("idle", f)),
      run: [0, 1, 2, 3].map((f) => drawHeroFrame("run", f)),
      attack: [0, 1, 2, 3].map((f) => drawHeroFrame("attack", f)),
    },
    monsters: {
      slime: [0, 1, 2, 3].map((f) => drawSlimeFrame(f)),
      goblin: [0, 1, 2, 3].map((f) => drawGoblinFrame(f)),
      skeleton: [0, 1, 2, 3].map((f) => drawSkeletonFrame(f)),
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
