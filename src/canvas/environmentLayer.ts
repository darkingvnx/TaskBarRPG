import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { EnvironmentTheme } from "../types";

interface ScatteredProp {
  sprite: Sprite;
  worldX: number;
  parallax: number;
  depth: "far" | "mid";
}

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  phase: number;
  color: number;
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

function nearestTex(c: HTMLCanvasElement): Texture {
  const t = Texture.from(c);
  t.source.scaleMode = "nearest";
  return t;
}

// ============================================================================
// Dark Muted Prop Textures (Low saturation & contrast so Windows icons pop!)
// ============================================================================

function makeTreeTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(44, 52);
  const trunk = far ? "rgba(18, 25, 24, 0.55)" : "#1f1c1a";
  const trunkHi = far ? "rgba(25, 34, 32, 0.55)" : "#2d2824";
  const leafDk = far ? "rgba(15, 30, 26, 0.50)" : "#132920";
  const leafMid = far ? "rgba(21, 41, 34, 0.45)" : "#1b3a2c";
  const leafHi = far ? "rgba(28, 52, 42, 0.35)" : "#254c39";

  if (variant === 0) {
    // Broad ancient oak
    rect(ctx, 18, 18, 8, 34, trunk);
    rect(ctx, 19, 18, 3, 34, trunkHi);
    rect(ctx, 6, 8, 32, 16, leafDk);
    rect(ctx, 10, 4, 24, 12, leafMid);
    rect(ctx, 13, 6, 12, 5, leafHi);
  } else if (variant === 1) {
    // Tall dark pine
    rect(ctx, 20, 26, 5, 26, trunk);
    rect(ctx, 10, 22, 24, 10, leafDk);
    rect(ctx, 13, 14, 18, 10, leafMid);
    rect(ctx, 17, 6, 10, 10, leafHi);
  } else {
    // Low mossy shrub + rock
    rect(ctx, 8, 38, 28, 14, leafDk);
    rect(ctx, 11, 35, 20, 11, leafMid);
    rect(ctx, 14, 36, 9, 4, leafHi);
  }
  return nearestTex(c);
}

function makeCrystalTexture(variant: number, far: boolean): Texture {
  const [c, ctx] = makeCanvas(40, 48);
  const rock = far ? "rgba(20, 22, 34, 0.55)" : "#191c2b";
  const rockHi = far ? "rgba(30, 34, 52, 0.45)" : "#262b40";
  const cryDk = far
    ? "rgba(32, 56, 82, 0.45)"
    : variant === 1
      ? "#3b2358"
      : "#16465c";
  const cryMid = far
    ? "rgba(48, 84, 116, 0.40)"
    : variant === 1
      ? "#5b3582"
      : "#20647f";
  const cryHi = far
    ? "rgba(74, 118, 150, 0.35)"
    : variant === 1
      ? "#885cb0"
      : "#3c8ca8";

  if (variant === 2) {
    // Low dark cavern boulder
    rect(ctx, 6, 32, 28, 16, rock);
    rect(ctx, 10, 28, 18, 12, rockHi);
  } else {
    // Asymmetric cluster of muted crystals
    rect(ctx, 8, 36, 24, 12, rock);
    rect(ctx, 16, 18, 7, 24, cryDk);
    rect(ctx, 17, 16, 4, 20, cryMid);
    rect(ctx, 18, 17, 2, 10, cryHi);

    rect(ctx, 10, 26, 6, 16, cryDk);
    rect(ctx, 11, 25, 3, 12, cryMid);

    rect(ctx, 24, 24, 6, 18, cryDk);
    rect(ctx, 25, 23, 3, 12, cryHi);
  }
  return nearestTex(c);
}

function makeRiverTexture(variant: number, far: boolean): Texture {
  // Compact 12px-16px decorations for River so Windows Taskbar icons stay 100% clear
  const [c, ctx] = makeCanvas(28, 18);
  if (far) {
    // Subtle dark ripple crest
    rect(ctx, 4, 13, 18, 2, "rgba(56, 148, 196, 0.32)");
    rect(ctx, 9, 11, 8, 2, "rgba(125, 211, 252, 0.25)");
  } else if (variant === 0) {
    // Mini floating lotus leaf + pink blossom bud (compact 14x10)
    rect(ctx, 6, 12, 16, 4, "#144935");
    rect(ctx, 8, 11, 12, 3, "#1f6a4d");
    rect(ctx, 12, 8, 4, 3, "#d98cb3");
    rect(ctx, 13, 7, 2, 2, "#f5d0e6");
  } else if (variant === 1) {
    // Mini low wooden bridge pier (compact 16px tall)
    rect(ctx, 6, 8, 16, 3, "#3b291e");
    rect(ctx, 7, 8, 14, 1, "#573d2d");
    rect(ctx, 8, 10, 3, 8, "#291c15");
    rect(ctx, 17, 10, 3, 8, "#291c15");
  } else {
    // Gentle white water foam patch
    rect(ctx, 6, 13, 10, 2, "rgba(186, 230, 253, 0.42)");
    rect(ctx, 14, 15, 7, 2, "rgba(125, 211, 252, 0.32)");
  }
  return nearestTex(c);
}

