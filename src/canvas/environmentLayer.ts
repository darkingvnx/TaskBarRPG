import { Container, Graphics, Sprite, Texture, TilingSprite } from "pixi.js";
import type { EnvironmentTheme } from "../types";
import { spriteManager } from "./spriteManager";

interface ScatteredProp {
  sprite: Sprite;
  worldX: number;
  parallax: number;
  depth: "far" | "mid";
}

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  color: number;
  kind: "mote" | "petal" | "snow";
}

/** Deterministic PRNG for organic, non-repetitive procedural scatter */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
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

function softGlow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  rgbaInner: string
): void {
  const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
  grad.addColorStop(0, rgbaInner);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

function nearestTex(c: HTMLCanvasElement): Texture {
  const t = Texture.from(c);
  t.source.scaleMode = "nearest";
  return t;
}

// ============================================================================
// 1. RỪNG CỔ THỤ (FOREST) — Fresh lush greens, wildflowers, bright mushrooms, rim highlights
// ============================================================================
function makeForestTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(48, 52);
  const trunk = far ? "rgba(74, 96, 82, 0.42)" : "#5c4031";
  const trunkHi = far ? "rgba(96, 124, 106, 0.42)" : "#845d46";
  const leafDk = far ? "rgba(56, 108, 78, 0.42)" : "#286444";
  const leafMid = far ? "rgba(78, 138, 100, 0.40)" : "#3d8f5f";
  const leafHi = far ? "rgba(116, 178, 134, 0.38)" : "#68be84";
  const rim = far ? "rgba(154, 214, 166, 0.35)" : "#9ce6ae";

  if (variant === 0) {
    // Broad sunlit ancient oak with crisp top rim highlight
    rect(ctx, 20, 20, 8, 32, trunk);
    rect(ctx, 21, 20, 3, 32, trunkHi);
    rect(ctx, 7, 10, 34, 16, leafDk);
    rect(ctx, 10, 5, 28, 13, leafMid);
    rect(ctx, 14, 5, 16, 6, leafHi);
    rect(ctx, 13, 4, 20, 2, rim);
    if (!far) {
      // Tiny wildflowers at roots
      rect(ctx, 12, 48, 3, 4, "#3d8f5f");
      rect(ctx, 12, 46, 3, 2, "#fde047");
      rect(ctx, 33, 49, 2, 3, "#3d8f5f");
      rect(ctx, 32, 47, 3, 2, "#f9a8d4");
    }
  } else if (variant === 1) {
    // Tall fresh forest pine with rim highlights
    rect(ctx, 22, 28, 5, 24, trunk);
    rect(ctx, 23, 28, 2, 24, trunkHi);
    rect(ctx, 10, 24, 28, 10, leafDk);
    rect(ctx, 12, 23, 24, 2, rim);
    rect(ctx, 14, 15, 20, 10, leafMid);
    rect(ctx, 16, 14, 16, 2, rim);
    rect(ctx, 18, 7, 12, 9, leafHi);
    rect(ctx, 20, 6, 8, 2, rim);
  } else {
    // Mossy shrub with bright spotted mushroom & wildflowers
    rect(ctx, 7, 36, 34, 16, leafDk);
    rect(ctx, 10, 33, 28, 12, leafMid);
    rect(ctx, 13, 32, 18, 5, leafHi);
    rect(ctx, 14, 31, 14, 2, rim);
    if (!far) {
      // Bright forest mushroom
      rect(ctx, 31, 45, 4, 7, "#fef3c7");
      rect(ctx, 28, 40, 10, 5, "#ef4444");
      rect(ctx, 29, 39, 8, 2, "#fca5a5");
      rect(ctx, 30, 41, 2, 2, "#ffffff");
      rect(ctx, 34, 42, 2, 2, "#ffffff");
      // Wildflower dots
      rect(ctx, 12, 42, 3, 3, "#fef08a");
      rect(ctx, 19, 39, 2, 2, "#ffffff");
    }
  }
  return nearestTex(c);
}

