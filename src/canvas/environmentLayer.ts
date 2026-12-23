import { Container, Graphics, Texture, TilingSprite } from "pixi.js";
import type { EnvironmentTheme } from "../types";

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  size: number;
  color: number;
}

function makeTileCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function fill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function tileTexture(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = "nearest";
  return tex;
}

function buildForestTextures(): { far: Texture; mid: Texture; ground: Texture } {
  // Far ancient tree silhouettes (256x48)
  const [farC, farCtx] = makeTileCanvas(256, 48);
  for (let i = 0; i < 6; i++) {
    const tx = i * 44 + ((i * 13) % 14);
    fill(farCtx, tx + 6, 12, 8, 36, "rgba(15, 42, 28, 0.55)");
    fill(farCtx, tx - 2, 4, 24, 14, "rgba(20, 62, 38, 0.55)");
    fill(farCtx, tx + 2, 0, 16, 8, "rgba(26, 78, 46, 0.45)");
  }

  // Mid mossy ancient tree trunks & bushes (192x48)
  const [midC, midCtx] = makeTileCanvas(192, 48);
  const trunks = [18, 86, 148];
  for (const tx of trunks) {
    fill(midCtx, tx, 8, 12, 36, "#2c1f18");
    fill(midCtx, tx + 2, 8, 4, 36, "#463125");
    fill(midCtx, tx + 3, 22, 6, 4, "#22c55e"); // moss patch
    fill(midCtx, tx - 10, 0, 32, 13, "#14532d");
    fill(midCtx, tx - 6, 2, 24, 8, "#166534");
    fill(midCtx, tx - 2, 3, 12, 4, "#22c55e");
  }
  // Low bushes
  for (let bx = 48; bx < 180; bx += 64) {
    fill(midCtx, bx, 34, 18, 9, "#14532d");
    fill(midCtx, bx + 2, 32, 14, 7, "#15803d");
    fill(midCtx, bx + 5, 33, 6, 3, "#4ade80");
  }

  // Ground lush grass strip clinging to bottom taskbar edge (128x48)
  const [gC, gCtx] = makeTileCanvas(128, 48);
  fill(gCtx, 0, 42, 128, 6, "#1f1812");
  fill(gCtx, 0, 39, 128, 4, "#15803d");
  fill(gCtx, 0, 38, 128, 2, "#22c55e");
  for (let gx = 0; gx < 128; gx += 6) {
    const h = gx % 12 === 0 ? 4 : 2;
    fill(gCtx, gx, 38 - h, 2, h, "#4ade80");
    if (gx % 24 === 6) {
      fill(gCtx, gx + 1, 35, 2, 2, "#facc15"); // tiny wildflower
    }
  }

  return {
    far: tileTexture(farC),
    mid: tileTexture(midC),
    ground: tileTexture(gC),
  };
}

function buildCaveTextures(): { far: Texture; mid: Texture; ground: Texture } {
  // Far dark cavern rock arches & stalactites (256x48)
  const [farC, farCtx] = makeTileCanvas(256, 48);
  for (let x = 0; x < 256; x += 32) {
    const sh = 6 + ((x * 7) % 10);
    fill(farCtx, x + 4, 0, 10, sh, "rgba(30, 27, 52, 0.7)");
    fill(farCtx, x + 7, sh, 4, 4, "rgba(49, 46, 89, 0.7)");
    fill(farCtx, x, 24, 28, 24, "rgba(22, 24, 42, 0.55)");
  }

  // Mid glowing crystal clusters (192x48)
  const [midC, midCtx] = makeTileCanvas(192, 48);
  const crystals: [number, string, string][] = [
    [22, "#0284c7", "#7dd3fc"],
    [82, "#9333ea", "#e879f9"],
    [142, "#0891b2", "#67e8f9"],
  ];
  for (const [cx, base, hi] of crystals) {
    fill(midCtx, cx - 5, 30, 18, 12, "#1e293b");
    fill(midCtx, cx, 22, 6, 18, base);
    fill(midCtx, cx + 1, 20, 3, 14, hi);
    fill(midCtx, cx - 4, 27, 4, 12, base);
    fill(midCtx, cx + 7, 26, 5, 13, base);
    fill(midCtx, cx + 8, 25, 2, 9, hi);
  }

  // Ground rocky stone tiles (128x48)
  const [gC, gCtx] = makeTileCanvas(128, 48);
  fill(gCtx, 0, 40, 128, 8, "#111827");
  fill(gCtx, 0, 39, 128, 3, "#334155");
  for (let sx = 0; sx < 128; sx += 16) {
    fill(gCtx, sx + 1, 41, 13, 5, "#1e293b");
    fill(gCtx, sx + 2, 40, 10, 2, "#475569");
    if (sx % 32 === 0) {
      fill(gCtx, sx + 6, 38, 3, 2, "#38bdf8");
    }
  }

  return {
    far: tileTexture(farC),
    mid: tileTexture(midC),
    ground: tileTexture(gC),
  };
}

