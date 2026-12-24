import { Container, Graphics } from "pixi.js";
import type { MonsterSkillKind } from "../types";
import { ObjectPool } from "./objectPool";

interface SparkParticle {
  gfx: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  baseAlpha: number;
}

type AftermathKind = "scorch" | "frost" | "poison" | "holy";

interface GroundAftermath {
  gfx: Graphics;
  x: number;
  radius: number;
  kind: AftermathKind;
  life: number;
  maxLife: number;
  seed: number;
}

interface LevelUpPillar {
  gfx: Graphics;
  x: number;
  life: number;
  maxLife: number;
}

interface ActiveSkillVfx {
  gfx: Graphics;
  vfxType: string;
  casterX: number;
  targetX: number;
  life: number;
  maxLife: number;
  isUltimate: boolean;
  seed: number;
  impactFired: boolean;
}

interface ActiveMonsterSkillVfx {
  gfx: Graphics;
  kind: MonsterSkillKind;
  color: number;
  fromX: number;
  targetX: number;
  aoeRadius: number;
  isBossUlt: boolean;
  life: number;
  maxLife: number;
  seed: number;
}

const MAX_SPARK_PARTICLES = 40;

function parseHexColor(hex: string): number {
  const clean = hex.replace(/^#/, "");
  const n = Number.parseInt(clean, 16);
  return Number.isFinite(n) ? n : 0xf43f5e;
}

function seededRand(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * v4.1 Calm & Compact VFX System:
 * - Designed for the compact 110px bottom overlay strip (no full-screen canvas bloat).
 * - Strict coordinate sanitization: NO beam, projectile, arrow, or bolt may ever originate from (0, 0).
 *   All sky/falling effects start locally directly above the target (`target.x ± 25`, `y = 5`).
 * - Normal skills, monster skills, sparks & aftermath use normal blend mode with soft harmonious
 *   alpha (0.45 - 0.65) and 55%-65% compact scale to avoid distracting desktop work.
 * - Gentle `add` glow (`alpha <= 0.35`) is reserved exclusively for Ultimates and Level Up pillars.
 * - Hard-capped 40-particle Object Pool & Focus Mode ("Chế độ Tập trung") to disable large VFX.
 */
export class VfxSystem {
  public readonly container = new Container();

  private aftermathLayer = new Container();
  private ultimateLayer = new Container();
  private normalLayer = new Container();
  private sparkLayer = new Container();

  private vfxPool: ObjectPool<ActiveSkillVfx>;
  private monsterVfxPool: ObjectPool<ActiveMonsterSkillVfx>;
  private sparkPool: ObjectPool<SparkParticle>;
  private aftermathPool: ObjectPool<GroundAftermath>;
  private levelPillars: LevelUpPillar[] = [];

  private screenWidth = 1920;
  private screenHeight = 110;

  private fullscreenEnabled = true;
  private vfxOpacity = 0.3;
  private focusMode = false;

  constructor(width: number, height: number, _taskbarHeight: number) {
    this.screenWidth = Math.max(320, width);
    this.screenHeight = Math.max(80, height);

    this.container.addChild(
      this.aftermathLayer,
      this.ultimateLayer,
      this.normalLayer,
      this.sparkLayer
    );

    this.vfxPool = new ObjectPool<ActiveSkillVfx>(
      10,
      24,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "normal";
        gfx.visible = false;
        this.normalLayer.addChild(gfx);
        return {
          gfx,
          vfxType: "slash_wave",
          casterX: 100,
          targetX: 120,
          life: 0,
          maxLife: 0.48,
          isUltimate: false,
          seed: 1,
          impactFired: false,
        };
      },
      (node) => {
        node.gfx.clear();
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.gfx.blendMode = "normal";
        node.life = 0;
        node.impactFired = false;
      }
    );

    this.monsterVfxPool = new ObjectPool<ActiveMonsterSkillVfx>(
      8,
      20,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "normal";
        gfx.visible = false;
        this.normalLayer.addChild(gfx);
        return {
          gfx,
          kind: "melee_slam",
          color: 0xf43f5e,
          fromX: 100,
          targetX: 120,
          aoeRadius: 40,
          isBossUlt: false,
          life: 0,
          maxLife: 0.45,
          seed: 1,
        };
      },
      (node) => {
        node.gfx.clear();
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.gfx.blendMode = "normal";
        node.life = 0;
      }
    );

    // Strictly capped at 40 pooled particles to keep RAM/CPU ultra-light
    this.sparkPool = new ObjectPool<SparkParticle>(
      12,
      MAX_SPARK_PARTICLES,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "normal";
        gfx.visible = false;
        this.sparkLayer.addChild(gfx);
        return {
          gfx,
          x: 100,
          y: 80,
          vx: 0,
          vy: 0,
          life: 0,
          maxLife: 0.28,
          size: 2.0,
          gravity: 300,
          baseAlpha: 0.58,
        };
      },
      (p) => {
        p.gfx.clear();
        p.gfx.visible = false;
        p.life = 0;
      }
    );

    this.aftermathPool = new ObjectPool<GroundAftermath>(
      4,
      10,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "normal";
        gfx.visible = false;
        this.aftermathLayer.addChild(gfx);
        return {
          gfx,
          x: 100,
          radius: 18,
          kind: "scorch",
          life: 0,
          maxLife: 1.25,
          seed: 1,
        };
      },
      (m) => {
        m.gfx.clear();
        m.gfx.visible = false;
        m.life = 0;
      }
    );
  }

  resize(width: number, height: number, _taskbarHeight: number): void {
    this.screenWidth = Math.max(320, width);
    this.screenHeight = Math.max(80, height);
  }

  setSettings(fullscreenEnabled: boolean, vfxOpacity: number, focusMode = false): void {
    this.fullscreenEnabled = fullscreenEnabled;
    this.vfxOpacity = Math.max(0.1, Math.min(0.8, vfxOpacity));
    const wasFocus = this.focusMode;
    this.focusMode = focusMode;
    if (focusMode && !wasFocus) {
      // Immediately clear active large/aftermath VFX when Focus Mode is enabled
      this.aftermathPool.clear();
      this.clearLevelPillars();
    }
  }

  private clearLevelPillars(): void {
    for (const lp of this.levelPillars) {
      this.ultimateLayer.removeChild(lp.gfx);
      lp.gfx.destroy();
    }
    this.levelPillars = [];
  }

  private clampX(x: number): number {
    const maxX = Math.max(40, this.screenWidth - 20);
    return Math.max(20, Math.min(maxX, x));
  }

  private isValidCoord(v: number): boolean {
    return Number.isFinite(v) && v > 1;
  }

  /**
   * Resolves a safe `(fromX, toX)` pair so no effect can ever draw from `(0, 0)`.
   * Returns `null` if neither endpoint has a valid screen coordinate.
   */
  private sanitizeEndpoints(a: number, b: number): [number, number] | null {
    const aOk = this.isValidCoord(a);
    const bOk = this.isValidCoord(b);
    if (!aOk && !bOk) return null;
    const safeA = this.clampX(aOk ? a : b);
    const safeB = this.clampX(bOk ? b : a);
    return [safeA, safeB];
  }

  private get groundY(): number {
    return Math.round(this.screenHeight - 4);
  }

  /**
   * Top Y start for any falling effect inside the compact 110px combat band:
   * - When window height is 110px (`groundY = 106`): equals `5`.
   * - When Popup expands window to 310px (`groundY = 306`): stays in the bottom 110px strip
   *   (`205`) so spells never shoot across the open Popup UI or from `(0, 0)`.
   */
  private get stripTopY(): number {
    return Math.max(5, this.groundY - 101);
  }

  /**
   * Gentle glow cap for Ultimates & Level-Up pillars (`<= 0.35`).
   */
  private get safeUltAlpha(): number {
    return Math.max(0.12, Math.min(0.35, this.vfxOpacity));
  }

  /**
   * Bursts compact, soft pooled sparks (hard-capped at 40 particles total).
   */
  spawnHitSparks(
    x: number,
    y: number,
    isCrit: boolean,
    customColor?: number,
    customCount?: number
  ): void {
    if (!this.isValidCoord(x) || !Number.isFinite(y)) return;
    const safeX = this.clampX(x);
    const safeY = Math.max(this.stripTopY + 4, Math.min(this.groundY - 2, y));

    const requested = customCount ?? (isCrit ? 7 : 4);
    const count = this.focusMode ? Math.min(3, requested) : Math.min(9, requested);
    const primary = customColor ?? (isCrit ? 0xfbbf24 : 0x7dd3fc);
    const secondary = isCrit ? 0xfb923c : 0xe2e8f0;
    const baseAlpha = this.focusMode ? 0.38 : isCrit ? 0.62 : 0.5;

    for (let i = 0; i < count; i++) {
      const p = this.sparkPool.acquire();
      const angle = -Math.PI * 0.12 - Math.random() * Math.PI * 0.76;
      const speed = (isCrit ? 68 : 48) + Math.random() * 65;
      p.x = safeX + (Math.random() - 0.5) * 8;
      p.y = safeY + (Math.random() - 0.5) * 6;
      p.vx = Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1);
      p.vy = -30 - Math.random() * 58;
      p.life = 0;
      p.maxLife = 0.2 + Math.random() * 0.14;
      p.size = isCrit ? 2.2 : 1.7;
      p.gravity = 280;
      p.baseAlpha = baseAlpha;
      p.gfx.clear();
      p.gfx
        .rect(-p.size / 2, -p.size / 2, p.size, p.size)
        .fill({ color: i % 2 === 0 ? primary : secondary });
      p.gfx.x = p.x;
      p.gfx.y = p.y;
      p.gfx.alpha = baseAlpha;
      p.gfx.visible = true;
    }
  }

  /**
   * Spawns a compact, subtle ground aftermath mark (suppressed in Focus Mode).
   */
  spawnAftermath(x: number, kind: AftermathKind, radius = 18): void {
    if (this.focusMode || !this.isValidCoord(x)) return;
    const node = this.aftermathPool.acquire();
    node.x = this.clampX(x);
    node.kind = kind;
    node.radius = Math.max(10, Math.min(28, radius * 0.6));
    node.life = 0;
    node.maxLife = 1.2;
    node.seed = Math.random() * 1000;
    node.gfx.visible = true;
  }

  /**
   * Compact golden pillar of light when Hero levels up (<= 0.35 alpha, suppressed in Focus Mode).
   */
  spawnLevelUpPillar(x: number): void {
    if (this.focusMode || !this.isValidCoord(x)) return;
    const safeX = this.clampX(x);
    const gfx = new Graphics();
    gfx.blendMode = "add";
    this.ultimateLayer.addChild(gfx);
    this.levelPillars.push({ gfx, x: safeX, life: 0, maxLife: 1.05 });
    this.spawnHitSparks(safeX, this.groundY - 14, true, 0xfde047, 8);
  }

  spawnSkill(vfxType: string, casterX: number, targetX: number, isUltimate: boolean): void {
    if (isUltimate && (this.focusMode || !this.fullscreenEnabled)) {
      return;
    }
    const pts = this.sanitizeEndpoints(casterX, targetX);
    if (!pts) return;

    const node = this.vfxPool.acquire();
    node.vfxType = vfxType;
    node.casterX = pts[0];
    node.targetX = pts[1];
    node.isUltimate = isUltimate;
    node.life = 0;
    node.maxLife = isUltimate ? 1.05 : 0.46;
    node.seed = Math.random() * 1000;
    node.impactFired = false;
    node.gfx.visible = true;
    node.gfx.alpha = 1;
    node.gfx.blendMode = isUltimate ? "add" : "normal";

    const targetParent = isUltimate ? this.ultimateLayer : this.normalLayer;
    if (node.gfx.parent !== targetParent) {
      targetParent.addChild(node.gfx);
    }
  }

  spawnMonsterSkill(
    kind: MonsterSkillKind,
    colorHex: string,
    fromX: number,
    targetX: number,
    aoeRadius: number,
    isBossUlt: boolean
  ): void {
    if (isBossUlt && (this.focusMode || !this.fullscreenEnabled)) {
      return;
    }
    const pts = this.sanitizeEndpoints(fromX, targetX);
    if (!pts) return;

    const node = this.monsterVfxPool.acquire();
    node.kind = kind;
    node.color = parseHexColor(colorHex);
    node.fromX = pts[0];
    node.targetX = pts[1];
    node.aoeRadius = Math.max(18, Math.min(90, aoeRadius * 0.6));
    node.isBossUlt = isBossUlt;
    node.life = 0;
    node.maxLife = isBossUlt ? 0.9 : kind === "beam" || kind === "life_drain" ? 0.48 : 0.4;
    node.seed = Math.random() * 1000;
    node.gfx.visible = true;
    node.gfx.alpha = 1;
    node.gfx.blendMode = isBossUlt ? "add" : "normal";

    const targetParent = isBossUlt ? this.ultimateLayer : this.normalLayer;
    if (node.gfx.parent !== targetParent) {
      targetParent.addChild(node.gfx);
    }
  }

  update(dt: number): void {
    this.sparkPool.forEachActive((p) => {
      p.life += dt;
      if (p.life >= p.maxLife) return false;
      const t = p.life / p.maxLife;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.gfx.x = Math.round(p.x);
      p.gfx.y = Math.round(p.y);
      p.gfx.alpha = p.baseAlpha * (1 - t);
      return true;
    });

    this.aftermathPool.forEachActive((m) => {
      m.life += dt;
      if (m.life >= m.maxLife) return false;
      this.drawGroundAftermath(m, m.life / m.maxLife);
      return true;
    });

    for (let i = this.levelPillars.length - 1; i >= 0; i--) {
      const lp = this.levelPillars[i];
      lp.life += dt;
      if (lp.life >= lp.maxLife) {
        this.ultimateLayer.removeChild(lp.gfx);
        lp.gfx.destroy();
        this.levelPillars.splice(i, 1);
        continue;
      }
      this.drawLevelUpPillar(lp, lp.life / lp.maxLife);
    }

    this.vfxPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = Math.min(1, node.life / node.maxLife);
      if (node.isUltimate) {
        this.drawUltimate(node, t);
      } else {
        this.drawNormalSkill(node, t);
      }
      return true;
    });

    this.monsterVfxPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = Math.min(1, node.life / node.maxLife);
      this.drawMonsterSkill(node, t);
      return true;
    });
  }

  // ==========================================================================
  // SHARED GEOMETRY HELPERS (Scaled 55%-65%, Local Coordinates Only)
  // ==========================================================================

  private drawMagicCircle(
    g: Graphics,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    color: number,
    alpha: number
  ): void {
    g.ellipse(cx, cy, rx, ry).stroke({ color, width: 1.4, alpha });
    g.ellipse(cx, cy, rx * 0.7, ry * 0.7).stroke({
      color: 0xe2e8f0,
      width: 0.9,
      alpha: alpha * 0.65,
    });
    for (let i = 0; i < 6; i++) {
      const a1 = rot + (i * Math.PI) / 3;
      const a2 = rot + ((i + 2) * Math.PI) / 3;
      g.moveTo(cx + Math.cos(a1) * rx * 0.9, cy + Math.sin(a1) * ry * 0.9)
        .lineTo(cx + Math.cos(a2) * rx * 0.9, cy + Math.sin(a2) * ry * 0.9)
        .stroke({ color, width: 0.85, alpha: alpha * 0.6 });
    }
  }

  private drawCastAnticipation(
    g: Graphics,
    casterX: number,
    color: number,
    stageT: number,
    seed: number
  ): void {
    if (this.focusMode) return;
    const gy = this.groundY;
    const alpha = Math.sin(stageT * Math.PI) * 0.45;
    this.drawMagicCircle(g, casterX, gy - 3, 8 + stageT * 8, 2.5 + stageT * 2, stageT * 3.5, color, alpha);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + seed;
      const dist = (1 - stageT) * 14 + 3;
      const px = casterX + Math.cos(ang) * dist;
      const py = gy - 15 + Math.sin(ang) * (dist * 0.55);
      g.circle(px, py, 1.4).fill({ color, alpha });
    }
  }

  private drawFractalLightning(
    g: Graphics,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    segments: number,
    jitter: number,
    color: number,
    alpha: number,
    seed: number
  ): void {
    const safeX1 = this.clampX(x1);
    const safeX2 = this.clampX(x2);
    const safeY1 = Math.max(this.stripTopY, y1);
    const safeY2 = Math.max(safeY1 + 6, y2);

    const pts: [number, number][] = [[safeX1, safeY1]];
    for (let i = 1; i < segments; i++) {
      const frac = i / segments;
      const bx = this.clampX(
        safeX1 + (safeX2 - safeX1) * frac + (seededRand(seed + i * 7.3) - 0.5) * jitter
      );
      const by = safeY1 + (safeY2 - safeY1) * frac;
      pts.push([bx, by]);
    }
    pts.push([safeX2, safeY2]);

    // Soft outer halo
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color, width: 4.0, alpha: alpha * 0.4 });

    // Main bolt
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color, width: 2.0, alpha: alpha * 0.85 });

    // Subtle bright inner filament
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color: 0xf8fafc, width: 1.0, alpha: alpha * 0.9 });

    // Compact secondary branches
    for (let i = 2; i < pts.length - 1; i += 2) {
      const [px, py] = pts[i];
      const bDir = seededRand(seed + i * 19) > 0.5 ? 1 : -1;
      const bx = this.clampX(px + bDir * (6 + seededRand(seed + i * 31) * 9));
      const by = Math.min(safeY2, py + 7 + seededRand(seed + i * 43) * 8);
      g.moveTo(px, py)
        .lineTo(bx, by)
        .stroke({ color, width: 1.1, alpha: alpha * 0.65 });
    }
  }

  private drawDetailedArrow(
    g: Graphics,
    x: number,
    y: number,
    vx: number,
    vy: number,
    tipColor: number,
    trailColor: number,
    alpha: number,
    trailLen = 18
  ): void {
    const len = Math.hypot(vx, vy) || 1;
    const dx = vx / len;
    const dy = vy / len;
    const nx = -dy;
    const ny = dx;

    // Soft tapered ribbon trail
    g.poly([
      x,
      y,
      x - dx * trailLen + nx * 1.6,
      y - dy * trailLen + ny * 1.6,
      x - dx * trailLen - nx * 1.6,
      y - dy * trailLen - ny * 1.6,
    ]).fill({ color: trailColor, alpha: alpha * 0.42 });

    // Arrow shaft
    const shaftLen = 9;
    g.moveTo(x - dx * shaftLen, y - dy * shaftLen)
      .lineTo(x, y)
      .stroke({ color: 0xfef3c7, width: 1.4, alpha });

    // Arrowhead tip
    g.poly([
      x + dx * 3.5,
      y + dy * 3.5,
      x - dx * 1.2 + nx * 2.4,
      y - dy * 1.2 + ny * 2.4,
      x - dx * 1.2 - nx * 2.4,
      y - dy * 1.2 - ny * 2.4,
    ]).fill({ color: tipColor, alpha });

    // Compact fletching
    const fx = x - dx * shaftLen;
    const fy = y - dy * shaftLen;
    g.moveTo(fx, fy)
      .lineTo(fx - dx * 2.8 + nx * 2.2, fy - dy * 2.8 + ny * 2.2)
      .moveTo(fx, fy)
      .lineTo(fx - dx * 2.8 - nx * 2.2, fy - dy * 2.8 - ny * 2.2)
      .stroke({ color: 0xe2e8f0, width: 1.0, alpha: alpha * 0.85 });
  }

  // ==========================================================================
  // GROUND AFTERMATH (Compact & Subtle, Normal Blend)
  // ==========================================================================
  private drawGroundAftermath(m: GroundAftermath, t: number): void {
    const g = m.gfx;
    g.clear();
    const gy = this.groundY - 2;
    const fade = Math.max(0, 1 - t);

    if (m.kind === "scorch") {
      g.ellipse(m.x, gy, m.radius, 3.5).fill({ color: 0x7c2d12, alpha: 0.3 * fade });
      g.ellipse(m.x, gy, m.radius * 0.65, 2.2).stroke({
        color: 0xf97316,
        width: 1.1,
        alpha: 0.45 * fade,
      });
    } else if (m.kind === "frost") {
      g.ellipse(m.x, gy, m.radius, 3.5).fill({ color: 0x0369a1, alpha: 0.25 * fade });
      g.ellipse(m.x, gy, m.radius, 3.5).stroke({
        color: 0x7dd3fc,
        width: 1.1,
        alpha: 0.48 * fade,
      });
    } else if (m.kind === "poison") {
      g.ellipse(m.x, gy, m.radius, 3.5).fill({ color: 0x166534, alpha: 0.28 * fade });
      g.ellipse(m.x, gy, m.radius, 3.5).stroke({
        color: 0x4ade80,
        width: 1.1,
        alpha: 0.48 * fade,
      });
    } else {
      this.drawMagicCircle(g, m.x, gy, m.radius, 3.5, t * 2, 0xfbbf24, 0.38 * fade);
    }
  }

  // ==========================================================================
  // LEVEL UP GOLDEN PILLAR (Gentle glow <= 0.35, fits inside 110px strip)
  // ==========================================================================
  private drawLevelUpPillar(lp: LevelUpPillar, t: number): void {
    const g = lp.gfx;
    g.clear();
    const gy = this.groundY;
    const topY = this.stripTopY;
    const h = Math.max(40, gy - topY);
    const fade = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
    const width = 14 * (1 - t * 0.4);

    g.rect(lp.x - width, topY, width * 2, h).fill({ color: 0xf59e0b, alpha: 0.16 * fade });
    g.rect(lp.x - width * 0.45, topY, width * 0.9, h).fill({ color: 0xfef08a, alpha: 0.26 * fade });
    g.rect(lp.x - width * 0.15, topY, width * 0.3, h).fill({ color: 0xffffff, alpha: 0.34 * fade });

    this.drawMagicCircle(g, lp.x, gy - 3, 10 + t * 24, 3 + t * 4, t * 4, 0xfde047, 0.35 * fade);
  }

  // ==========================================================================
  // NORMAL SKILL VFX (Normal blend mode, soft alpha 0.45-0.65, scale ~60%)
  // ==========================================================================
  private drawNormalSkill(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const y = gy - 16;
    const dir = node.targetX >= node.casterX ? 1 : -1;
    const fade = 1 - t;
    // Harmonious soft alpha ceiling (0.45-0.62 range, even calmer in Focus Mode)
    const softA = (this.focusMode ? 0.44 : 0.6) * fade;

    const themeMap: Record<string, { color: number; after: AftermathKind }> = {
      slash_wave: { color: 0xf59e0b, after: "scorch" },
      whirlwind: { color: 0x38bdf8, after: "scorch" },
      shield_bash: { color: 0xfbbf24, after: "holy" },
      holy_aura: { color: 0xfde047, after: "holy" },
      arrow_pierce: { color: 0x4ade80, after: "scorch" },
      arrow_multi: { color: 0x34d399, after: "scorch" },
      ice_arrow: { color: 0x38bdf8, after: "frost" },
      wind_arrow: { color: 0x6ee7b7, after: "holy" },
      fireball: { color: 0xf97316, after: "scorch" },
      lightning: { color: 0x818cf8, after: "scorch" },
      frost_nova: { color: 0x38bdf8, after: "frost" },
      arcane_bolt: { color: 0xc084fc, after: "holy" },
      shadow_clone: { color: 0xa855f7, after: "poison" },
      dagger_fan: { color: 0x4ade80, after: "poison" },
      venom_slash: { color: 0x22c55e, after: "poison" },
      soul_bolt: { color: 0x2dd4bf, after: "holy" },
      summon_circle: { color: 0x2dd4bf, after: "holy" },
    };
    const meta = themeMap[node.vfxType] ?? { color: 0xf59e0b, after: "scorch" as AftermathKind };

    // Stage 1: Compact Cast Anticipation (skipped in Focus Mode)
    if (t < 0.22) {
      this.drawCastAnticipation(g, node.casterX, meta.color, t / 0.22, node.seed);
    }

    // Stage 3 trigger: compact sparks + subtle ground aftermath
    if (!node.impactFired && t >= 0.62) {
      node.impactFired = true;
      const impactX =
        node.vfxType === "whirlwind" || node.vfxType === "holy_aura" || node.vfxType === "summon_circle"
          ? node.casterX
          : node.targetX;
      this.spawnHitSparks(impactX, y, false, meta.color, 6);
      this.spawnAftermath(impactX, meta.after, 20);
    }

    const execT = Math.max(0, Math.min(1, (t - 0.1) / 0.7));
    const impactT = Math.max(0, (t - 0.62) / 0.38);

    switch (node.vfxType) {
      case "slash_wave":
      case "venom_slash": {
        const isVenom = node.vfxType === "venom_slash";
        const edgeCol = isVenom ? 0x22c55e : 0xf59e0b;
        const innerCol = isVenom ? 0x86efac : 0xfef08a;
        const cx = node.casterX + (node.targetX - node.casterX) * execT;
        const startA = dir > 0 ? -Math.PI * 0.48 : Math.PI * 0.52;
        const endA = dir > 0 ? Math.PI * 0.48 : Math.PI * 1.48;
        g.arc(cx, y, 13, startA, endA).stroke({ color: edgeCol, width: 4.5, alpha: softA * 0.8 });
        g.arc(cx, y, 11.5, startA + 0.08, endA - 0.08).stroke({
          color: innerCol,
          width: 2.0,
          alpha: softA,
        });
        for (let i = -1; i <= 1; i += 2) {
          g.moveTo(cx - dir * 15, y + i * 5)
            .lineTo(cx - dir * 3, y + i * 3)
            .stroke({ color: innerCol, width: 1.1, alpha: softA * 0.75 });
        }
        if (isVenom) {
          for (let i = 0; i < 3; i++) {
            const dx = cx - dir * (4 + i * 5);
            const dy = y + Math.sin(node.seed + i * 2) * 6 + execT * 5;
            g.circle(dx, dy, 1.5).fill({ color: 0x4ade80, alpha: softA });
          }
        }
        break;
      }

      case "whirlwind": {
        const r = 12 + execT * 28;
        const spin = t * 12;
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * Math.PI * 2) / 3;
          g.arc(node.casterX, y, r, a, a + 1.2).stroke({ color: 0x38bdf8, width: 3.6, alpha: softA * 0.85 });
          g.arc(node.casterX, y, r - 1.5, a + 0.1, a + 1.05).stroke({
            color: 0xe0f2fe,
            width: 1.3,
            alpha: softA,
          });
        }
        g.ellipse(node.casterX, gy - 3, r * 0.9, 4).stroke({ color: 0x7dd3fc, width: 1.4, alpha: softA * 0.75 });
        break;
      }

      case "shield_bash":
      case "holy_aura": {
        const cx = node.vfxType === "holy_aura" ? node.casterX : node.targetX;
        const r = 9 + execT * 26;
        this.drawMagicCircle(g, cx, gy - 3, r, 4.5, t * 4.5, 0xfbbf24, softA);
        g.rect(cx - 5 * fade, gy - 42, 10 * fade, 38).fill({ color: 0xfef08a, alpha: softA * 0.55 });
        break;
      }

      case "arrow_pierce":
      case "arrow_multi":
      case "wind_arrow":
      case "ice_arrow": {
        const isIce = node.vfxType === "ice_arrow";
        const isWind = node.vfxType === "wind_arrow";
        const count = node.vfxType === "arrow_multi" ? 3 : 1;
        const tipCol = isIce ? 0x7dd3fc : isWind ? 0xa7f3d0 : 0x4ade80;
        const trailCol = isIce ? 0x38bdf8 : isWind ? 0x34d399 : 0xfbbf24;
        for (let i = 0; i < count; i++) {
          const offsetY = (i - (count - 1) / 2) * 5;
          const localT = Math.min(1, execT * 1.15 - i * 0.08);
          if (localT <= 0) continue;
          const ax = node.casterX + (node.targetX - node.casterX) * localT;
          this.drawDetailedArrow(g, ax, y + offsetY, dir, 0, tipCol, trailCol, softA, 18);
          if (isIce) {
            for (let k = 0; k < 2; k++) {
              const sx = ax - dir * (7 + k * 6);
              const sy = y + offsetY + Math.sin(node.seed + k * 4) * 3;
              g.poly([sx, sy - 2, sx + 2, sy, sx, sy + 2, sx - 2, sy]).fill({
                color: 0xe0f2fe,
                alpha: softA * 0.85,
              });
            }
          }
        }
        break;
      }

      case "fireball": {
        const fx = node.casterX + (node.targetX - node.casterX) * execT;
        const spin = t * 14;
        for (let i = 1; i <= 3; i++) {
          const tx = fx - dir * i * 4.5;
          const ty = y + Math.sin(node.seed + i * 2 + t * 12) * 2.2;
          g.circle(tx, ty, (4 - i) * 1.1).fill({
            color: i % 2 === 0 ? 0xea580c : 0xf97316,
            alpha: softA * (0.7 - i * 0.14),
          });
        }
        g.circle(fx, y, 7).fill({ color: 0xdc2626, alpha: softA * 0.7 });
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * Math.PI * 2) / 3;
          g.circle(fx + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5, 2.5).fill({
            color: 0xf97316,
            alpha: softA * 0.9,
          });
        }
        g.circle(fx, y, 3.6).fill({ color: 0xfde047, alpha: softA });
        break;
      }

      case "lightning": {
        // Strictly starts directly above target inside the 110px strip (`target.x ± 25`, `y = stripTopY`)
        const startX = this.clampX(node.targetX + (seededRand(node.seed) - 0.5) * 50);
        const startY = this.stripTopY;
        this.drawFractalLightning(
          g,
          startX,
          startY,
          node.targetX,
          gy - 4,
          6,
          14,
          0x818cf8,
          softA,
          node.seed + Math.floor(t * 12)
        );
        g.ellipse(node.targetX, gy - 4, 10 + execT * 15, 3.8).stroke({
          color: 0x38bdf8,
          width: 1.6,
          alpha: softA,
        });
        break;
      }

      case "frost_nova": {
        const cx = node.targetX;
        const r = 10 + execT * 28;
        for (let i = 0; i < 6; i++) {
          const ang = (i * Math.PI * 2) / 6 + node.seed;
          const dist = r * 0.65;
          const ix = cx + Math.cos(ang) * dist;
          const iy = y + Math.sin(ang) * (dist * 0.38);
          g.poly([ix, iy - 4.5, ix + 2.5, iy, ix, iy + 3, ix - 2.5, iy]).fill({
            color: 0x7dd3fc,
            alpha: softA,
          });
        }
        g.ellipse(cx, gy - 3, r, 4.5).stroke({ color: 0x38bdf8, width: 1.6, alpha: softA });
        break;
      }

      case "shadow_clone":
      case "dagger_fan": {
        if (node.vfxType === "dagger_fan") {
          for (let i = -1; i <= 1; i++) {
            const dx = node.casterX + (node.targetX - node.casterX) * execT + i * 6;
            const dy = y + i * 3.5;
            this.drawDetailedArrow(g, dx, dy, dir, i * 0.08, 0x4ade80, 0xa855f7, softA, 12);
          }
        } else {
          const cloneX = node.casterX + (node.targetX - node.casterX) * execT;
          g.ellipse(cloneX - dir * 6, gy - 14, 5, 8).fill({ color: 0x9333ea, alpha: softA * 0.6 });
          g.moveTo(node.targetX - 11, y - 9)
            .lineTo(node.targetX + 11, y + 8)
            .moveTo(node.targetX + 11, y - 9)
            .lineTo(node.targetX - 11, y + 8)
            .stroke({ color: 0xc084fc, width: 3.2, alpha: softA });
          g.moveTo(node.targetX - 9, y - 7)
            .lineTo(node.targetX + 9, y + 6)
            .moveTo(node.targetX + 9, y - 7)
            .lineTo(node.targetX - 9, y + 6)
            .stroke({ color: 0xf8fafc, width: 1.2, alpha: softA });
        }
        break;
      }

      case "summon_circle": {
        const r = 9 + execT * 17;
        this.drawMagicCircle(g, node.casterX, gy - 3, r, 4, t * 5, 0x2dd4bf, softA);
        g.rect(node.casterX - 4.5, gy - 34, 9, 30).fill({ color: 0x5eead4, alpha: softA * 0.45 });
        break;
      }

      default: {
        const bx = node.casterX + (node.targetX - node.casterX) * execT;
        const by = y - Math.sin(execT * Math.PI) * 9;
        g.moveTo(node.casterX, y)
          .quadraticCurveTo((node.casterX + bx) * 0.5, y - 11, bx, by)
          .stroke({ color: meta.color, width: 2.6, alpha: softA * 0.75 });
        g.circle(bx, by, 4.5).fill({ color: meta.color, alpha: softA });
        g.circle(bx, by, 2.0).fill({ color: 0xf8fafc, alpha: softA });
        break;
      }
    }

    // Stage 3: Compact Shockwave Ring (skipped in Focus Mode)
    if (impactT > 0 && !this.focusMode) {
      const ix =
        node.vfxType === "whirlwind" || node.vfxType === "holy_aura" || node.vfxType === "summon_circle"
          ? node.casterX
          : node.targetX;
      const shockR = 8 + impactT * 26;
      const shockFade = (1 - impactT) * 0.55;
      g.ellipse(ix, gy - 4, shockR, 3.8 + impactT * 3.5).stroke({
        color: meta.color,
        width: 2.0 * (1 - impactT),
        alpha: shockFade,
      });
    }
  }

  // ==========================================================================
  // COMPACT ULTIMATE VFX (Gentle `add` glow <= 0.35, strictly localized inside 110px strip)
  // Every falling effect starts locally at `target.x ± 25`, `y = stripTopY` (`5` in 110px).
  // ==========================================================================
  private drawUltimate(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const tx = this.clampX(node.targetX);
    const startY = this.stripTopY;
    const baseA = this.safeUltAlpha; // Guaranteed <= 0.35
    const envelope = t < 0.16 ? t / 0.16 : t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
    const a = Math.min(0.35, baseA * envelope);

    if (t < 0.22) {
      this.drawCastAnticipation(g, node.casterX, 0xfbbf24, t / 0.22, node.seed);
    }

    if (!node.impactFired && t >= 0.45) {
      node.impactFired = true;
      const col =
        node.vfxType === "ult_arrow_rain"
          ? 0x4ade80
          : node.vfxType === "ult_meteor"
            ? 0xf97316
            : node.vfxType === "ult_phantom"
              ? 0xc084fc
              : node.vfxType === "ult_summon"
                ? 0x2dd4bf
                : 0xfacc15;
      const after: AftermathKind =
        node.vfxType === "ult_phantom"
          ? "poison"
          : node.vfxType === "ult_summon" || node.vfxType === "ult_judgment"
            ? "holy"
            : "scorch";
      this.spawnHitSparks(tx, gy - 15, true, col, 9);
      this.spawnAftermath(tx, after, 30);
    }

    if (node.vfxType === "ult_judgment") {
      // Compact Holy Sword descending directly above target (`tx ± 18`, `y = 5` -> `gy`)
      const dropT = Math.min(1, Math.max(0, (t - 0.08) / 0.36));
      const startX = this.clampX(tx + (seededRand(node.seed) - 0.5) * 36);
      const sx = startX + (tx - startX) * dropT;
      const tipY = startY + 14 + (gy - (startY + 14)) * dropT;
      const bladeH = Math.min(58, Math.max(36, tipY - startY));
      const hiltY = Math.max(startY, tipY - bladeH);

      this.drawMagicCircle(g, startX, startY + 8, 22 * Math.min(1, t * 4), 6, t * 4, 0xfde047, a);

      g.poly([
        sx, tipY,
        sx - 8, tipY - 18,
        sx - 6, hiltY + 10,
        sx + 6, hiltY + 10,
        sx + 8, tipY - 18,
      ]).fill({ color: 0xf59e0b, alpha: a * 0.9 });
      g.poly([
        sx, tipY - 4,
        sx - 3, tipY - 16,
        sx - 2.5, hiltY + 11,
        sx + 2.5, hiltY + 11,
        sx + 3, tipY - 16,
      ]).fill({ color: 0xffffff, alpha: a });
      g.rect(sx - 18, hiltY + 7, 36, 5).fill({ color: 0xfde047, alpha: a });
      g.rect(sx - 3, Math.max(startY, hiltY - 5), 6, 13).fill({ color: 0xfbbf24, alpha: a * 0.9 });

      if (dropT > 0.35) {
        this.drawFractalLightning(
          g,
          this.clampX(tx - 16),
          startY + 6,
          this.clampX(tx - 8),
          gy - 4,
          4,
          10,
          0xfde047,
          a,
          node.seed + Math.floor(t * 14)
        );
      }

      if (dropT >= 0.92) {
        const s = (t - 0.42) / 0.58;
        g.ellipse(tx, gy - 4, 16 + s * 96, 5 + s * 7).stroke({
          color: 0xfde047,
          width: 2.6,
          alpha: a * (1 - s),
        });
      }
    } else if (node.vfxType === "ult_arrow_rain") {
      // Local Arrow Volley directly above target (`startX = landX ± 25`, `startY = 5`)
      const span = Math.min(180, this.screenWidth * 0.22);
      this.drawMagicCircle(g, tx, startY + 7, span * 0.24, 5, t * 5, 0x4ade80, a);

      const arrowCount = 10;
      for (let i = 0; i < arrowCount; i++) {
        const frac = (i + 0.5) / arrowCount;
        const landX = this.clampX(tx - span * 0.5 + frac * span);
        const delay = seededRand(node.seed + i * 3.1) * 0.3;
        const lt = Math.min(1, Math.max(0, (t - delay) / 0.48));
        if (lt <= 0) continue;

        const startX = this.clampX(landX + (seededRand(node.seed + i * 11.7) - 0.5) * 50);
        const curX = startX + (landX - startX) * lt;
        const curY = startY + (gy - startY) * lt;
        this.drawDetailedArrow(
          g,
          curX,
          curY,
          landX - startX,
          gy - startY,
          i % 2 === 0 ? 0x4ade80 : 0xfde047,
          0x22c55e,
          a,
          20
        );
        if (lt > 0.92) {
          g.ellipse(landX, gy - 3, 8, 2.5).stroke({ color: 0x86efac, width: 1.2, alpha: a });
        }
      }
    } else if (node.vfxType === "ult_meteor") {
      // Localized Meteor falling from directly above target (`startX = tx ± 25`, `startY = 5`)
      const dropT = Math.min(1, Math.max(0, (t - 0.08) / 0.38));
      const startX = this.clampX(tx + (seededRand(node.seed) - 0.5) * 50);
      const mx = startX + (tx - startX) * dropT;
      const my = startY + 6 + (gy - 10 - (startY + 6)) * dropT;

      this.drawMagicCircle(g, startX, startY + 7, 22, 6, t * 6, 0xf97316, a * (1 - dropT * 0.5));

      if (dropT < 0.96) {
        for (let i = 1; i <= 4; i++) {
          const px = mx - (tx - startX) * 0.08 * i;
          const py = Math.max(startY, my - (gy - startY) * 0.08 * i);
          g.circle(px, py, Math.max(3, 13 - i * 2)).fill({
            color: 0xea580c,
            alpha: a * (0.75 - i * 0.12),
          });
        }
        g.circle(mx, my, 15).fill({ color: 0xdc2626, alpha: a * 0.85 });
        g.circle(mx, my, 10).fill({ color: 0xf97316, alpha: a });
        g.circle(mx, my, 5.5).fill({ color: 0xfef08a, alpha: a });
      } else {
        const s = (t - 0.44) / 0.56;
        g.circle(tx, gy - 10, 14 + s * 52).fill({ color: 0xf97316, alpha: a * 0.75 * (1 - s) });
        g.ellipse(tx, gy - 4, 18 + s * 98, 6 + s * 8).stroke({
          color: 0xfde047,
          width: 2.6,
          alpha: a * (1 - s),
        });
      }

      if (t > 0.28 && t < 0.8) {
        for (let i = -1; i <= 1; i += 2) {
          const lx = this.clampX(tx + i * 24);
          this.drawFractalLightning(
            g,
            this.clampX(lx + (seededRand(node.seed + i * 17) - 0.5) * 30),
            startY,
            lx,
            gy - 4,
            5,
            12,
            0x38bdf8,
            a,
            node.seed + i * 51 + Math.floor(t * 14)
          );
        }
      }
    } else if (node.vfxType === "ult_phantom") {
      // Compact Shadow Dance: 4 shadow slashes tightly around target inside the 110px strip
      const span = Math.min(140, this.screenWidth * 0.18);
      this.drawMagicCircle(g, tx, gy - 4, 30, 6, -t * 6, 0xc084fc, a);

      for (let i = 0; i < 4; i++) {
        const phase = Math.min(1, Math.max(0, t * 1.8 - i * 0.12));
        if (phase <= 0) continue;
        const dir = i % 2 === 0 ? 1 : -1;
        const x1 = this.clampX(tx - dir * (span * 0.48) + (i - 1.5) * 12);
        const y1 = startY + 12 + ((i * 19) % 44);
        const x2 = this.clampX(tx + dir * (span * 0.48) - (i - 1.5) * 10);
        const y2 = gy - 10 - ((i * 11) % 24);
        const cx = x1 + (x2 - x1) * phase;
        const cy = y1 + (y2 - y1) * phase;

        g.moveTo(x1, y1).lineTo(cx, cy).stroke({ color: 0xa855f7, width: 4.2, alpha: a });
        g.moveTo(x1, y1).lineTo(cx, cy).stroke({ color: 0xffffff, width: 1.4, alpha: a });
        g.ellipse(cx, cy, 4.5, 8).fill({ color: 0x7c3aed, alpha: a * (1 - phase * 0.5) });
      }
    } else {
      // Summoner Ultimate: Compact Runic Portal at top of 110px strip pouring soft teal beam
      const circleY = startY + 14;
      const r = 24 + Math.min(1, t * 3) * 18;
      this.drawMagicCircle(g, tx, circleY, r, r * 0.3, t * 4, 0x2dd4bf, a);
      g.rect(tx - 13, circleY, 26, gy - circleY).fill({ color: 0x14b8a6, alpha: a * 0.65 });
      g.rect(tx - 4, circleY, 8, gy - circleY).fill({ color: 0xffffff, alpha: a * 0.85 });
      this.drawMagicCircle(g, tx, gy - 4, 14 + t * 56, 5 + t * 6, -t * 4.5, 0x5eead4, a);
    }
  }

  // ==========================================================================
  // MONSTER SKILL VFX (Normal blend + soft alpha 0.45-0.62; Boss Ult <= 0.35)
  // ==========================================================================
  private drawMonsterSkill(node: ActiveMonsterSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const y = gy - 16;
    const col = node.color;
    const fade = 1 - t;
    const softA = (this.focusMode ? 0.42 : 0.58) * fade;
    const dir = node.targetX >= node.fromX ? 1 : -1;

    switch (node.kind) {
      case "melee_slam": {
        const r = 9 + t * Math.min(54, node.aoeRadius);
        g.ellipse(node.fromX, gy - 4, r, 4.5 + t * 2.5).stroke({ color: col, width: 2.4, alpha: softA });
        g.ellipse(node.fromX, gy - 4, r * 0.65, 2.5 + t * 1.4).stroke({
          color: 0xf8fafc,
          width: 1.0,
          alpha: softA * 0.85,
        });
        break;
      }

      case "projectile": {
        const travel = Math.min(1, t * 1.45);
        const cx = node.fromX + (node.targetX - node.fromX) * travel;
        g.moveTo(cx - dir * 14, y).lineTo(cx, y).stroke({ color: col, width: 3.4, alpha: softA * 0.8 });
        g.circle(cx, y, 4.2).fill({ color: col, alpha: softA });
        g.circle(cx, y, 2.0).fill({ color: 0xf8fafc, alpha: softA });
        if (travel >= 0.92) {
          g.circle(node.targetX, y, 6 + t * 9).stroke({ color: col, width: 1.5, alpha: softA });
        }
        break;
      }

      case "beam": {
        const len = Math.min(135, node.aoeRadius * 1.4);
        const endX = this.clampX(node.fromX + dir * len * Math.min(1, t * 3.5));
        const pulse = 1 + Math.sin(t * 24) * 0.14;
        g.moveTo(node.fromX, y).lineTo(endX, y).stroke({ color: col, width: 6.5 * pulse, alpha: softA * 0.7 });
        g.moveTo(node.fromX, y).lineTo(endX, y).stroke({ color: 0xf8fafc, width: 2.0, alpha: softA });
        g.circle(endX, y, 4.5 * fade).fill({ color: col, alpha: softA });
        break;
      }

      case "dash_knockback": {
        g.moveTo(node.fromX, y).lineTo(node.targetX, y).stroke({ color: col, width: 4.5, alpha: softA * 0.75 });
        g.moveTo(node.fromX, y).lineTo(node.targetX, y).stroke({ color: 0xf8fafc, width: 1.3, alpha: softA });
        g.ellipse(node.targetX, y, 8 + t * 13, 10 + t * 5).stroke({ color: col, width: 1.8, alpha: softA });
        break;
      }

      case "rain_aoe": {
        // Every drop strictly starts locally above target (`target.x ± 25`, `y = stripTopY`)
        const startY = this.stripTopY;
        const dropCount = 6;
        for (let i = 0; i < dropCount; i++) {
          const offset = (seededRand(node.seed + i * 7.1) - 0.5) * 50;
          const landX = this.clampX(node.targetX + offset);
          const startX = this.clampX(landX + (seededRand(node.seed + i * 13.7) - 0.5) * 24);
          const localT = Math.min(1, Math.max(0, t * 1.45 - (i % 3) * 0.12));
          if (localT <= 0) continue;
          const cx = startX + (landX - startX) * localT;
          const cy = startY + (gy - startY) * localT;
          g.moveTo(cx - (landX - startX) * 0.1, Math.max(startY, cy - 10))
            .lineTo(cx, cy)
            .stroke({ color: col, width: 2.2, alpha: softA });
          g.circle(cx, cy, 1.6).fill({ color: 0xf8fafc, alpha: softA });
          if (localT > 0.9) {
            g.ellipse(landX, gy - 3, 5, 2).stroke({ color: col, width: 1.1, alpha: softA });
          }
        }
        break;
      }

      case "ground_trap": {
        const r = Math.min(34, node.aoeRadius);
        g.ellipse(node.targetX, gy - 3, r * (0.45 + t * 0.55), 4.2).fill({ color: col, alpha: softA * 0.55 });
        g.ellipse(node.targetX, gy - 3, r, 4.2).stroke({ color: col, width: 1.6, alpha: softA });
        break;
      }

      case "summon": {
        const r = 9 + t * 20;
        g.ellipse(node.fromX, gy - 4, r, 4.2).stroke({ color: col, width: 1.8, alpha: softA });
        g.rect(node.fromX - 6, gy - 34, 12, 30).fill({ color: col, alpha: softA * 0.4 });
        break;
      }

      case "shield": {
        const r = 11 + t * 10;
        g.circle(node.fromX, gy - 16, r).stroke({ color: col, width: 2.4, alpha: softA });
        g.circle(node.fromX, gy - 16, r * 0.8).fill({ color: col, alpha: softA * 0.35 });
        break;
      }

      case "life_drain": {
        const midX = (node.fromX + node.targetX) * 0.5;
        const midY = y - 9 - Math.sin(t * Math.PI) * 5;
        g.moveTo(node.targetX, y)
          .quadraticCurveTo(midX, midY, node.fromX, y)
          .stroke({ color: col, width: 3.0, alpha: softA });
        g.moveTo(node.targetX, y)
          .quadraticCurveTo(midX, midY, node.fromX, y)
          .stroke({ color: 0xf8fafc, width: 1.0, alpha: softA * 0.9 });
        for (let k = 0; k < 2; k++) {
          const p = (t * 1.4 + k * 0.45) % 1;
          const ox = node.targetX + (node.fromX - node.targetX) * p;
          const oy = y - Math.sin(p * Math.PI) * 9;
          g.circle(ox, oy, 2.2).fill({ color: 0xf8fafc, alpha: softA });
        }
        break;
      }

      case "boss_ultimate": {
        // Strictly localized directly above target (`startY = stripTopY`, NO top-left (0,0) banner!)
        const startY = this.stripTopY;
        const ultA = Math.min(0.32, this.safeUltAlpha) * (t < 0.2 ? t / 0.2 : fade);
        const beamH = Math.max(36, gy - startY);
        g.rect(node.targetX - 20, startY, 40, beamH).fill({ color: col, alpha: ultA * 0.55 });
        g.rect(node.targetX - 6, startY, 12, beamH).fill({ color: 0xffffff, alpha: ultA * 0.7 });

        const r = 14 + t * Math.min(96, node.aoeRadius * 1.2);
        g.ellipse(node.targetX, gy - 4, r, 5.5 + t * 4.5).stroke({
          color: col,
          width: 2.6,
          alpha: ultA * 1.1,
        });
        g.ellipse(node.targetX, gy - 4, r * 0.7, 3.5 + t * 2.5).stroke({
          color: 0xffffff,
          width: 1.2,
          alpha: ultA,
        });
        break;
      }
    }
  }
}