// ============================================================================
// 2. HANG ĐỘNG PHA LÊ (CAVE) — Brighter blue-slate rocks + soft glowing cyan/amethyst crystals
// ============================================================================
function makeCaveTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(44, 48);
  const rockDk = far ? "rgba(68, 82, 118, 0.38)" : "#384563";
  const rockMid = far ? "rgba(92, 110, 152, 0.38)" : "#506187";
  const rockRim = far ? "rgba(138, 160, 206, 0.35)" : "#8ca1cf";

  const isPurple = variant === 1;
  const cryDk = far
    ? "rgba(74, 134, 184, 0.42)"
    : isPurple
      ? "#7e3af2"
      : "#0284c7";
  const cryMid = far
    ? "rgba(116, 178, 224, 0.42)"
    : isPurple
      ? "#a855f7"
      : "#38bdf8";
  const cryHi = far
    ? "rgba(176, 220, 248, 0.42)"
    : isPurple
      ? "#e9d5ff"
      : "#bae6fd";

  if (variant === 2) {
    // Sunlit-rim cavern boulders with tiny glowing crystal bud
    rect(ctx, 6, 30, 32, 18, rockDk);
    rect(ctx, 9, 26, 24, 14, rockMid);
    rect(ctx, 11, 25, 18, 2, rockRim);
    if (!far) {
      softGlow(ctx, 22, 25, 12, "rgba(56, 189, 248, 0.34)");
      rect(ctx, 20, 19, 4, 9, "#38bdf8");
      rect(ctx, 21, 18, 2, 6, "#e0f2fe");
    }
  } else {
    // Soft ambient glow illuminating surrounding stone
    if (!far) {
      softGlow(
        ctx,
        22,
        28,
        18,
        isPurple ? "rgba(168, 85, 247, 0.36)" : "rgba(56, 189, 248, 0.36)"
      );
    }
    rect(ctx, 8, 35, 28, 13, rockDk);
    rect(ctx, 10, 34, 24, 4, rockMid);
    rect(ctx, 12, 33, 20, 2, rockRim);

    // Tall central crystal spire
    rect(ctx, 18, 14, 8, 26, cryDk);
    rect(ctx, 19, 12, 5, 24, cryMid);
    rect(ctx, 20, 11, 2, 14, cryHi);
    // Left crystal shard
    rect(ctx, 11, 23, 6, 17, cryDk);
    rect(ctx, 12, 22, 4, 13, cryMid);
    rect(ctx, 13, 22, 2, 7, cryHi);
    // Right crystal shard
    rect(ctx, 27, 21, 6, 19, cryDk);
    rect(ctx, 28, 20, 4, 14, cryMid);
    rect(ctx, 29, 20, 2, 8, cryHi);
  }
  return nearestTex(c);
}

// ============================================================================
// 3. SÔNG NƯỚC HUYỀN BÍ (RIVER) — Slim 12px turquoise water + glowing lotus + sunlit bridge
// ============================================================================
function makeRiverTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(30, 18);
  if (far) {
    // Bright shimmering turquoise ripple crest
    rect(ctx, 4, 13, 20, 2, "rgba(103, 232, 249, 0.48)");
    rect(ctx, 9, 11, 10, 2, "rgba(207, 250, 254, 0.45)");
  } else if (variant === 0) {
    // Softly glowing lotus blossom on bright emerald pad
    softGlow(ctx, 15, 9, 9, "rgba(249, 168, 212, 0.42)");
    rect(ctx, 5, 12, 20, 4, "#1b7a56");
    rect(ctx, 7, 11, 16, 3, "#34b882");
    rect(ctx, 9, 11, 10, 1, "#86efac");
    rect(ctx, 11, 7, 8, 4, "#f472b6");
    rect(ctx, 12, 6, 6, 3, "#fbcfe8");
    rect(ctx, 14, 5, 2, 2, "#fffbeb");
  } else if (variant === 1) {
    // Warm sunlit compact wooden bridge pier
    rect(ctx, 6, 7, 18, 4, "#6b4730");
    rect(ctx, 7, 7, 16, 2, "#a3704d");
    rect(ctx, 8, 7, 14, 1, "#d6a57c");
    rect(ctx, 9, 11, 3, 7, "#523523");
    rect(ctx, 18, 11, 3, 7, "#523523");
  } else {
    // Crisp bright water foam & turquoise sparkle
    rect(ctx, 5, 13, 12, 2, "rgba(224, 242, 254, 0.65)");
    rect(ctx, 14, 15, 9, 2, "rgba(103, 232, 249, 0.55)");
    rect(ctx, 9, 11, 3, 1, "rgba(255, 255, 255, 0.7)");
  }
  return nearestTex(c);
}

// ============================================================================
// 4. THẢO NGUYÊN ANH ĐÀO (SAKURA) — Spring grass, mini cherry trees, warm lanterns
// ============================================================================
function makeSakuraTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(48, 52);
  if (far) {
    // Soft distant pastel sakura canopies
    rect(ctx, 8, 24, 32, 28, "rgba(244, 162, 198, 0.34)");
    rect(ctx, 12, 18, 24, 18, "rgba(251, 207, 232, 0.38)");
    rect(ctx, 16, 17, 16, 3, "rgba(255, 241, 242, 0.38)");
    return nearestTex(c);
  }

  if (variant === 0) {
    // Miniature cherry blossom tree with 3-tone pastel pink crown
    rect(ctx, 21, 24, 6, 28, "#6b4942");
    rect(ctx, 22, 24, 2, 28, "#96695e");
    rect(ctx, 16, 22, 14, 4, "#6b4942");
    rect(ctx, 6, 10, 36, 16, "#ec78ab");
    rect(ctx, 9, 6, 30, 13, "#f9a8d4");
    rect(ctx, 13, 5, 20, 7, "#fce7f3");
    rect(ctx, 15, 4, 14, 2, "#ffffff");
    // Fallen pink petals at base
    rect(ctx, 11, 49, 3, 2, "#fbcfe8");
    rect(ctx, 32, 49, 3, 2, "#f9a8d4");
  } else if (variant === 1) {
    // Warm glowing wooden garden lantern (Toro)
    softGlow(ctx, 24, 26, 15, "rgba(254, 240, 138, 0.45)");
    rect(ctx, 19, 46, 10, 6, "#785a46");
    rect(ctx, 22, 32, 4, 15, "#8f6d56");
    rect(ctx, 18, 22, 12, 10, "#694d3b");
    rect(ctx, 20, 24, 8, 6, "#fef08a");
    rect(ctx, 22, 25, 4, 4, "#ffffff");
    // Lantern roof
    rect(ctx, 14, 19, 20, 3, "#785a46");
    rect(ctx, 17, 16, 14, 3, "#a17c63");
    rect(ctx, 20, 15, 8, 2, "#d4b299");
  } else {
    // Fresh spring grass tuft with sakura petals
    rect(ctx, 10, 38, 28, 14, "#3b8c52");
    rect(ctx, 13, 35, 22, 10, "#5cb874");
    rect(ctx, 15, 34, 16, 3, "#9ae6a8");
    rect(ctx, 15, 39, 3, 3, "#fbcfe8");
    rect(ctx, 26, 37, 3, 3, "#f9a8d4");
    rect(ctx, 21, 42, 2, 2, "#fff1f2");
  }
  return nearestTex(c);
}