function buildRiverTextures(): { far: Texture; mid: Texture; ground: Texture } {
  // Far misty mountains & reeds (256x48)
  const [farC, farCtx] = makeTileCanvas(256, 48);
  for (let x = 0; x < 256; x += 64) {
    fill(farCtx, x + 8, 14, 36, 26, "rgba(30, 41, 74, 0.5)");
    fill(farCtx, x + 16, 8, 20, 10, "rgba(51, 65, 110, 0.45)");
  }

  // Mid mini wooden bridge pillars & railings (192x48)
  const [midC, midCtx] = makeTileCanvas(192, 48);
  // Handrail bar
  fill(midCtx, 0, 27, 192, 2, "#78350f");
  fill(midCtx, 0, 26, 192, 1, "#b45309");
  // Wooden posts & lanterns
  for (let px = 12; px < 192; px += 48) {
    fill(midCtx, px, 22, 4, 22, "#451a03");
    fill(midCtx, px + 1, 22, 2, 20, "#92400e");
    // Tiny warm lantern
    fill(midCtx, px, 18, 4, 4, "#fbbf24");
    fill(midCtx, px + 1, 19, 2, 2, "#fef08a");
  }
  // Wooden bridge deck planks
  fill(midCtx, 0, 35, 192, 4, "#78350f");
  for (let x = 0; x < 192; x += 10) {
    fill(midCtx, x + 1, 35, 8, 2, "#b45309");
  }

  // Ground shimmering mystic river surface (128x48)
  const [gC, gCtx] = makeTileCanvas(128, 48);
  fill(gCtx, 0, 39, 128, 9, "#0c4a6e");
  fill(gCtx, 0, 40, 128, 4, "#0284c7");
  for (let wx = 0; wx < 128; wx += 16) {
    fill(gCtx, wx + 2, 40, 8, 2, "#38bdf8");
    fill(gCtx, wx + 10, 43, 5, 1, "#bae6fd");
  }

  return {
    far: tileTexture(farC),
    mid: tileTexture(midC),
    ground: tileTexture(gC),
  };
}

/**
 * Multi-layered Parallax Taskbar Environment with ambient particles
 * (Fireflies in Forest, Crystal glints in Cave, Water foam/ripples in River).
 */
export class EnvironmentLayer {
  public readonly container = new Container();

  private farTile: TilingSprite;
  private midTile: TilingSprite;
  private groundTile: TilingSprite;
  private particleGfx = new Graphics();

  private themes: Record<EnvironmentTheme, { far: Texture; mid: Texture; ground: Texture }>;
  private activeTheme: EnvironmentTheme = "forest";
  private width = 1280;
  private height = 48;
  private particles: AmbientParticle[] = [];
  private time = 0;
  private lastHeroX = 180;