/**
 * Natural, procedurally scattered Parallax Taskbar Environment with a dark muted palette.
 * River mode keeps a slim 12px translucent water strip (alpha ~0.38) hugging the bottom edge
 * and avoids the left pinned Taskbar icon area completely.
 */
export class EnvironmentLayer {
  public readonly container = new Container();

  private farLayer = new Container();
  private midLayer = new Container();
  private groundStrip = new Graphics();
  private moteGfx = new Graphics();

  private props: ScatteredProp[] = [];
  private motes: AmbientMote[] = [];

  private activeTheme: EnvironmentTheme = "forest";
  private screenWidth = 1920;
  private screenHeight = 1080;
  private taskbarHeight = 48;
  private worldSpan = 2600;
  private cameraOffset = 0;
  private lastHeroX = 180;
  private time = 0;

  private texBank: Record<EnvironmentTheme, { far: Texture[]; mid: Texture[] }>;

  constructor(screenWidth: number, screenHeight: number, taskbarHeight: number) {
    this.screenWidth = Math.max(640, screenWidth);
    this.screenHeight = Math.max(200, screenHeight);
    this.taskbarHeight = Math.max(36, taskbarHeight);
    this.worldSpan = Math.max(2600, this.screenWidth * 1.65);

    this.texBank = {
      forest: {
        far: [0, 1, 2].map((v) => makeTreeTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeTreeTexture(v, false)),
      },
      cave: {
        far: [0, 1, 2].map((v) => makeCrystalTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeCrystalTexture(v, false)),
      },
      river: {
        far: [0, 1, 2].map((v) => makeRiverTexture(v, true)),
        mid: [0, 1, 2].map((v) => makeRiverTexture(v, false)),
      },
    };

    this.container.addChild(this.farLayer, this.midLayer, this.groundStrip, this.moteGfx);
    this.rebuildScatter();
    this.redrawGroundStrip();
  }

  setTheme(theme: EnvironmentTheme): void {
    if (this.activeTheme === theme) return;
    this.activeTheme = theme;
    this.rebuildScatter();
    this.redrawGroundStrip();
  }

  setSettings(visible: boolean, opacity: number): void {
    this.container.visible = visible && opacity > 0.01;
    // Keep River extra translucent so Windows Taskbar icons always stay crystal clear
    const effOpacity =
      this.activeTheme === "river" ? Math.min(opacity, 0.45) : opacity;
    this.container.alpha = Math.max(0, Math.min(1, effOpacity));
  }

  resize(screenWidth: number, screenHeight: number, taskbarHeight: number): void {
    const nextW = Math.max(640, Math.round(screenWidth));
    const nextH = Math.max(200, Math.round(screenHeight));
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
  }

  private get riverSafeLeft(): number {
    return Math.max(360, Math.round(this.screenWidth * 0.28));
  }

  private rebuildScatter(): void {
    this.farLayer.removeChildren().forEach((c) => c.destroy());
    this.midLayer.removeChildren().forEach((c) => c.destroy());
    this.props = [];
    this.motes = [];

    const seedBase =
      this.activeTheme === "forest" ? 1337 : this.activeTheme === "cave" ? 4242 : 9001;
    const rng = createRng(seedBase);
    const set = this.texBank[this.activeTheme];
    const groundY = Math.round(this.screenHeight - 4);
    const isRiver = this.activeTheme === "river";

    // 1. Far backdrop silhouettes — strictly within 40px Taskbar height (<= 34px above groundY)
    let x = 24 + rng() * 90;
    while (x < this.worldSpan - 40) {
      const tex = set.far[Math.floor(rng() * set.far.length)];
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 1);
      const scale = isRiver ? 0.65 + rng() * 0.2 : 0.42 + rng() * 0.26;
      sp.scale.set(rng() < 0.5 ? scale : -scale, scale);
      sp.y = isRiver ? this.screenHeight - 2 : groundY;
      sp.alpha = isRiver ? 0.45 : 0.65;
      this.farLayer.addChild(sp);
      this.props.push({ sprite: sp, worldX: x, parallax: 0.16, depth: "far" });
      x += isRiver ? 170 + rng() * 240 : 105 + rng() * 195;
    }