// ============================================================================
// 5. SA MẠC HOÀNG KIM (DESERT) — Sunset sand, cacti, mini oasis, distant pyramid
// ============================================================================
function makeDesertTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(56, 48);
  if (far) {
    // Soft translucent distant pyramid silhouette (warm sunset gold, non-glaring)
    const cx = 28;
    for (let row = 0; row < 28; row++) {
      const half = Math.round((row / 28) * 24);
      rect(ctx, cx - half, 20 + row, half, 1, "rgba(244, 202, 138, 0.36)");
      rect(ctx, cx, 20 + row, half, 1, "rgba(204, 148, 86, 0.34)");
    }
    return nearestTex(c);
  }

  if (variant === 0) {
    // Saguaro cactus with sunlit rim + tiny desert bloom
    rect(ctx, 24, 16, 8, 32, "#35804b");
    rect(ctx, 25, 16, 3, 32, "#59ab6e");
    rect(ctx, 26, 15, 4, 2, "#9be0ab");
    // Left arm
    rect(ctx, 15, 24, 9, 5, "#35804b");
    rect(ctx, 15, 18, 5, 10, "#59ab6e");
    // Right arm
    rect(ctx, 32, 28, 9, 5, "#35804b");
    rect(ctx, 36, 21, 5, 11, "#59ab6e");
    // Coral desert blossom on top
    rect(ctx, 26, 12, 4, 3, "#fb7185");
    rect(ctx, 27, 11, 2, 2, "#fde047");
  } else if (variant === 1) {
    // Miniature desert oasis: shimmering turquoise pool + mini palm
    rect(ctx, 10, 42, 34, 6, "#0ea5e9");
    rect(ctx, 14, 41, 26, 3, "#7dd3fc");
    rect(ctx, 18, 41, 14, 1, "#e0f2fe");
    // Leaning mini palm trunk
    rect(ctx, 36, 26, 5, 18, "#8c5c38");
    rect(ctx, 37, 26, 2, 18, "#b87f52");
    // Palm fronds
    rect(ctx, 26, 18, 24, 5, "#3f9453");
    rect(ctx, 29, 15, 18, 5, "#67bd78");
    rect(ctx, 31, 14, 14, 2, "#a3e6ad");
  } else {
    // Warm sunlit sandstone mesa rock
    rect(ctx, 10, 32, 36, 16, "#b87c44");
    rect(ctx, 13, 28, 28, 12, "#d99d5b");
    rect(ctx, 15, 27, 24, 2, "#fde68a");
  }
  return nearestTex(c);
}

// ============================================================================
// 6. ĐỈNH TUYẾT BĂNG GIÁ (FROST) — Cool snow, snow-capped pines, sparkling ice crystals
// ============================================================================
function makeFrostTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(48, 50);
  if (far) {
    // Distant cool pastel icy mountain ridge
    const cx = 24;
    for (let row = 0; row < 28; row++) {
      const half = Math.round((row / 28) * 22);
      rect(ctx, cx - half, 22 + row, half * 2, 1, "rgba(186, 230, 253, 0.36)");
      if (row < 10) {
        rect(ctx, cx - half, 22 + row, half * 2, 1, "rgba(240, 249, 255, 0.42)");
      }
    }
    return nearestTex(c);
  }

  if (variant === 0) {
    // Snow-capped evergreen pine
    rect(ctx, 22, 34, 5, 16, "#695146");
    rect(ctx, 10, 26, 28, 10, "#2f6f78");
    rect(ctx, 11, 25, 26, 3, "#e0f2fe");
    rect(ctx, 14, 17, 20, 10, "#3e8b94");
    rect(ctx, 15, 16, 18, 3, "#f0f9ff");
    rect(ctx, 18, 9, 12, 9, "#5aa6b0");
    rect(ctx, 19, 8, 10, 3, "#ffffff");
  } else if (variant === 1) {
    // Sparkling ice crystal cluster with frost aura
    softGlow(ctx, 24, 28, 16, "rgba(125, 211, 252, 0.40)");
    rect(ctx, 19, 15, 9, 34, "#38bdf8");
    rect(ctx, 20, 13, 6, 32, "#bae6fd");
    rect(ctx, 22, 12, 2, 18, "#ffffff");
    rect(ctx, 12, 25, 6, 24, "#38bdf8");
    rect(ctx, 13, 24, 4, 20, "#e0f2fe");
    rect(ctx, 29, 23, 6, 26, "#38bdf8");
    rect(ctx, 30, 22, 4, 21, "#e0f2fe");
  } else {
    // Frosted snowdrift mound with bright ice highlight
    rect(ctx, 6, 36, 36, 14, "#7fbbe6");
    rect(ctx, 9, 32, 30, 12, "#bae6fd");
    rect(ctx, 12, 30, 24, 5, "#f0f9ff");
    rect(ctx, 14, 29, 18, 2, "#ffffff");
  }
  return nearestTex(c);
}

