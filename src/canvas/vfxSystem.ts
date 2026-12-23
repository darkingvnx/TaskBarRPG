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
 * v3.5 3-Stage Epic VFX System (Cast -> Execute -> Impact & 1.5s Ground Aftermath)
 * + Detailed Multi-Layer Skill Models + Object-Pooled 12-20 Spark Bursts + Level Up Pillar.
 * Uses `blendMode = 'add'` and keeps Full-Screen Ultimate alpha strictly within [0.25, 0.40]
 * (or user-configured opacity) so desktop work underneath remains 100% readable & click-through.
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
  private screenHeight = 1080;

  private fullscreenEnabled = true;
  private vfxOpacity = 0.32;

  constructor(width: number, height: number, _taskbarHeight: number) {
    this.screenWidth = width;
    this.screenHeight = height;

    this.container.addChild(
      this.aftermathLayer,
      this.ultimateLayer,
      this.normalLayer,
      this.sparkLayer
    );

    this.vfxPool = new ObjectPool<ActiveSkillVfx>(
      16,
      48,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "add";
        gfx.visible = false;
        this.normalLayer.addChild(gfx);
        return {
          gfx,
          vfxType: "slash_wave",
          casterX: 0,
          targetX: 0,
          life: 0,
          maxLife: 0.55,
          isUltimate: false,
          seed: 1,
          impactFired: false,
        };
      },
      (node) => {
        node.gfx.clear();
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.life = 0;
        node.impactFired = false;
      }
    );

    this.monsterVfxPool = new ObjectPool<ActiveMonsterSkillVfx>(
      12,
      36,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "add";
        gfx.visible = false;
        this.normalLayer.addChild(gfx);
        return {
          gfx,
          kind: "melee_slam",
          color: 0xf43f5e,
          fromX: 0,
          targetX: 0,
          aoeRadius: 60,
          isBossUlt: false,
          life: 0,
          maxLife: 0.5,
          seed: 1,
        };
      },
      (node) => {
        node.gfx.clear();
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.life = 0;
      }
    );

    this.sparkPool = new ObjectPool<SparkParticle>(
      48,
      180,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "add";
        gfx.visible = false;
        this.sparkLayer.addChild(gfx);
        return {
          gfx,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          life: 0,
          maxLife: 0.34,
          size: 2.2,
          gravity: 340,
        };
      },
      (p) => {
        p.gfx.clear();
        p.gfx.visible = false;
        p.life = 0;
      }
    );

    this.aftermathPool = new ObjectPool<GroundAftermath>(
      10,
      28,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "add";
        gfx.visible = false;
        this.aftermathLayer.addChild(gfx);
        return {
          gfx,
          x: 0,
          radius: 30,
          kind: "scorch",
          life: 0,
          maxLife: 1.5,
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
    this.screenHeight = Math.max(200, height);
  }

  setSettings(fullscreenEnabled: boolean, vfxOpacity: number): void {
    this.fullscreenEnabled = fullscreenEnabled;
    this.vfxOpacity = Math.max(0.1, Math.min(0.8, vfxOpacity));
  }

  /**
   * Bursts 12-20 directional pooled additive sparks on skill impacts or hits.
   */
  spawnHitSparks(
    x: number,
    y: number,
    isCrit: boolean,
    customColor?: number,
    customCount?: number
  ): void {
    const count = customCount ?? (isCrit ? 14 : 8);
    const primary = customColor ?? (isCrit ? 0xfacc15 : 0x7dd3fc);
    const secondary = isCrit ? 0xfb923c : 0xffffff;

    for (let i = 0; i < count; i++) {
      const p = this.sparkPool.acquire();
      const angle = -Math.PI * 0.08 - Math.random() * Math.PI * 0.84;
      const speed = (isCrit ? 110 : 72) + Math.random() * 115;
      p.x = x + (Math.random() - 0.5) * 10;
      p.y = y + (Math.random() - 0.5) * 8;
      p.vx = Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1);
      p.vy = -45 - Math.random() * 105;
      p.life = 0;
      p.maxLife = 0.24 + Math.random() * 0.18;
      p.size = isCrit ? 2.8 : 2.1;
      p.gravity = 350;
      p.gfx.clear();
      p.gfx
        .rect(-p.size / 2, -p.size / 2, p.size, p.size)
        .fill({ color: i % 2 === 0 ? primary : secondary });
      p.gfx.x = p.x;
      p.gfx.y = p.y;
      p.gfx.alpha = 0.95;
      p.gfx.visible = true;
    }
  }

  /**
   * Spawns a 1.5s ground aftermath mark (scorch, frost patch, bubbling poison, or holy sigil).
   */
  spawnAftermath(x: number, kind: AftermathKind, radius = 32): void {
    const node = this.aftermathPool.acquire();
    node.x = x;
    node.kind = kind;
    node.radius = radius;
    node.life = 0;
    node.maxLife = 1.5;
    node.seed = Math.random() * 1000;
    node.gfx.visible = true;
  }

  /**
   * Golden vertical pillar of light bursting upward when Hero levels up!
   */
  spawnLevelUpPillar(x: number): void {
    const gfx = new Graphics();
    gfx.blendMode = "add";
    this.ultimateLayer.addChild(gfx);
    this.levelPillars.push({ gfx, x, life: 0, maxLife: 1.25 });
    this.spawnHitSparks(x, this.groundY - 16, true, 0xfde047, 18);
  }

  spawnSkill(vfxType: string, casterX: number, targetX: number, isUltimate: boolean): void {
    const node = this.vfxPool.acquire();
    node.vfxType = vfxType;
    node.casterX = casterX;
    node.targetX = targetX;
    node.isUltimate = isUltimate;
    node.life = 0;
    node.maxLife = isUltimate ? 1.28 : 0.56;
    node.seed = Math.random() * 1000;
    node.impactFired = false;
    node.gfx.visible = true;
    node.gfx.alpha = 1;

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
    const node = this.monsterVfxPool.acquire();
    node.kind = kind;
    node.color = parseHexColor(colorHex);
    node.fromX = fromX;
    node.targetX = targetX;
    node.aoeRadius = Math.max(24, aoeRadius);
    node.isBossUlt = isBossUlt;
    node.life = 0;
    node.maxLife = isBossUlt ? 1.05 : kind === "beam" || kind === "life_drain" ? 0.58 : 0.46;
    node.seed = Math.random() * 1000;
    node.gfx.visible = true;
    node.gfx.alpha = 1;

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
      p.gfx.alpha = 1 - t;
      return true;
    });

    this.aftermathPool.forEachActive((m) => {
      m.life += dt;
      if (m.life >= m.maxLife) return false;
      this.drawGroundAftermath(m, m.life / m.maxLife);
      return true;
    });

    // Update Level Up golden pillars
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

  private get groundY(): number {
    return Math.round(this.screenHeight - 4);
  }

  private get safeUltAlpha(): number {
    // Strictly keep full-screen ultimate alpha in 0.25-0.40 sweet spot (respecting user slider)
    return Math.max(0.22, Math.min(0.4, this.vfxOpacity));
  }

  // ==========================================================================
  // SHARED GEOMETRY HELPERS (Magic Circle, Fractal Lightning, Detailed Arrow)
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
    g.ellipse(cx, cy, rx, ry).stroke({ color, width: 2, alpha });
    g.ellipse(cx, cy, rx * 0.72, ry * 0.72).stroke({ color: 0xffffff, width: 1.1, alpha: alpha * 0.8 });
    // Rotating hexagram/runic spokes inside circle
    for (let i = 0; i < 6; i++) {
      const a1 = rot + (i * Math.PI) / 3;
      const a2 = rot + ((i + 2) * Math.PI) / 3;
      g.moveTo(cx + Math.cos(a1) * rx * 0.92, cy + Math.sin(a1) * ry * 0.92)
        .lineTo(cx + Math.cos(a2) * rx * 0.92, cy + Math.sin(a2) * ry * 0.92)
        .stroke({ color, width: 1, alpha: alpha * 0.7 });
    }
  }

  private drawCastAnticipation(
    g: Graphics,
    casterX: number,
    color: number,
    stageT: number,
    seed: number
  ): void {
    const gy = this.groundY;
    const alpha = Math.sin(stageT * Math.PI) * 0.85;
    // Rotating magic circle under Hero feet
    this.drawMagicCircle(g, casterX, gy - 3, 12 + stageT * 14, 4 + stageT * 3, stageT * 4, color, alpha);
    // Inward-flowing energy motes converging toward Hero weapon
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 + seed;
      const dist = (1 - stageT) * 26 + 4;
      const px = casterX + Math.cos(ang) * dist;
      const py = gy - 18 + Math.sin(ang) * (dist * 0.65);
      g.circle(px, py, 2).fill({ color: i % 2 === 0 ? color : 0xffffff, alpha });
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
    const pts: [number, number][] = [[x1, y1]];
    for (let i = 1; i < segments; i++) {
      const frac = i / segments;
      const bx = x1 + (x2 - x1) * frac + (seededRand(seed + i * 7.3) - 0.5) * jitter;
      const by = y1 + (y2 - y1) * frac;
      pts.push([bx, by]);
    }
    pts.push([x2, y2]);

    // Outer glow halo
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color, width: 7.5, alpha: alpha * 0.45 });

    // Mid electric bolt
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color, width: 3.4, alpha: alpha * 0.85 });

    // Blazing white core
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color: 0xffffff, width: 1.5, alpha });

    // Secondary fractal branches
    for (let i = 2; i < pts.length - 1; i += 2) {
      const [px, py] = pts[i];
      const bDir = seededRand(seed + i * 19) > 0.5 ? 1 : -1;
      const bx = px + bDir * (10 + seededRand(seed + i * 31) * 16);
      const by = py + 12 + seededRand(seed + i * 43) * 14;
      g.moveTo(px, py)
        .lineTo((px + bx) * 0.5 + bDir * 4, (py + by) * 0.5)
        .lineTo(bx, by)
        .stroke({ color, width: 1.6, alpha: alpha * 0.72 });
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
    trailLen = 30
  ): void {
    const len = Math.hypot(vx, vy) || 1;
    const dx = vx / len;
    const dy = vy / len;
    const nx = -dy;
    const ny = dx;

    // Luminous tapered ribbon trail
    g.poly([
      x, y,
      x - dx * trailLen + nx * 2.5, y - dy * trailLen + ny * 2.5,
      x - dx * trailLen - nx * 2.5, y - dy * trailLen - ny * 2.5,
    ]).fill({ color: trailColor, alpha: alpha * 0.45 });

    // Arrow shaft
    const shaftLen = 14;
    g.moveTo(x - dx * shaftLen, y - dy * shaftLen)
      .lineTo(x, y)
      .stroke({ color: 0xfef3c7, width: 2, alpha });

    // Glowing arrowhead tip
    g.poly([
      x + dx * 5, y + dy * 5,
      x - dx * 2 + nx * 3.5, y - dy * 2 + ny * 3.5,
      x - dx * 2 - nx * 3.5, y - dy * 2 - ny * 3.5,
    ]).fill({ color: tipColor, alpha });
    g.circle(x + dx * 2, y + dy * 2, 1.8).fill({ color: 0xffffff, alpha });

    // Fletching feathers at tail
    const fx = x - dx * shaftLen;
    const fy = y - dy * shaftLen;
    g.moveTo(fx, fy)
      .lineTo(fx - dx * 4 + nx * 3.5, fy - dy * 4 + ny * 3.5)
      .moveTo(fx, fy)
      .lineTo(fx - dx * 4 - nx * 3.5, fy - dy * 4 - ny * 3.5)
      .stroke({ color: 0xffffff, width: 1.4, alpha: alpha * 0.9 });
  }

  // ==========================================================================
  // GROUND AFTERMATH (1.5s scorch / frost / bubbling poison / holy sigil)
  // ==========================================================================
  private drawGroundAftermath(m: GroundAftermath, t: number): void {
    const g = m.gfx;
    g.clear();
    const gy = this.groundY - 2;
    const fade = Math.max(0, 1 - t);

    if (m.kind === "scorch") {
      g.ellipse(m.x, gy, m.radius, 5.5).fill({ color: 0x7c2d12, alpha: 0.32 * fade });
      g.ellipse(m.x, gy, m.radius * 0.65, 3.5).stroke({ color: 0xf97316, width: 1.5, alpha: 0.65 * fade });
      // Rising faint glowing ember sparks
      for (let i = 0; i < 3; i++) {
        const p = (t * 2.2 + i * 0.33 + m.seed) % 1;
        const ex = m.x + (seededRand(m.seed + i * 9) - 0.5) * m.radius * 1.2;
        const ey = gy - p * 18;
        g.rect(ex, ey, 2, 2).fill({ color: 0xfb923c, alpha: (1 - p) * fade * 0.85 });
      }
    } else if (m.kind === "frost") {
      g.ellipse(m.x, gy, m.radius, 5.5).fill({ color: 0x0284c7, alpha: 0.28 * fade });
      g.ellipse(m.x, gy, m.radius, 5.5).stroke({ color: 0xbae6fd, width: 1.4, alpha: 0.72 * fade });
      // Tiny crystal shards jutting out
      for (let i = -2; i <= 2; i++) {
        const cx = m.x + i * (m.radius * 0.35);
        g.poly([cx - 2.5, gy, cx, gy - 7 * fade, cx + 2.5, gy]).fill({
          color: 0xe0f2fe,
          alpha: 0.65 * fade,
        });
      }
    } else if (m.kind === "poison") {
      g.ellipse(m.x, gy, m.radius, 5.5).fill({ color: 0x15803d, alpha: 0.35 * fade });
      g.ellipse(m.x, gy, m.radius, 5.5).stroke({ color: 0x4ade80, width: 1.5, alpha: 0.72 * fade });
      // Bubbling toxic droplets
      for (let i = 0; i < 3; i++) {
        const p = (t * 2.5 + i * 0.37 + m.seed) % 1;
        const bx = m.x + Math.sin(m.seed + i * 3 + t * 5) * (m.radius * 0.6);
        const by = gy - p * 14;
        g.circle(bx, by, 2 + (1 - p) * 1.4).stroke({ color: 0x86efac, width: 1.1, alpha: (1 - p) * fade });
      }
    } else {
      this.drawMagicCircle(g, m.x, gy, m.radius, 5.5, t * 2.5, 0xfacc15, 0.55 * fade);
    }
  }

  // ==========================================================================
  // LEVEL UP GOLDEN PILLAR
  // ==========================================================================
  private drawLevelUpPillar(lp: LevelUpPillar, t: number): void {
    const g = lp.gfx;
    g.clear();
    const gy = this.groundY;
    const h = Math.min(240, this.screenHeight * 0.32);
    const fade = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
    const width = 26 * (1 - t * 0.45);

    g.rect(lp.x - width, gy - h, width * 2, h).fill({ color: 0xf59e0b, alpha: 0.24 * fade });
    g.rect(lp.x - width * 0.45, gy - h, width * 0.9, h).fill({ color: 0xfef08a, alpha: 0.42 * fade });
    g.rect(lp.x - width * 0.16, gy - h, width * 0.32, h).fill({ color: 0xffffff, alpha: 0.58 * fade });

    // Expanding golden ring at feet
    this.drawMagicCircle(g, lp.x, gy - 3, 14 + t * 44, 4 + t * 8, t * 5, 0xfde047, 0.75 * fade);

    // Rising golden motes
    for (let i = 0; i < 8; i++) {
      const mx = lp.x + Math.sin(t * 7 + i * 1.9) * (width * 0.9);
      const my = gy - ((t * 1.4 + i * 0.13) % 1) * h;
      g.circle(mx, my, 2.2).fill({ color: 0xfef9c3, alpha: fade * 0.9 });
    }
  }

  // ==========================================================================
  // NORMAL SKILL 3-STAGE VFX (Cast -> Execute -> Impact & Aftermath)
  // Compact around Taskbar (reaches <= 95px above Taskbar, never covers screen).
  // ==========================================================================
  private drawNormalSkill(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const y = gy - 17;
    const dir = node.targetX >= node.casterX ? 1 : -1;
    const fade = 1 - t;

    // Determine primary theme color & aftermath kind
    const themeMap: Record<string, { color: number; after: AftermathKind }> = {
      slash_wave: { color: 0xfacc15, after: "scorch" },
      whirlwind: { color: 0x38bdf8, after: "scorch" },
      shield_bash: { color: 0xfbbf24, after: "holy" },
      holy_aura: { color: 0xfef08a, after: "holy" },
      arrow_pierce: { color: 0x4ade80, after: "scorch" },
      arrow_multi: { color: 0x34d399, after: "scorch" },
      ice_arrow: { color: 0x38bdf8, after: "frost" },
      wind_arrow: { color: 0xa7f3d0, after: "holy" },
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
    const meta = themeMap[node.vfxType] ?? { color: 0xfacc15, after: "scorch" as AftermathKind };

    // STAGE 1: CAST / ANTICIPATION (t: 0.0 -> 0.24)
    if (t < 0.24) {
      this.drawCastAnticipation(g, node.casterX, meta.color, t / 0.24, node.seed);
    }

    // STAGE 3 TRIGGER: IMPACT BURST + 12-18 POOLED SPARKS + 1.5s GROUND AFTERMATH (fires once at t >= 0.62)
    if (!node.impactFired && t >= 0.62) {
      node.impactFired = true;
      const impactX =
        node.vfxType === "whirlwind" || node.vfxType === "holy_aura" || node.vfxType === "summon_circle"
          ? node.casterX
          : node.targetX;
      this.spawnHitSparks(impactX, y, true, meta.color, 15);
      this.spawnAftermath(impactX, meta.after, 30);
    }

    // STAGE 2: EXECUTION (Detailed Multi-layer Skill Model)
    const execT = Math.max(0, Math.min(1, (t - 0.12) / 0.68));
    const impactT = Math.max(0, (t - 0.62) / 0.38);

    switch (node.vfxType) {
      case "slash_wave":
      case "venom_slash": {
        const isVenom = node.vfxType === "venom_slash";
        const edgeCol = isVenom ? 0x22c55e : 0xf59e0b;
        const innerCol = isVenom ? 0x86efac : 0xfef08a;
        const cx = node.casterX + (node.targetX - node.casterX) * execT;
        // Multi-layer Crescent Energy Slash with white core & wind-tear streaks
        const startA = dir > 0 ? -Math.PI * 0.52 : Math.PI * 0.48;
        const endA = dir > 0 ? Math.PI * 0.52 : Math.PI * 1.52;
        g.arc(cx, y, 22, startA, endA).stroke({ color: edgeCol, width: 9, alpha: fade * 0.55 });
        g.arc(cx, y, 20, startA, endA).stroke({ color: innerCol, width: 4.5, alpha: fade * 0.85 });
        g.arc(cx, y, 19, startA + 0.1, endA - 0.1).stroke({ color: 0xffffff, width: 2, alpha: fade });
        // Trailing wind-tear streaks behind crescent
        for (let i = -1; i <= 1; i++) {
          g.moveTo(cx - dir * 28, y + i * 8)
            .lineTo(cx - dir * 4, y + i * 5)
            .stroke({ color: innerCol, width: 1.6, alpha: fade * 0.7 });
        }
        // Venom droplets if venom_slash
        if (isVenom) {
          for (let i = 0; i < 4; i++) {
            const dx = cx - dir * (6 + i * 7);
            const dy = y + Math.sin(node.seed + i * 2) * 10 + execT * 8;
            g.circle(dx, dy, 2.2).fill({ color: 0x4ade80, alpha: fade * 0.9 });
          }
        }
        break;
      }

      case "whirlwind": {
        const r = 20 + execT * 52;
        const spin = t * 14;
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * Math.PI * 2) / 3;
          g.arc(node.casterX, y, r, a, a + 1.4).stroke({ color: 0x38bdf8, width: 7, alpha: fade * 0.55 });
          g.arc(node.casterX, y, r - 2, a + 0.1, a + 1.25).stroke({ color: 0xffffff, width: 2, alpha: fade });
        }
        g.ellipse(node.casterX, gy - 3, r * 0.95, 7).stroke({ color: 0x7dd3fc, width: 2.2, alpha: fade * 0.7 });
        break;
      }

      case "shield_bash":
      case "holy_aura": {
        const cx = node.vfxType === "holy_aura" ? node.casterX : node.targetX;
        const r = 14 + execT * 48;
        this.drawMagicCircle(g, cx, gy - 4, r, 7, t * 5, 0xfde047, fade * 0.85);
        g.rect(cx - 10 * fade, gy - 72, 20 * fade, 68).fill({ color: 0xfef08a, alpha: fade * 0.32 });
        g.rect(cx - 3 * fade, gy - 72, 6 * fade, 68).fill({ color: 0xffffff, alpha: fade * 0.5 });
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
        const trailCol = isIce ? 0x38bdf8 : isWind ? 0x34d399 : 0xfacc15;
        for (let i = 0; i < count; i++) {
          const offsetY = (i - (count - 1) / 2) * 8;
          const localT = Math.min(1, execT * 1.15 - i * 0.08);
          if (localT <= 0) continue;
          const ax = node.casterX + (node.targetX - node.casterX) * localT;
          this.drawDetailedArrow(g, ax, y + offsetY, dir, 0, tipCol, trailCol, fade, 32);
          if (isIce) {
            // Trailing snowflakes & polygonal ice crystals
            for (let k = 0; k < 3; k++) {
              const sx = ax - dir * (10 + k * 9);
              const sy = y + offsetY + Math.sin(node.seed + k * 4) * 5;
              g.poly([sx, sy - 3, sx + 3, sy, sx, sy + 3, sx - 3, sy]).fill({
                color: 0xe0f2fe,
                alpha: fade * 0.85,
              });
            }
          }
        }
        break;
      }

      case "fireball": {
        const fx = node.casterX + (node.targetX - node.casterX) * execT;
        const spin = t * 16;
        // Smoke & ember tail
        for (let i = 1; i <= 5; i++) {
          const tx = fx - dir * i * 7;
          const ty = y + Math.sin(node.seed + i * 2 + t * 14) * 3.5;
          g.circle(tx, ty, (6 - i) * 1.4).fill({
            color: i % 2 === 0 ? 0xea580c : 0xf97316,
            alpha: fade * (0.6 - i * 0.08),
          });
        }
        // Rotating outer flame petals around cracked magma core
        g.circle(fx, y, 12).fill({ color: 0xdc2626, alpha: fade * 0.55 });
        for (let i = 0; i < 4; i++) {
          const a = spin + (i * Math.PI) / 2;
          g.circle(fx + Math.cos(a) * 6, y + Math.sin(a) * 6, 4.5).fill({
            color: 0xf97316,
            alpha: fade * 0.85,
          });
        }
        g.circle(fx, y, 6.5).fill({ color: 0xfacc15, alpha: fade });
        g.circle(fx, y, 3.2).fill({ color: 0xffffff, alpha: fade });
        // Magma fissure lines
        g.moveTo(fx - 4, y - 3).lineTo(fx + 3, y + 4).stroke({ color: 0x7c2d12, width: 1.2, alpha: fade });
        break;
      }

      case "lightning": {
        const topY = Math.max(0, gy - 98);
        this.drawFractalLightning(
          g,
          node.targetX + (seededRand(node.seed) - 0.5) * 16,
          topY,
          node.targetX,
          gy - 4,
          7,
          24,
          0x818cf8,
          fade,
          node.seed + Math.floor(t * 14)
        );
        // Ground electric impact dome
        g.ellipse(node.targetX, gy - 4, 16 + execT * 28, 6).stroke({
          color: 0x38bdf8,
          width: 2.8,
          alpha: fade,
        });
        g.circle(node.targetX, gy - 10, 9 * fade).fill({ color: 0xe0e7ff, alpha: fade * 0.9 });
        break;
      }

      case "frost_nova": {
        const cx = node.targetX;
        const r = 16 + execT * 52;
        // Sharp polygonal ice crystals bursting outward!
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI * 2) / 8 + node.seed;
          const dist = r * 0.65;
          const ix = cx + Math.cos(ang) * dist;
          const iy = y + Math.sin(ang) * (dist * 0.42);
          g.poly([
            ix, iy - 7,
            ix + 4, iy,
            ix, iy + 5,
            ix - 4, iy,
          ]).fill({ color: 0x7dd3fc, alpha: fade * 0.85 });
          g.poly([ix, iy - 5, ix + 2, iy, ix, iy + 3, ix - 2, iy]).fill({
            color: 0xffffff,
            alpha: fade,
          });
        }
        g.ellipse(cx, gy - 3, r, 7).stroke({ color: 0x38bdf8, width: 2.5, alpha: fade });
        break;
      }

      case "shadow_clone":
      case "dagger_fan": {
        const isDagger = node.vfxType === "dagger_fan";
        if (isDagger) {
          for (let i = -2; i <= 2; i++) {
            const dx = node.casterX + (node.targetX - node.casterX) * execT + i * 8;
            const dy = y + i * 5;
            this.drawDetailedArrow(g, dx, dy, dir, i * 0.1, 0x4ade80, 0xa855f7, fade, 18);
          }
        } else {
          // Shadow clone silhouette dashing + crisp purple/white X-slash!
          const cloneX = node.casterX + (node.targetX - node.casterX) * execT;
          g.ellipse(cloneX - dir * 10, gy - 16, 8, 13).fill({ color: 0x9333ea, alpha: fade * 0.45 });
          g.moveTo(node.targetX - 18, y - 15)
            .lineTo(node.targetX + 18, y + 13)
            .moveTo(node.targetX + 18, y - 15)
            .lineTo(node.targetX - 18, y + 13)
            .stroke({ color: 0xc084fc, width: 6, alpha: fade * 0.7 });
          g.moveTo(node.targetX - 16, y - 13)
            .lineTo(node.targetX + 16, y + 11)
            .moveTo(node.targetX + 16, y - 13)
            .lineTo(node.targetX - 16, y + 11)
            .stroke({ color: 0xffffff, width: 2, alpha: fade });
        }
        break;
      }

      case "summon_circle": {
        const r = 14 + execT * 28;
        this.drawMagicCircle(g, node.casterX, gy - 3, r, 6.5, t * 6, 0x2dd4bf, fade);
        g.rect(node.casterX - 8, gy - 54, 16, 50).fill({ color: 0x5eead4, alpha: fade * 0.25 });
        break;
      }

      default: {
        // Arcane Bolt / Soul Bolt: luminous multi-ring orb with spiralling ribbon
        const bx = node.casterX + (node.targetX - node.casterX) * execT;
        const by = y - Math.sin(execT * Math.PI) * 14;
        g.moveTo(node.casterX, y)
          .quadraticCurveTo((node.casterX + bx) * 0.5, y - 18, bx, by)
          .stroke({ color: meta.color, width: 4.5, alpha: fade * 0.55 });
        g.circle(bx, by, 7.5).fill({ color: meta.color, alpha: fade * 0.85 });
        g.circle(bx, by, 3.5).fill({ color: 0xffffff, alpha: fade });
        break;
      }
    }

    // STAGE 3: IMPACT EXPANDING SHOCKWAVE RING (t: 0.62 -> 1.0)
    if (impactT > 0) {
      const ix =
        node.vfxType === "whirlwind" || node.vfxType === "holy_aura" || node.vfxType === "summon_circle"
          ? node.casterX
          : node.targetX;
      const shockR = 12 + impactT * 46;
      const shockFade = 1 - impactT;
      g.ellipse(ix, gy - 4, shockR, 6 + impactT * 6).stroke({
        color: meta.color,
        width: 3.2 * shockFade,
        alpha: shockFade * 0.85,
      });
      g.ellipse(ix, gy - 4, shockR * 0.68, 4 + impactT * 4).stroke({
        color: 0xffffff,
        width: 1.5 * shockFade,
        alpha: shockFade,
      });
    }
  }

  // ==========================================================================
  // FULL-SCREEN TRANSLUCENT ULTIMATES (3-Stage, alpha strictly 0.25-0.40)
  // ==========================================================================
  private drawUltimate(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const tx = node.targetX;
    const baseA = this.safeUltAlpha;
    const envelope = t < 0.16 ? t / 0.16 : t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
    const a = baseA * envelope;
    const useFull = this.fullscreenEnabled && this.screenHeight > 180;
    const topBound = useFull ? Math.round(this.screenHeight * 0.25) : Math.max(0, gy - 110);

    // Stage 1: Cast Magic Circle opens at Hero
    if (t < 0.25) {
      this.drawCastAnticipation(g, node.casterX, 0xfacc15, t / 0.25, node.seed);
    }

    // Stage 3: Impact burst + 20 pooled sparks + Ground Aftermath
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
      this.spawnHitSparks(tx, gy - 18, true, col, 20);
      this.spawnAftermath(tx, after, 56);
    }

    if (node.vfxType === "ult_judgment") {
      // Rotating Runic Sky Circle -> Giant Holy Sword + Crackling Lightning -> Shockwave!
      const dropT = Math.min(1, Math.max(0, (t - 0.1) / 0.34));
      const swordH = useFull ? Math.min(360, this.screenHeight * 0.44) : 120;
      const tipY = topBound + (gy - topBound) * dropT;
      const hiltY = tipY - swordH;

      // Sky Runic Circle
      this.drawMagicCircle(g, tx, topBound + 18, 52 * Math.min(1, t * 4), 14, t * 5, 0xfde047, a * 1.1);

      // Giant translucent Holy Sword (multi-layer gold + white core)
      g.poly([
        tx, tipY,
        tx - 16, tipY - 38,
        tx - 12, hiltY + 26,
        tx + 12, hiltY + 26,
        tx + 16, tipY - 38,
      ]).fill({ color: 0xf59e0b, alpha: a * 0.85 });
      g.poly([
        tx, tipY - 8,
        tx - 6, tipY - 36,
        tx - 5, hiltY + 28,
        tx + 5, hiltY + 28,
        tx + 6, tipY - 36,
      ]).fill({ color: 0xffffff, alpha: a * 1.15 });
      // Ornate crossguard & pommel
      g.rect(tx - 38, hiltY + 18, 76, 10).fill({ color: 0xfde047, alpha: a * 1.05 });
      g.rect(tx - 6, hiltY - 12, 12, 32).fill({ color: 0xfbbf24, alpha: a });

      // Crackling Holy Lightning arcs hugging the descending blade!
      if (dropT > 0.35) {
        this.drawFractalLightning(
          g,
          tx - 24,
          hiltY + 40,
          tx - 14,
          tipY - 10,
          5,
          16,
          0xfde047,
          a * 1.1,
          node.seed + Math.floor(t * 16)
        );
        this.drawFractalLightning(
          g,
          tx + 24,
          hiltY + 40,
          tx + 14,
          tipY - 10,
          5,
          16,
          0x38bdf8,
          a * 0.95,
          node.seed + 99 + Math.floor(t * 16)
        );
      }

      // Ground Shockwave Rings
      if (dropT >= 0.95) {
        const s = (t - 0.42) / 0.58;
        g.ellipse(tx, gy - 4, 24 + s * 220, 10 + s * 16).stroke({
          color: 0xfde047,
          width: 4.5,
          alpha: a * 1.2 * (1 - s),
        });
      }
    } else if (node.vfxType === "ult_arrow_rain") {
      // Rotating Emerald Targeting Circle + Dense Volley of Feathered Glowing Arrows
      const span = Math.min(480, this.screenWidth * 0.42);
      this.drawMagicCircle(g, tx, topBound + 12, span * 0.22, 12, t * 6, 0x4ade80, a);

      const arrowCount = 18;
      for (let i = 0; i < arrowCount; i++) {
        const frac = (i + 0.5) / arrowCount;
        const landX = Math.max(40, Math.min(this.screenWidth - 40, tx - span * 0.5 + frac * span));
        const delay = seededRand(node.seed + i * 3.1) * 0.32;
        const lt = Math.min(1, Math.max(0, (t - delay) / 0.48));
        if (lt <= 0) continue;

        const startX = landX - 105;
        const curX = startX + (landX - startX) * lt;
        const curY = topBound + (gy - topBound) * lt;
        this.drawDetailedArrow(
          g,
          curX,
          curY,
          105,
          gy - topBound,
          i % 2 === 0 ? 0x4ade80 : 0xfde047,
          0x22c55e,
          a * 1.15,
          44
        );
        if (lt > 0.92) {
          g.ellipse(landX, gy - 3, 14, 4).stroke({ color: 0x86efac, width: 1.8, alpha: a });
        }
      }
    } else if (node.vfxType === "ult_meteor") {
      // Swirling Crimson Portal -> Magma-cracked Meteor + Fractal Storm Lightning -> Giant Shockwave!
      const dropT = Math.min(1, Math.max(0, (t - 0.1) / 0.38));
      const startX = tx - 170;
      const mx = startX + (tx - startX) * dropT;
      const my = topBound + (gy - 12 - topBound) * dropT;

      this.drawMagicCircle(g, startX, topBound, 44, 14, t * 7, 0xf97316, a * (1 - dropT * 0.6));

      if (dropT < 0.98) {
        // Smoke & ember trail
        for (let i = 1; i <= 6; i++) {
          const px = mx - (tx - startX) * 0.06 * i;
          const py = my - (gy - topBound) * 0.06 * i;
          g.circle(px, py, (26 - i * 3)).fill({ color: 0xea580c, alpha: a * (0.6 - i * 0.07) });
        }
        // Cracked magma meteor sphere
        g.circle(mx, my, 30).fill({ color: 0xdc2626, alpha: a * 0.75 });
        g.circle(mx, my, 21).fill({ color: 0xf97316, alpha: a });
        g.circle(mx, my, 12).fill({ color: 0xfef08a, alpha: a * 1.15 });
        g.moveTo(mx - 12, my - 8).lineTo(mx + 4, my + 2).lineTo(mx + 12, my - 5)
          .stroke({ color: 0x450a0a, width: 2.2, alpha: a });
      } else {
        const s = (t - 0.45) / 0.55;
        g.circle(tx, gy - 12, 26 + s * 115).fill({ color: 0xf97316, alpha: a * 0.75 * (1 - s) });
        g.ellipse(tx, gy - 4, 34 + s * 220, 12 + s * 18).stroke({
          color: 0xfde047,
          width: 4.5,
          alpha: a * 1.2 * (1 - s),
        });
      }

      // Accompanying Storm Lightning Bolts
      if (t > 0.28 && t < 0.82) {
        for (let i = -1; i <= 1; i += 2) {
          this.drawFractalLightning(
            g,
            tx + i * 85,
            topBound,
            tx + i * 65,
            gy - 4,
            6,
            26,
            0x38bdf8,
            a * 1.05,
            node.seed + i * 51 + Math.floor(t * 14)
          );
        }
      }
    } else if (node.vfxType === "ult_phantom") {
      // Shadow Dance: 5 Shadow Clone Silhouettes criss-crossing slashes!
      const bandTop = Math.max(topBound, gy - 165);
      const span = Math.min(340, this.screenWidth * 0.3);
      this.drawMagicCircle(g, tx, gy - 4, 58, 12, -t * 7, 0xc084fc, a);

      for (let i = 0; i < 5; i++) {
        const phase = Math.min(1, Math.max(0, t * 1.8 - i * 0.12));
        if (phase <= 0) continue;
        const dir = i % 2 === 0 ? 1 : -1;
        const x1 = tx - dir * (span * 0.5) + (i - 2) * 24;
        const y1 = bandTop + ((i * 29) % 85);
        const x2 = tx + dir * (span * 0.5) - (i - 2) * 18;
        const y2 = gy - 12 - ((i * 19) % 40);
        const cx = x1 + (x2 - x1) * phase;
        const cy = y1 + (y2 - y1) * phase;

        // Criss-crossing purple/white slash line
        g.moveTo(x1, y1).lineTo(cx, cy).stroke({ color: 0xa855f7, width: 8, alpha: a * 0.9 });
        g.moveTo(x1, y1).lineTo(cx, cy).stroke({ color: 0xffffff, width: 2.2, alpha: a * 1.2 });

        // Translucent shadow clone silhouette at slash tip!
        g.ellipse(cx, cy, 8, 14).fill({ color: 0x7c3aed, alpha: a * 0.85 * (1 - phase * 0.5) });
        g.circle(cx, cy - 11, 4.5).fill({ color: 0xe879f9, alpha: a * 0.9 });
      }
    } else {
      // Summoner Ultimate: Rotating Ancient Runic Circle mid-screen pouring beam onto Taskbar!
      const circleY = useFull ? Math.round(this.screenHeight * 0.52) : gy - 78;
      const r = 46 + Math.min(1, t * 3) * 38;
      this.drawMagicCircle(g, tx, circleY, r, r * 0.32, t * 4.5, 0x2dd4bf, a * 1.15);
      // Translucent vertical summoning beam
      g.rect(tx - 24, circleY, 48, gy - circleY).fill({ color: 0x14b8a6, alpha: a * 0.65 });
      g.rect(tx - 8, circleY, 16, gy - circleY).fill({ color: 0xffffff, alpha: a * 0.9 });
      // Ground shockwave
      this.drawMagicCircle(g, tx, gy - 4, 24 + t * 120, 8 + t * 14, -t * 5, 0x5eead4, a * 1.1);
    }
  }

  // ==========================================================================
  // MONSTER SKILL VFX (All 10 Archetypes — blendMode = 'add')
  // ==========================================================================
  private drawMonsterSkill(node: ActiveMonsterSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const y = gy - 17;
    const col = node.color;
    const fade = 1 - t;
    const dir = node.targetX >= node.fromX ? 1 : -1;

    switch (node.kind) {
      case "melee_slam": {
        const r = 14 + t * Math.min(95, node.aoeRadius);
        g.ellipse(node.fromX, gy - 4, r, 7 + t * 4).stroke({ color: col, width: 4, alpha: fade * 0.8 });
        g.ellipse(node.fromX, gy - 4, r * 0.65, 4 + t * 2).stroke({ color: 0xffffff, width: 1.6, alpha: fade });
        const h = Math.round(24 * fade);
        g.rect(node.fromX - r, gy - h, 5, h).fill({ color: col, alpha: fade * 0.65 });
        g.rect(node.fromX + r - 5, gy - h, 5, h).fill({ color: col, alpha: fade * 0.65 });
        break;
      }

      case "projectile": {
        const travel = Math.min(1, t * 1.45);
        const cx = node.fromX + (node.targetX - node.fromX) * travel;
        g.moveTo(cx - dir * 24, y).lineTo(cx, y).stroke({ color: col, width: 6, alpha: fade * 0.65 });
        g.circle(cx, y, 7).fill({ color: col, alpha: fade * 0.85 });
        g.circle(cx, y, 3.5).fill({ color: 0xffffff, alpha: fade });
        if (travel >= 0.92) {
          g.circle(node.targetX, y, 10 + t * 16).stroke({ color: col, width: 2.5, alpha: fade });
        }
        break;
      }

      case "beam": {
        const len = Math.min(240, node.aoeRadius);
        const endX = node.fromX + dir * len * Math.min(1, t * 3.5);
        const pulse = 1 + Math.sin(t * 30) * 0.2;
        g.moveTo(node.fromX, y).lineTo(endX, y).stroke({ color: col, width: 12 * pulse, alpha: fade * 0.55 });
        g.moveTo(node.fromX, y).lineTo(endX, y).stroke({ color: 0xffffff, width: 3.5, alpha: fade * 0.95 });
        g.circle(endX, y, 8 * fade).fill({ color: col, alpha: fade * 0.8 });
        break;
      }

      case "dash_knockback": {
        g.moveTo(node.fromX, y).lineTo(node.targetX, y).stroke({ color: col, width: 8, alpha: fade * 0.55 });
        g.moveTo(node.fromX, y).lineTo(node.targetX, y).stroke({ color: 0xffffff, width: 2, alpha: fade * 0.85 });
        g.ellipse(node.targetX, y, 12 + t * 22, 16 + t * 8).stroke({ color: col, width: 3, alpha: fade });
        break;
      }

      case "rain_aoe": {
        const span = Math.min(130, node.aoeRadius * 1.4);
        const topY = Math.max(0, gy - 96);
        for (let i = 0; i < 9; i++) {
          const dropX = node.targetX - span * 0.5 + ((i * 29 + node.seed) % span);
          const localT = Math.min(1, Math.max(0, t * 1.5 - (i % 4) * 0.12));
          const cy = topY + (gy - topY) * localT;
          g.moveTo(dropX, cy - 14).lineTo(dropX, cy).stroke({ color: col, width: 3.5, alpha: fade * 0.8 });
          g.circle(dropX, cy, 2.5).fill({ color: 0xffffff, alpha: fade });
          if (localT > 0.9) {
            g.ellipse(dropX, gy - 3, 8, 3).stroke({ color: col, width: 1.5, alpha: fade });
          }
        }
        break;
      }

      case "ground_trap": {
        const r = Math.min(54, node.aoeRadius);
        g.ellipse(node.targetX, gy - 3, r * (0.4 + t * 0.6), 7).fill({ color: col, alpha: fade * 0.42 });
        g.ellipse(node.targetX, gy - 3, r, 7).stroke({ color: col, width: 2.5, alpha: fade });
        break;
      }

      case "summon": {
        const r = 14 + t * 34;
        g.ellipse(node.fromX, gy - 4, r, 7).stroke({ color: col, width: 3, alpha: fade });
        g.rect(node.fromX - 10, gy - 58, 20, 54).fill({ color: col, alpha: fade * 0.25 });
        break;
      }

      case "shield": {
        const r = 16 + t * 16;
        g.circle(node.fromX, gy - 18, r).stroke({ color: col, width: 4, alpha: fade * 0.85 });
        g.circle(node.fromX, gy - 18, r * 0.8).fill({ color: col, alpha: fade * 0.25 });
        break;
      }

      case "life_drain": {
        const midX = (node.fromX + node.targetX) * 0.5;
        const midY = y - 14 - Math.sin(t * Math.PI) * 8;
        g.moveTo(node.targetX, y)
          .quadraticCurveTo(midX, midY, node.fromX, y)
          .stroke({ color: col, width: 5, alpha: fade * 0.75 });
        g.moveTo(node.targetX, y)
          .quadraticCurveTo(midX, midY, node.fromX, y)
          .stroke({ color: 0xffffff, width: 1.6, alpha: fade });
        for (let k = 0; k < 3; k++) {
          const p = (t * 1.4 + k * 0.28) % 1;
          const ox = node.targetX + (node.fromX - node.targetX) * p;
          const oy = y - Math.sin(p * Math.PI) * 14;
          g.circle(ox, oy, 3.5).fill({ color: 0xffffff, alpha: fade });
        }
        break;
      }

      case "boss_ultimate": {
        const ultAlpha = Math.min(0.28, this.vfxOpacity * 0.9) * (t < 0.2 ? t / 0.2 : fade);
        if (this.fullscreenEnabled && this.screenHeight > 180) {
          g.rect(0, 0, this.screenWidth, 56).fill({ color: col, alpha: ultAlpha * 0.55 });
          g.rect(node.targetX - 38, 0, 76, gy).fill({ color: col, alpha: ultAlpha * 0.45 });
          g.rect(node.targetX - 10, 0, 20, gy).fill({ color: 0xffffff, alpha: ultAlpha * 0.55 });
        }
        const r = 24 + t * Math.min(200, node.aoeRadius * 1.3);
        g.ellipse(node.targetX, gy - 4, r, 10 + t * 8).stroke({
          color: col,
          width: 4.5,
          alpha: fade * 0.9,
        });
        g.ellipse(node.targetX, gy - 4, r * 0.72, 6 + t * 5).stroke({
          color: 0xffffff,
          width: 2,
          alpha: fade,
        });
        break;
      }
    }
  }
}