    // 2. Midground organic props — strictly within 40px Taskbar band
    x = 65 + rng() * 110;
    while (x < this.worldSpan - 40) {
      const tex = set.mid[Math.floor(rng() * set.mid.length)];
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 1);
      const scale = isRiver ? 0.65 + rng() * 0.2 : 0.44 + rng() * 0.24;
      sp.scale.set(rng() < 0.5 ? scale : -scale, scale);
      sp.y = isRiver ? this.screenHeight - 1 : groundY + 1;
      sp.alpha = isRiver ? 0.62 : 0.8;
      this.midLayer.addChild(sp);
      this.props.push({ sprite: sp, worldX: x, parallax: 0.42, depth: "mid" });
      x += isRiver
        ? 220 + rng() * 280
        : rng() < 0.25
          ? 34 + rng() * 36
          : 135 + rng() * 230;
    }

    // 3. Subtle ambient motes — strictly inside the 40px Taskbar height (12px for River)
    const moteCount = isRiver ? 10 : 12;
    for (let i = 0; i < moteCount; i++) {
      const color =
        this.activeTheme === "forest"
          ? 0xbfa858
          : this.activeTheme === "cave"
            ? i % 2 === 0
              ? 0x4b8ea8
              : 0x8661ab
            : 0x93c5fd;
      const minX = isRiver ? this.riverSafeLeft : 0;
      this.motes.push({
        x: minX + rng() * Math.max(200, this.screenWidth - minX),
        y: isRiver
          ? this.screenHeight - 3 - rng() * 8
          : groundY - 4 - rng() * 26,
        vx: isRiver ? 10 + rng() * 10 : (rng() - 0.5) * 10,
        phase: rng() * Math.PI * 2,
        color,
      });
    }
  }

  private redrawGroundStrip(): void {
    const g = this.groundStrip;
    g.clear();
    const y = this.screenHeight;
    if (this.activeTheme === "forest") {
      g.rect(0, y - 5, this.screenWidth, 5).fill({ color: 0x121814, alpha: 0.68 });
      g.rect(0, y - 7, this.screenWidth, 2).fill({ color: 0x1e3828, alpha: 0.68 });
    } else if (this.activeTheme === "cave") {
      g.rect(0, y - 5, this.screenWidth, 5).fill({ color: 0x11131e, alpha: 0.72 });
      g.rect(0, y - 7, this.screenWidth, 2).fill({ color: 0x262d42, alpha: 0.68 });
    } else {
      // River: slim 12px translucent water strip hugging the very bottom edge (alpha ~0.38)
      g.rect(0, y - 12, this.screenWidth, 12).fill({ color: 0x0c4a6e, alpha: 0.38 });
      g.rect(0, y - 12, this.screenWidth, 2).fill({ color: 0x38bdf8, alpha: 0.35 });
    }
  }

  update(dt: number, heroX: number): void {
    if (!this.container.visible) return;
    this.time += dt;

    const dx = heroX - this.lastHeroX;
    this.lastHeroX = heroX;

    const isRiver = this.activeTheme === "river";
    const safeLeft = isRiver ? this.riverSafeLeft : -60;
    const drift = isRiver ? 9 * dt : 1.5 * dt;
    this.cameraOffset += dx + drift;

    const span = this.worldSpan;
    for (const p of this.props) {
      let sx = (p.worldX - this.cameraOffset * p.parallax) % span;
      if (sx < -60) sx += span;
      if (sx > span - 60) sx -= span;
      p.sprite.x = Math.round(sx);
      // Avoid placing River decorative props over pinned Windows Taskbar icons on the left
      p.sprite.visible = !isRiver || sx >= safeLeft;
    }

    this.moteGfx.clear();
    for (const m of this.motes) {
      m.x += m.vx * dt;
      if (m.x < (isRiver ? safeLeft : 0)) m.x = this.screenWidth - 4;
      if (m.x > this.screenWidth) m.x = isRiver ? safeLeft : 0;
      const pulse = 0.2 + 0.4 * Math.abs(Math.sin(this.time * 2.2 + m.phase));
      const py =
        this.activeTheme === "forest"
          ? m.y + Math.sin(this.time * 1.8 + m.phase) * 3
          : m.y;
      this.moteGfx.rect(Math.round(m.x), Math.round(py), 2, 2).fill({
        color: m.color,
        alpha: pulse,
      });
    }
  }
}