// ============================================================================
// 7. THÀNH CỔ DUNG NHAM (VOLCANO) — Obsidian crags, glowing magma fissures & embers
// ============================================================================
function makeVolcanoTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(48, 48);
  if (far) {
    const cx = 24;
    for (let row = 0; row < 26; row++) {
      const half = Math.round((row / 26) * 20) + 4;
      rect(ctx, cx - half, 22 + row, half * 2, 1, "rgba(74, 42, 46, 0.36)");
    }
    rect(ctx, 20, 22, 8, 3, "rgba(251, 146, 60, 0.42)");
    return nearestTex(c);
  }
  if (variant === 0) {
    // Obsidian spire with warm magma vein
    softGlow(ctx, 24, 32, 14, "rgba(249, 115, 22, 0.32)");
    rect(ctx, 14, 18, 20, 30, "#2c1e26");
    rect(ctx, 18, 12, 12, 36, "#422b36");
    rect(ctx, 20, 11, 8, 2, "#9a5b62");
    rect(ctx, 23, 18, 2, 24, "#f97316");
    rect(ctx, 23, 24, 2, 10, "#fde047");
  } else if (variant === 1) {
    // Smoldering basalt ruins pillar
    rect(ctx, 12, 24, 24, 24, "#31232b");
    rect(ctx, 14, 22, 20, 4, "#593b47");
    rect(ctx, 16, 30, 16, 2, "#fb923c");
    rect(ctx, 20, 38, 8, 2, "#f97316");
  } else {
    // Magma boulder cluster
    rect(ctx, 8, 34, 32, 14, "#291c22");
    rect(ctx, 12, 31, 24, 10, "#452d36");
    rect(ctx, 15, 30, 18, 2, "#fb923c");
  }
  return nearestTex(c);
}

// ============================================================================
// 8. THÁNH ĐỊA HƯ KHÔNG (VOID) — Floating violet monoliths, astral runes & starlight
// ============================================================================
function makeVoidTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(48, 50);
  if (far) {
    rect(ctx, 16, 16, 14, 28, "rgba(109, 40, 217, 0.28)");
    rect(ctx, 19, 14, 8, 3, "rgba(196, 181, 253, 0.38)");
    return nearestTex(c);
  }
  if (variant === 0) {
    // Floating obsidian obelisk with glowing violet rune
    softGlow(ctx, 24, 25, 16, "rgba(167, 139, 250, 0.34)");
    rect(ctx, 18, 12, 12, 26, "#2e1a47");
    rect(ctx, 20, 10, 8, 28, "#4c2b78");
    rect(ctx, 21, 9, 6, 2, "#ddd6fe");
    rect(ctx, 22, 17, 4, 2, "#e879f9");
    rect(ctx, 23, 21, 2, 7, "#c084fc");
    rect(ctx, 14, 42, 20, 8, "#221436");
  } else if (variant === 1) {
    // Astral crystal shard
    softGlow(ctx, 24, 30, 13, "rgba(217, 70, 239, 0.30)");
    rect(ctx, 20, 18, 8, 28, "#6d28d9");
    rect(ctx, 22, 16, 4, 26, "#c4b5fd");
    rect(ctx, 12, 30, 6, 16, "#5b21b6");
    rect(ctx, 30, 28, 6, 18, "#5b21b6");
  } else {
    // Shattered void pedestal
    rect(ctx, 10, 34, 28, 16, "#27173d");
    rect(ctx, 13, 32, 22, 4, "#5b21b6");
    rect(ctx, 15, 31, 18, 2, "#c4b5fd");
  }
  return nearestTex(c);
}

