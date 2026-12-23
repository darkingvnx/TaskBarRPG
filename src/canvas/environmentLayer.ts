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
  const [c, ctx] = makeCanvas(44, 48);
  if (far) {
    // Muted distant hill / misty reeds
    rect(ctx, 4, 24, 36, 24, "rgba(20, 29, 48, 0.48)");
    rect(ctx, 12, 18, 20, 12, "rgba(28, 40, 64, 0.42)");
  } else if (variant === 0) {
    // Weathered wooden bridge post with subtle warm lantern
    rect(ctx, 19, 18, 5, 30, "#291c15");
    rect(ctx, 20, 18, 2, 28, "#3e2b20");
    rect(ctx, 19, 14, 5, 4, "#856228");
    rect(ctx, 20, 15, 3, 2, "#c9a452");
  } else if (variant === 1) {
    // Dark marsh reeds
    rect(ctx, 14, 24, 2, 24, "#1a3335");
    rect(ctx, 19, 20, 2, 28, "#224244");
    rect(ctx, 24, 26, 2, 22, "#1a3335");
  } else {
    // Low mossy river stone
    rect(ctx, 10, 36, 22, 12, "#1c2836");
    rect(ctx, 13, 35, 14, 5, "#2b3b4e");
  }
  return nearestTex(c);
}

/**
 * Natural, procedurally scattered Parallax Taskbar Environment with a dark muted palette
 * (so it never visually competes with Windows icons or glowing RPG characters/VFX).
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
    this.container.alpha = Math.max(0, Math.min(1, opacity));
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

  private rebuildScatter(): void {
    this.farLayer.removeChildren().forEach((c) => c.destroy());
    this.midLayer.removeChildren().forEach((c) => c.destroy());
    this.props = [];
    this.motes = [];

    const seedBase =
      this.activeTheme === "forest" ? 1337 : this.activeTheme === "cave" ? 4242 : 9001;
    const rng = createRng(seedBase);
    const set = this.texBank[this.activeTheme];
    const groundY = this.screenHeight - 2;

    // 1. Far muted backdrop silhouettes — irregular spacing & varied sizes
    let x = 20 + rng() * 90;
    while (x < this.worldSpan - 40) {
      const tex = set.far[Math.floor(rng() * set.far.length)];
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 1);
      const scale = 0.65 + rng() * 0.55; // small, medium, large variety
      sp.scale.set(rng() < 0.5 ? scale : -scale, scale);
      sp.y = groundY - 2;
      sp.alpha = 0.72;
      this.farLayer.addChild(sp);
      this.props.push({ sprite: sp, worldX: x, parallax: 0.16, depth: "far" });
      x += 95 + rng() * 195; // organic gaps — never evenly tiled!
    }

    // 2. Midground organic props — clustered loosely with clear breathing room for Taskbar icons
    x = 55 + rng() * 110;
    while (x < this.worldSpan - 40) {
      const tex = set.mid[Math.floor(rng() * set.mid.length)];
      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 1);
      const scale = 0.55 + rng() * 0.55;
      sp.scale.set(rng() < 0.5 ? scale : -scale, scale);
      sp.y = groundY;
      sp.alpha = 0.85;
      this.midLayer.addChild(sp);
      this.props.push({ sprite: sp, worldX: x, parallax: 0.42, depth: "mid" });
      // Occasional natural pair cluster, otherwise wide open breathing gap
      x += rng() < 0.25 ? 28 + rng() * 34 : 130 + rng() * 230;
    }

    // 3. Subtle low-contrast ambient motes (dim fireflies / soft crystal glints / water foam)
    const moteCount = 14;
    for (let i = 0; i < moteCount; i++) {
      const color =
        this.activeTheme === "forest"
          ? 0xbfa858
          : this.activeTheme === "cave"
            ? i % 2 === 0
              ? 0x4b8ea8
              : 0x8661ab
            : 0x6ba5c4;
      this.motes.push({
        x: rng() * this.screenWidth,
        y:
          this.activeTheme === "river"
            ? groundY - 2 - rng() * 7
            : groundY - 8 - rng() * Math.max(24, this.taskbarHeight - 10),
        vx: this.activeTheme === "river" ? 10 + rng() * 12 : (rng() - 0.5) * 10,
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
      g.rect(0, y - 6, this.screenWidth, 6).fill({ color: 0x121814, alpha: 0.72 });
      g.rect(0, y - 8, this.screenWidth, 2).fill({ color: 0x1e3828, alpha: 0.72 });
    } else if (this.activeTheme === "cave") {
      g.rect(0, y - 6, this.screenWidth, 6).fill({ color: 0x11131e, alpha: 0.75 });
      g.rect(0, y - 8, this.screenWidth, 2).fill({ color: 0x262d42, alpha: 0.72 });
    } else {
      g.rect(0, y - 8, this.screenWidth, 8).fill({ color: 0x0d2638, alpha: 0.72 });
      g.rect(0, y - 9, this.screenWidth, 2).fill({ color: 0x1c4a66, alpha: 0.68 });
    }
  }

  update(dt: number, heroX: number): void {
    if (!this.container.visible) return;
    this.time += dt;

    const dx = heroX - this.lastHeroX;
    this.lastHeroX = heroX;

    const drift = this.activeTheme === "river" ? 10 * dt : 1.5 * dt;
    this.cameraOffset += dx + drift;

    const span = this.worldSpan;
    for (const p of this.props) {
      let sx = (p.worldX - this.cameraOffset * p.parallax) % span;
      if (sx < -60) sx += span;
      if (sx > span - 60) sx -= span;
      p.sprite.x = Math.round(sx);
    }

    // Subtle ambient particles
    this.moteGfx.clear();
    for (const m of this.motes) {
      m.x += m.vx * dt;
      if (m.x < 0) m.x += this.screenWidth;
      if (m.x > this.screenWidth) m.x -= this.screenWidth;
      const pulse = 0.2 + 0.45 * Math.abs(Math.sin(this.time * 2.2 + m.phase));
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