  constructor(width: number, height: number) {
    this.width = Math.max(320, width);
    this.height = Math.max(36, height);

    this.themes = {
      forest: buildForestTextures(),
      cave: buildCaveTextures(),
      river: buildRiverTextures(),
    };

    const initial = this.themes.forest;
    this.farTile = new TilingSprite({ texture: initial.far, width: this.width, height: 48 });
    this.midTile = new TilingSprite({ texture: initial.mid, width: this.width, height: 48 });
    this.groundTile = new TilingSprite({ texture: initial.ground, width: this.width, height: 48 });

    this.container.addChild(this.farTile, this.midTile, this.groundTile, this.particleGfx);
    this.alignToBottom();
    this.seedParticles();
  }

  private alignToBottom(): void {
    const y = Math.round(this.height - 48);
    this.farTile.y = y;
    this.midTile.y = y;
    this.groundTile.y = y;
  }

  setTheme(theme: EnvironmentTheme): void {
    if (this.activeTheme === theme) return;
    this.activeTheme = theme;
    const set = this.themes[theme] ?? this.themes.forest;
    this.farTile.texture = set.far;
    this.midTile.texture = set.mid;
    this.groundTile.texture = set.ground;
    this.seedParticles();
  }

  setSettings(visible: boolean, opacity: number): void {
    this.container.visible = visible && opacity > 0.01;
    this.container.alpha = Math.max(0, Math.min(1, opacity));
  }

  resize(width: number, height: number): void {
    this.width = Math.max(320, Math.round(width));
    this.height = Math.max(36, Math.round(height));
    this.farTile.width = this.width;
    this.midTile.width = this.width;
    this.groundTile.width = this.width;
    this.alignToBottom();
  }

  private seedParticles(): void {
    this.particles = [];
    const count = 20;
    for (let i = 0; i < count; i++) {
      const color =
        this.activeTheme === "forest"
          ? i % 2 === 0
            ? 0xfef08a
            : 0x86efac
          : this.activeTheme === "cave"
            ? i % 2 === 0
              ? 0x7dd3fc
              : 0xe879f9
            : i % 2 === 0
              ? 0xbae6fd
              : 0xffffff;
      this.particles.push({
        x: Math.random() * this.width,
        y:
          this.activeTheme === "river"
            ? this.height - 3 - Math.random() * 10
            : 6 + Math.random() * Math.max(20, this.height - 14),
        vx:
          this.activeTheme === "river"
            ? 14 + Math.random() * 16
            : (Math.random() - 0.5) * 14,
        vy: this.activeTheme === "cave" ? 0 : (Math.random() - 0.5) * 6,
        phase: Math.random() * Math.PI * 2,
        size: this.activeTheme === "river" ? 2 : 2,
        color,
      });
    }
  }

  update(dt: number, heroX: number): void {
    if (!this.container.visible) return;
    this.time += dt;

    const dx = heroX - this.lastHeroX;
    this.lastHeroX = heroX;

    // Smooth parallax scroll coupled to hero movement + subtle ambient river current
    const ambientDrift = this.activeTheme === "river" ? 18 * dt : 2.5 * dt;
    this.farTile.tilePosition.x -= dx * 0.14 + ambientDrift * 0.25;
    this.midTile.tilePosition.x -= dx * 0.36 + ambientDrift * 0.45;
    this.groundTile.tilePosition.x -=
      this.activeTheme === "river" ? 26 * dt + dx * 0.55 : dx * 0.65;

    // Render lightweight ambient pixel particles (fireflies / crystal sparkles / water foam)
    this.particleGfx.clear();
    for (const p of this.particles) {
      p.x += p.vx * dt;
      if (p.x < 0) p.x += this.width;
      if (p.x > this.width) p.x -= this.width;

      const pulse = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 2.6 + p.phase));
      const py =
        this.activeTheme === "forest"
          ? p.y + Math.sin(this.time * 2 + p.phase) * 3.5
          : this.activeTheme === "river"
            ? this.height - 5 + Math.sin(this.time * 4 + p.phase) * 1.5
            : p.y;

      this.particleGfx
        .rect(Math.round(p.x), Math.round(py), p.size, p.size)
        .fill({ color: p.color, alpha: pulse });
    }
  }
}