// ============================================================================
// 9. HẦM NGỤC (DUNGEON) — Ancient stone bricks, wall torches & arcane floor runes
// ============================================================================
function makeDungeonTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(48, 48);
  if (far) {
    rect(ctx, 12, 16, 24, 32, "rgba(71, 85, 105, 0.30)");
    rect(ctx, 14, 15, 20, 2, "rgba(148, 163, 184, 0.32)");
    return nearestTex(c);
  }
  if (variant === 0) {
    // Dungeon stone pillar with warm wall brazier torch
    softGlow(ctx, 24, 20, 15, "rgba(251, 191, 36, 0.36)");
    rect(ctx, 17, 18, 14, 30, "#334155");
    rect(ctx, 19, 18, 5, 30, "#475569");
    rect(ctx, 15, 16, 18, 3, "#64748b");
    rect(ctx, 21, 19, 6, 4, "#f59e0b");
    rect(ctx, 22, 16, 4, 5, "#fde047");
    rect(ctx, 23, 15, 2, 3, "#ffffff");
  } else if (variant === 1) {
    // Cracked dungeon arch / iron grate
    rect(ctx, 10, 22, 28, 26, "#1e293b");
    rect(ctx, 12, 20, 24, 4, "#475569");
    rect(ctx, 15, 26, 2, 20, "#64748b");
    rect(ctx, 23, 26, 2, 20, "#64748b");
    rect(ctx, 31, 26, 2, 20, "#64748b");
  } else {
    // Runic dungeon stone block
    rect(ctx, 10, 32, 28, 16, "#334155");
    rect(ctx, 12, 30, 24, 4, "#64748b");
    rect(ctx, 20, 36, 8, 2, "#38bdf8");
    rect(ctx, 23, 34, 2, 6, "#7dd3fc");
  }
  return nearestTex(c);
}

/**
 * Harmonious, well-lit Parallax Taskbar Environment supporting 9 themes:
 * `forest`, `cave`, `river`, `sakura`, `desert`, `frost`, `volcano`, `void`, `dungeon`.
 * All elements stay strictly within the bottom 40px Taskbar band (12px for River),
 * with no muddy dark tint overlay and real-time Brightness (50%-150%) + Opacity control.
 */
export class EnvironmentLayer {
  public readonly container = new Container();

  private bgStripLayer = new Container();
  private farLayer = new Container();
  private midLayer = new Container();
  private sunbeamGfx = new Graphics();
  private groundStrip = new Graphics();
  private particleGfx = new Graphics();

  private farTiling: TilingSprite | null = null;
  private groundTiling: TilingSprite | null = null;
  private loadedBgTheme = "";

  private props: ScatteredProp[] = [];
  private particles: AmbientParticle[] = [];

  private activeTheme: EnvironmentTheme = "forest";
  private screenWidth = 1920;
  private screenHeight = 1080;
  private taskbarHeight = 40;
  private worldSpan = 2600;
  private cameraOffset = 0;
  private lastHeroX = 180;
  private time = 0;
  private currentOpacity = 0.65;
  private currentBrightness = 1.0;

  private texBank: Record<EnvironmentTheme, { far: Texture[]; mid: Texture[] }>;

  constructor(screenWidth: number, screenHeight: number, taskbarHeight: number) {
    this.screenWidth = Math.max(640, screenWidth);
    this.screenHeight = Math.max(80, screenHeight);
    this.taskbarHeight = Math.max(36, taskbarHeight);
    this.worldSpan = Math.max(2600, this.screenWidth * 1.65);

    this.texBank = {
      forest: {
        far: [0, 1, 2].map((v) => makeForestTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeForestTexture(v, false)),
      },
      cave: {
        far: [0, 1, 2].map((v) => makeCaveTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeCaveTexture(v, false)),
      },
      river: {
        far: [0, 1, 2].map((v) => makeRiverTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeRiverTexture(v, false)),
      },
      sakura: {
        far: [0].map((v) => makeSakuraTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeSakuraTexture(v, false)),
      },
      desert: {
        far: [0].map((v) => makeDesertTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeDesertTexture(v, false)),
      },
      frost: {
        far: [0].map((v) => makeFrostTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeFrostTexture(v, false)),
      },
      volcano: {
        far: [0].map((v) => makeVolcanoTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeVolcanoTexture(v, false)),
      },
      void: {
        far: [0].map((v) => makeVoidTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeVoidTexture(v, false)),
      },
      dungeon: {
        far: [0].map((v) => makeDungeonTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeDungeonTexture(v, false)),
      },
    };

    this.sunbeamGfx.blendMode = "normal";
    this.container.addChild(
      this.bgStripLayer,
      this.farLayer,
      this.sunbeamGfx,
      this.midLayer,
      this.groundStrip,
      this.particleGfx
    );
    this.rebuildScatter();
    this.redrawGroundStrip();
    this.syncBiomeBackdropSprites();
  }

  setTheme(theme: EnvironmentTheme): void {
    if (this.activeTheme === theme) return;
    this.activeTheme = theme;
    this.loadedBgTheme = "";
    this.rebuildScatter();
    this.redrawGroundStrip();
    this.syncBiomeBackdropSprites();
    this.applyOpacityAndBrightness();
  }

  setSettings(visible: boolean, opacity: number, brightness = 1.0): void {
    this.currentOpacity = Math.max(0, Math.min(1, opacity));
    this.currentBrightness = Math.max(0.5, Math.min(1.5, brightness));
    this.container.visible = visible && this.currentOpacity > 0.01;
    this.applyOpacityAndBrightness();
  }

  private applyOpacityAndBrightness(): void {
    // Keep River softly translucent (0.35-0.45 cap) so Taskbar icons stay 100% clear
    const baseOpacity =
      this.activeTheme === "river"
        ? Math.min(this.currentOpacity, 0.45)
        : this.currentOpacity;

    // V4.0 GPU-free brightness control (no full-screen ColorMatrixFilter RenderTexture!)
    const bright = this.currentBrightness;
    const shade = bright < 1.0 ? Math.max(110, Math.round(bright * 255)) : 255;
    const tintHex = (shade << 16) | (shade << 8) | shade;
    for (const p of this.props) {
      p.sprite.tint = tintHex;
    }
    this.groundStrip.tint = tintHex;
    if (this.farTiling) this.farTiling.tint = tintHex;
    if (this.groundTiling) this.groundTiling.tint = tintHex;

    // Boost perceived brightness gently via alpha & sunbeam intensity when bright > 1.0
    const alphaBoost = bright > 1.0 ? 1 + (bright - 1.0) * 0.42 : 1.0;
    const cap = this.activeTheme === "river" ? 0.52 : 1.0;
    this.container.alpha = Math.min(cap, baseOpacity * alphaBoost);
    this.sunbeamGfx.alpha = bright > 1.0 ? 1.0 + (bright - 1.0) * 0.9 : bright;
  }

  resize(screenWidth: number, screenHeight: number, taskbarHeight: number): void {
    const nextW = Math.max(640, Math.round(screenWidth));
    const nextH = Math.max(80, Math.round(screenHeight));
    const nextTb = Math.max(36, Math.round(taskbarHeight));
    if (
      nextW === this.screenWidth &&
      nextH === this.screenHeight &&
      nextTb === this.taskbarHeight
    ) {
      return;
    }
    this.screenWidth = nextW;
    this.screenHeight = nextH;
    this.taskbarHeight = nextTb;
    this.worldSpan = Math.max(2600, nextW * 1.65);
    this.rebuildScatter();
    this.redrawGroundStrip();
    this.syncBiomeBackdropSprites(true);
  }

  private get riverSafeLeft(): number {
    return Math.max(360, Math.round(this.screenWidth * 0.28));
  }

  private rebuildScatter(): void {
    this.farLayer.removeChildren().forEach((c) => c.destroy());
    this.midLayer.removeChildren().forEach((c) => c.destroy());
    this.props = [];
    this.particles = [];

    const seedMap: Record<EnvironmentTheme, number> = {
      forest: 1337,
      cave: 4242,
      river: 9001,
      sakura: 7711,
      desert: 5521,
      frost: 8833,
      volcano: 6611,
      void: 9977,
      dungeon: 3141,
    };
    const rng = createRng(seedMap[this.activeTheme] ?? 1337);
    const set = this.texBank[this.activeTheme] ?? this.texBank.forest;
    const groundY = Math.round(this.screenHeight - 4);
    const isRiver = this.activeTheme === "river";

    // 1. Far backdrop silhouettes (soft alpha 0.38-0.45, strictly within 40px Taskbar)
    let x = 28 + rng() * 90;
    while (x < this.worldSpan - 40) {
      const tex = set.far[Math.floor(rng() * set.far.length)];
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 1);
      const scale = isRiver
        ? 0.68 + rng() * 0.2
        : this.activeTheme === "desert"
          ? 0.56 + rng() * 0.2
          : 0.44 + rng() * 0.24;
      sp.scale.set(rng() < 0.5 ? scale : -scale, scale);
      sp.y = isRiver ? this.screenHeight - 2 : groundY;
      sp.alpha = isRiver ? 0.55 : 0.42;
      this.farLayer.addChild(sp);
      this.props.push({ sprite: sp, worldX: x, parallax: 0.16, depth: "far" });
      x += isRiver
        ? 170 + rng() * 220
        : this.activeTheme === "desert"
          ? 240 + rng() * 280
          : 115 + rng() * 190;
    }

    // 2. Midground foreground details (clear & harmonious alpha 0.68-0.78, <= 34px tall)
    x = 65 + rng() * 110;
    while (x < this.worldSpan - 40) {
      const tex = set.mid[Math.floor(rng() * set.mid.length)];
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 1);
      const scale = isRiver ? 0.68 + rng() * 0.2 : 0.46 + rng() * 0.22;
      sp.scale.set(rng() < 0.5 ? scale : -scale, scale);
      sp.y = isRiver ? this.screenHeight - 1 : groundY + 1;
      sp.alpha = isRiver ? 0.72 : 0.76;
      this.midLayer.addChild(sp);
      this.props.push({ sprite: sp, worldX: x, parallax: 0.42, depth: "mid" });
      x += isRiver
        ? 210 + rng() * 260
        : rng() < 0.25
          ? 38 + rng() * 38
          : 135 + rng() * 220;
    }

    // 3. Theme-specific ambient particles (fireflies, crystal glints, embers, void motes, petals, snow)
    const count =
      this.activeTheme === "sakura" || this.activeTheme === "frost" ? 18 : isRiver ? 10 : 14;
    for (let i = 0; i < count; i++) {
      const minX = isRiver ? this.riverSafeLeft : 0;
      const px = minX + rng() * Math.max(200, this.screenWidth - minX);

      if (this.activeTheme === "sakura") {
        this.particles.push({
          x: px,
          y: groundY - 34 + rng() * 30,
          vx: 10 + rng() * 14,
          vy: 7 + rng() * 9,
          size: rng() < 0.5 ? 3 : 2,
          phase: rng() * Math.PI * 2,
          color: i % 2 === 0 ? 0xfbcfe8 : 0xf9a8d4,
          kind: "petal",
        });
      } else if (this.activeTheme === "frost") {
        this.particles.push({
          x: px,
          y: groundY - 34 + rng() * 30,
          vx: -6 + rng() * 12,
          vy: 9 + rng() * 11,
          size: rng() < 0.4 ? 3 : 2,
          phase: rng() * Math.PI * 2,
          color: i % 3 === 0 ? 0xbae6fd : 0xffffff,
          kind: "snow",
        });
      } else {
        const color =
          this.activeTheme === "forest"
            ? 0xfef08a
            : this.activeTheme === "cave"
              ? i % 2 === 0
                ? 0x7dd3fc
                : 0xd8b4fe
              : this.activeTheme === "desert"
                ? 0xfde68a
                : this.activeTheme === "volcano"
                  ? i % 2 === 0
                    ? 0xfb923c
                    : 0xfef08a
                  : this.activeTheme === "void"
                    ? i % 2 === 0
                      ? 0xc4b5fd
                      : 0xe879f9
                    : this.activeTheme === "dungeon"
                      ? i % 2 === 0
                        ? 0xfbbf24
                        : 0x38bdf8
                      : 0xa5f3fc;
        this.particles.push({
          x: px,
          y: isRiver ? this.screenHeight - 3 - rng() * 8 : groundY - 4 - rng() * 26,
          vx: isRiver ? 11 + rng() * 10 : this.activeTheme === "desert" ? 12 + rng() * 8 : (rng() - 0.5) * 10,
          vy: 0,
          size: 2,
          phase: rng() * Math.PI * 2,
          color,
          kind: "mote",
        });
      }
    }
  }

  private syncBiomeBackdropSprites(forceResize = false): void {
    const tex = spriteManager.getBiomeTextures(this.activeTheme);
    if (!tex.far && !tex.ground) return;
    if (!forceResize && this.loadedBgTheme === this.activeTheme) return;

    this.bgStripLayer.removeChildren().forEach((c) => c.destroy());
    this.farTiling = null;
    this.groundTiling = null;

    const bandH = this.activeTheme === "river" ? 20 : Math.max(40, Math.min(54, this.taskbarHeight + 6));
    const yBottom = Math.round(this.screenHeight);

    if (tex.far) {
      const scale = bandH / Math.max(1, tex.far.height);
      const ts = new TilingSprite({
        texture: tex.far,
        width: this.screenWidth,
        height: bandH,
      });
      ts.tileScale.set(scale, scale);
      ts.x = 0;
      ts.y = yBottom - bandH;
      ts.alpha = this.activeTheme === "river" ? 0.34 : 0.42;
      this.bgStripLayer.addChild(ts);
      this.farTiling = ts;
    }

    if (tex.ground) {
      // Ground strip artwork sits along the bottom ~22% of the 1280x548 texture
      const stripH = Math.max(48, Math.min(82, bandH + 18));
      const scale = stripH / Math.max(1, tex.ground.height);
      const gs = new TilingSprite({
        texture: tex.ground,
        width: this.screenWidth,
        height: stripH,
      });
      gs.tileScale.set(scale, scale);
      gs.x = 0;
      gs.y = yBottom - stripH;
      gs.alpha = this.activeTheme === "river" ? 0.55 : 0.85;
      this.bgStripLayer.addChild(gs);
      this.groundTiling = gs;
    }

    if (tex.far && tex.ground) {
      this.loadedBgTheme = this.activeTheme;
    }
    this.applyOpacityAndBrightness();
  }

  private redrawGroundStrip(): void {
    const g = this.groundStrip;
    g.clear();
    const y = this.screenHeight;
    const w = this.screenWidth;

    switch (this.activeTheme) {
      case "forest":
        g.rect(0, y - 6, w, 6).fill({ color: 0x26593b, alpha: 0.66 });
        g.rect(0, y - 8, w, 2).fill({ color: 0x7be396, alpha: 0.75 });
        break;
      case "cave":
        g.rect(0, y - 6, w, 6).fill({ color: 0x3b496b, alpha: 0.68 });
        g.rect(0, y - 8, w, 2).fill({ color: 0x93addb, alpha: 0.72 });
        break;
      case "river":
        // Slim 12px crystal-turquoise translucent water strip hugging the bottom edge
        g.rect(0, y - 12, w, 12).fill({ color: 0x0e7490, alpha: 0.40 });
        g.rect(0, y - 12, w, 2).fill({ color: 0x67e8f9, alpha: 0.62 });
        break;
      case "sakura":
        g.rect(0, y - 6, w, 6).fill({ color: 0x458c55, alpha: 0.65 });
        g.rect(0, y - 8, w, 2).fill({ color: 0xa7f3a0, alpha: 0.78 });
        break;
      case "desert":
        g.rect(0, y - 6, w, 6).fill({ color: 0xc98c44, alpha: 0.66 });
        g.rect(0, y - 8, w, 2).fill({ color: 0xfde68a, alpha: 0.72 });
        break;
      case "frost":
        g.rect(0, y - 6, w, 6).fill({ color: 0x8ec5ea, alpha: 0.66 });
        g.rect(0, y - 8, w, 2).fill({ color: 0xf0f9ff, alpha: 0.85 });
        break;
      case "volcano":
        g.rect(0, y - 6, w, 6).fill({ color: 0x3b2229, alpha: 0.72 });
        g.rect(0, y - 8, w, 2).fill({ color: 0xf97316, alpha: 0.76 });
        break;
      case "void":
        g.rect(0, y - 6, w, 6).fill({ color: 0x2e1a47, alpha: 0.72 });
        g.rect(0, y - 8, w, 2).fill({ color: 0xc084fc, alpha: 0.78 });
        break;
      case "dungeon":
        g.rect(0, y - 6, w, 6).fill({ color: 0x334155, alpha: 0.75 });
        g.rect(0, y - 8, w, 2).fill({ color: 0x94a3b8, alpha: 0.8 });
        break;
    }

    // Subtle diagonal warm sunlight shafts for Forest & Sakura (strictly inside 40px band)
    this.sunbeamGfx.clear();
    if (this.activeTheme === "forest" || this.activeTheme === "sakura") {
      const beamColor = this.activeTheme === "sakura" ? 0xfce7f3 : 0xfef9c3;
      const topY = y - 38;
      for (let bx = 180; bx < w - 120; bx += 360) {
        this.sunbeamGfx
          .beginPath()
          .moveTo(bx, topY)
          .lineTo(bx + 28, topY)
          .lineTo(bx + 10, y - 4)
          .lineTo(bx - 16, y - 4)
          .closePath()
          .fill({ color: beamColor, alpha: 0.11 });
      }
    }
  }

  update(dt: number, heroX: number): void {
    if (!this.container.visible) return;
    this.time += dt;
    if (this.loadedBgTheme !== this.activeTheme) {
      this.syncBiomeBackdropSprites();
    }

    const dx = heroX - this.lastHeroX;
    this.lastHeroX = heroX;

    const isRiver = this.activeTheme === "river";
    const safeLeft = isRiver ? this.riverSafeLeft : -60;
    const drift = isRiver ? 9 * dt : 1.5 * dt;
    this.cameraOffset += dx + drift;

    if (this.farTiling) {
      this.farTiling.tilePosition.x = -Math.round(this.cameraOffset * 0.12);
    }
    if (this.groundTiling) {
      this.groundTiling.tilePosition.x = -Math.round(this.cameraOffset * 0.45);
    }

    const span = this.worldSpan;
    for (const p of this.props) {
      let sx = (p.worldX - this.cameraOffset * p.parallax) % span;
      if (sx < -60) sx += span;
      if (sx > span - 60) sx -= span;
      p.sprite.x = Math.round(sx);
      p.sprite.visible = !isRiver || sx >= safeLeft;
    }

    const groundY = Math.round(this.screenHeight - 4);
    const bandTop = groundY - 34;

    this.particleGfx.clear();
    for (const m of this.particles) {
      if (m.kind === "petal" || m.kind === "snow") {
        m.x += (m.vx + Math.sin(this.time * 2.2 + m.phase) * 8) * dt;
        m.y += m.vy * dt;
        if (m.y > groundY - 2) {
          m.y = bandTop;
          m.x = (m.x + 137) % this.screenWidth;
        }
        if (m.x < 0) m.x = this.screenWidth - 4;
        if (m.x > this.screenWidth) m.x = 0;

        const alpha = m.kind === "petal" ? 0.78 : 0.82;
        if (m.kind === "petal") {
          this.particleGfx
            .rect(Math.round(m.x), Math.round(m.y), m.size, Math.max(1.5, m.size - 1))
            .fill({ color: m.color, alpha });
        } else {
          this.particleGfx
            .rect(Math.round(m.x), Math.round(m.y), m.size, m.size)
            .fill({ color: m.color, alpha });
        }
      } else {
        m.x += m.vx * dt;
        if (m.x < (isRiver ? safeLeft : 0)) m.x = this.screenWidth - 4;
        if (m.x > this.screenWidth) m.x = isRiver ? safeLeft : 0;
        const pulse = 0.35 + 0.45 * Math.abs(Math.sin(this.time * 2.4 + m.phase));
        const py =
          this.activeTheme === "forest" || this.activeTheme === "cave"
            ? m.y + Math.sin(this.time * 1.9 + m.phase) * 2.5
            : m.y;
        this.particleGfx.rect(Math.round(m.x), Math.round(py), m.size, m.size).fill({
          color: m.color,
          alpha: pulse,
        });
      }
    }
  }
}
