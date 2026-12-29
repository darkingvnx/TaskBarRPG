import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { MonsterSkillKind } from "../types";
import { ObjectPool } from "./objectPool";
import { safeArc, safeLine, safePolyline, safeQuadratic } from "./safeGraphics";
import { spriteManager } from "./spriteManager";

interface SpriteVfxNode {
  sprite: Sprite;
  frames: Texture[] | null;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startScale: number;
  endScale: number;
  baseAlpha: number;
  spinSpeed: number;
  flipX: number;
  life: number;
  maxLife: number;
  motion: "burst" | "projectile" | "fall" | "rise";
  impactVfxKey: string | null;
  impactFired: boolean;
}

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
 * v7.2 Pixel Art Sprite VFX + Calm Fallback System:
 * - Primary: Object-pooled Pixel Art VFX sprites sliced from `vfx_sheet.png` (64 cells),
 *   soft comfortable alpha (0.65-0.85), zero `(0, 0)` coordinates.
 * - Fallback: Procedural compact Graphics VFX if `vfx_sheet.png` is missing.
 */
export class VfxSystem {
  public readonly container = new Container();

  private aftermathLayer = new Container();
  private ultimateLayer = new Container();
  private normalLayer = new Container();
  private spriteVfxLayer = new Container();
  private sparkLayer = new Container();

  private spriteVfxPool: ObjectPool<SpriteVfxNode>;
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
      this.spriteVfxLayer,
      this.sparkLayer
    );

    this.spriteVfxPool = new ObjectPool<SpriteVfxNode>(
      12,
      28,
      () => {
        const sprite = new Sprite(Texture.EMPTY);
        sprite.anchor.set(0.5, 0.5);
        sprite.visible = false;
        this.spriteVfxLayer.addChild(sprite);
        return {
          sprite,
          frames: null,
          startX: 100,
          startY: 50,
          endX: 100,
          endY: 50,
          startScale: 0.5,
          endScale: 1.0,
          baseAlpha: 0.78,
          spinSpeed: 0,
          flipX: 1,
          life: 0,
          maxLife: 0.42,
          motion: "burst",
          impactVfxKey: null,
          impactFired: false,
        };
      },
      (n) => {
        n.sprite.visible = false;
        n.sprite.alpha = 1;
        n.sprite.rotation = 0;
        n.sprite.scale.set(1, 1);
        n.frames = null;
        n.life = 0;
        n.impactVfxKey = null;
        n.impactFired = false;
      }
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

  private spawnSpriteVfxNode(opts: {
    texture: Texture;
    frames?: Texture[] | null;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    targetSize: number;
    maxLife: number;
    baseAlpha: number;
    motion: "burst" | "projectile" | "fall" | "rise";
    flipX?: number;
    spinSpeed?: number;
    impactVfxKey?: string | null;
  }): void {
    // Hard anti-(0,0) guard: never spawn at invalid or origin coordinates
    if (
      !this.isValidCoord(opts.startX) ||
      !this.isValidCoord(opts.endX) ||
      !Number.isFinite(opts.startY) ||
      !Number.isFinite(opts.endY)
    ) {
      return;
    }
    const sx = this.clampX(opts.startX);
    const ex = this.clampX(opts.endX);
    const sy = Math.max(this.stripTopY + 4, Math.min(this.groundY - 4, opts.startY));
    const ey = Math.max(this.stripTopY + 4, Math.min(this.groundY - 4, opts.endY));

    const node = this.spriteVfxPool.acquire();
    node.frames = opts.frames && opts.frames.length > 1 ? opts.frames : null;
    node.sprite.texture = node.frames ? node.frames[0] : opts.texture;
    const refTex = node.sprite.texture;
    const baseScale = opts.targetSize / Math.max(1, Math.max(refTex.width, refTex.height));
    node.startX = sx;
    node.startY = sy;
    node.endX = ex;
    node.endY = ey;
    node.startScale = opts.motion === "burst" ? baseScale * 0.55 : baseScale * 0.92;
    node.endScale = opts.motion === "burst" ? baseScale * 1.12 : baseScale;
    node.baseAlpha = Math.max(0.25, Math.min(0.85, opts.baseAlpha));
    node.spinSpeed = opts.spinSpeed ?? 0;
    node.flipX = opts.flipX ?? 1;
    node.life = 0;
    node.maxLife = opts.maxLife;
    node.motion = opts.motion;
    node.impactVfxKey = opts.impactVfxKey ?? null;
    node.impactFired = false;

    node.sprite.x = Math.round(sx);
    node.sprite.y = Math.round(sy);
    node.sprite.scale.set(node.startScale * node.flipX, node.startScale);
    node.sprite.alpha = node.baseAlpha;
    node.sprite.rotation =
      opts.motion === "projectile" ? Math.atan2(ey - sy, ex - sx) : 0;
    node.sprite.visible = true;
  }

  /**
   * Compact golden pillar + crisp `LEVEL UP!` pixel art sprite when Hero levels up.
   */
  spawnLevelUpPillar(x: number): void {
    if (this.focusMode || !this.isValidCoord(x)) return;
    const safeX = this.clampX(x);
    const lvAnim = spriteManager.getVfxAnim("level_up");
    const lvTex = lvAnim?.allFrames[0] ?? spriteManager.getVfxTexture("level_up");
    if (lvTex) {
      this.spawnSpriteVfxNode({
        texture: lvTex,
        frames: lvAnim?.allFrames ?? null,
        startX: safeX,
        startY: this.groundY - 26,
        endX: safeX,
        endY: this.groundY - 56,
        targetSize: 56,
        maxLife: 1.15,
        baseAlpha: 0.85,
        motion: "rise",
      });
    } else {
      const gfx = new Graphics();
      gfx.blendMode = "add";
      this.ultimateLayer.addChild(gfx);
      this.levelPillars.push({ gfx, x: safeX, life: 0, maxLife: 1.05 });
    }
    this.spawnHitSparks(safeX, this.groundY - 14, true, 0xfde047, 8);
  }

  spawnSkill(vfxType: string, casterX: number, targetX: number, isUltimate: boolean): void {
    if (isUltimate && (this.focusMode || !this.fullscreenEnabled)) {
      return;
    }
    const pts = this.sanitizeEndpoints(casterX, targetX);
    if (!pts) return;

    const [cx, tx] = pts;
    const dir = tx >= cx ? 1 : -1;
    const gy = this.groundY;
    const vfxAnim = spriteManager.getVfxAnim(vfxType);
    const tex = vfxAnim?.allFrames[0] ?? spriteManager.getVfxTexture(vfxType);
    const animFrames = vfxAnim?.allFrames ?? null;

    if (tex) {
      const normalAlpha = this.focusMode ? 0.58 : 0.78;
      const ultAlpha = Math.max(0.55, Math.min(0.82, this.vfxOpacity + 0.38));

      // Projectiles & Ranged Arrows
      if (
        vfxType === "fireball" ||
        vfxType === "ice_arrow" ||
        vfxType === "arrow_pierce" ||
        vfxType === "multishot" ||
        vfxType === "arcane_bolt" ||
        vfxType === "soul_bolt" ||
        vfxType === "poison_fan"
      ) {
        const impactMap: Record<string, string> = {
          fireball: "fire_explosion",
          ice_arrow: "ice_shatter",
          arcane_bolt: "plasma_burst",
          soul_bolt: "void_collapse",
          poison_fan: "poison_puddle",
          arrow_pierce: "crit_star",
          multishot: "crit_star",
        };
        this.spawnSpriteVfxNode({
          texture: tex,
          frames: animFrames,
          startX: cx + dir * 14,
          startY: gy - 22,
          endX: tx,
          endY: gy - 20,
          targetSize: vfxType === "multishot" ? 42 : 34,
          maxLife: 0.32,
          baseAlpha: normalAlpha,
          motion: "projectile",
          impactVfxKey: impactMap[vfxType] ?? null,
        });
        return;
      }

      // Falling / Sky Strikes & Ultimates (strictly above targetX, NEVER (0,0)!)
      if (
        vfxType === "ult_holy_sword" ||
        vfxType === "ult_meteor" ||
        vfxType === "ult_arrow_rain" ||
        vfxType === "lightning"
      ) {
        const isUlt = isUltimate || vfxType.startsWith("ult_");
        const count = vfxType === "ult_arrow_rain" ? 3 : 1;
        for (let i = 0; i < count; i++) {
          const ox = count > 1 ? (i - 1) * 24 : 0;
          this.spawnSpriteVfxNode({
            texture: tex,
            frames: animFrames,
            startX: tx + ox - dir * (vfxType === "ult_meteor" || vfxType === "ult_arrow_rain" ? 20 : 0),
            startY: this.stripTopY + 12,
            endX: tx + ox,
            endY: gy - 22,
            targetSize: isUlt ? 64 : 48,
            maxLife: isUlt ? 0.56 : 0.38,
            baseAlpha: isUlt ? ultAlpha : normalAlpha,
            motion: "fall",
            impactVfxKey:
              vfxType === "ult_meteor"
                ? "solar_nova"
                : vfxType === "ult_holy_sword"
                  ? "divine_flash"
                  : vfxType === "lightning"
                    ? "shock_ring"
                    : "crit_star",
          });
        }
        return;
      }

      // Magic Circles & Summon Ultimates
      if (vfxType === "ult_summon_golem" || vfxType === "summon_pulse" || vfxType === "holy_aura") {
        this.spawnSpriteVfxNode({
          texture: tex,
          frames: animFrames,
          startX: vfxType === "holy_aura" ? cx : tx,
          startY: gy - 20,
          endX: vfxType === "holy_aura" ? cx : tx,
          endY: gy - 22,
          targetSize: isUltimate ? 64 : 44,
          maxLife: isUltimate ? 0.65 : 0.44,
          baseAlpha: isUltimate ? ultAlpha : normalAlpha,
          motion: "burst",
          spinSpeed: vfxType === "ult_summon_golem" ? 2.4 : 0,
          impactVfxKey: isUltimate ? "cosmic_burst" : null,
        });
        return;
      }

      // Melee Slashes, Novas, Phantom Dance, Whirlwind, Void Collapse
      const burstCount = vfxType === "ult_phantom_dance" ? 3 : 1;
      for (let i = 0; i < burstCount; i++) {
        const ox = burstCount > 1 ? (i - 1) * 18 : 0;
        this.spawnSpriteVfxNode({
          texture: tex,
          frames: animFrames,
          startX: tx + ox,
          startY: gy - 22,
          endX: tx + ox,
          endY: gy - 22,
          targetSize: isUltimate ? 62 : vfxType === "frost_nova" || vfxType === "whirlwind" ? 48 : 40,
          maxLife: isUltimate ? 0.55 : 0.36,
          baseAlpha: isUltimate ? ultAlpha : normalAlpha,
          motion: "burst",
          flipX: dir,
          spinSpeed: vfxType === "whirlwind" || vfxType === "void_collapse" ? 7.0 * dir : 0,
        });
      }
      return;
    }

    // Procedural fallback when vfx_sheet.png is unavailable
    const node = this.vfxPool.acquire();
    node.vfxType = vfxType;
    node.casterX = cx;
    node.targetX = tx;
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
    isBossUlt: boolean,
    element = "shadow"
  ): void {
    if (isBossUlt && (this.focusMode || !this.fullscreenEnabled)) {
      return;
    }
    const pts = this.sanitizeEndpoints(fromX, targetX);
    if (!pts) return;

    const [fx, tx] = pts;
    const gy = this.groundY;
    const tex = spriteManager.getMonsterSkillVfxTexture(kind, element);
    if (tex) {
      const dir = tx >= fx ? 1 : -1;
      const isProj = kind === "projectile" || kind === "beam" || kind === "life_drain";
      const isFall = kind === "rain_aoe" || kind === "boss_ultimate";
      this.spawnSpriteVfxNode({
        texture: tex,
        startX: isFall ? tx : isProj ? fx : kind === "shield" || kind === "summon" ? fx : tx,
        startY: isFall ? this.stripTopY + 12 : gy - 20,
        endX: kind === "shield" || kind === "summon" ? fx : tx,
        endY: gy - 20,
        targetSize: isBossUlt ? 64 : Math.max(34, Math.min(54, aoeRadius * 0.75)),
        maxLife: isBossUlt ? 0.58 : isProj ? 0.30 : 0.38,
        baseAlpha: isBossUlt ? 0.72 : 0.74,
        motion: isFall ? "fall" : isProj ? "projectile" : "burst",
        flipX: dir,
      });
      return;
    }

    const node = this.monsterVfxPool.acquire();
    node.kind = kind;
    node.color = parseHexColor(colorHex);
    node.fromX = fx;
    node.targetX = tx;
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
    // Update Object-Pooled Pixel Art Sprite VFX (64-cell vfx_sheet.png)
    const pendingImpacts: Array<{ key: string; x: number; y: number }> = [];
    this.spriteVfxPool.forEachActive((n) => {
      n.life += dt;
      if (n.life >= n.maxLife) {
        if (n.impactVfxKey && !n.impactFired) {
          n.impactFired = true;
          pendingImpacts.push({ key: n.impactVfxKey, x: n.endX, y: n.endY });
        }
        return false;
      }
      const t = Math.min(1, n.life / n.maxLife);
      const ease = 1 - Math.pow(1 - t, 2);
      const cx = n.startX + (n.endX - n.startX) * (n.motion === "projectile" || n.motion === "fall" ? t : ease);
      const cy = n.startY + (n.endY - n.startY) * (n.motion === "projectile" || n.motion === "fall" ? t : ease);
      const sc = n.startScale + (n.endScale - n.startScale) * ease;
      const fade = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);

      if (n.frames && n.frames.length > 1) {
        const fIdx = Math.min(n.frames.length - 1, Math.floor(t * n.frames.length));
        n.sprite.texture = n.frames[fIdx];
      }

      n.sprite.x = Math.round(cx);
      n.sprite.y = Math.round(cy);
      n.sprite.scale.set(sc * n.flipX, sc);
      n.sprite.alpha = n.baseAlpha * fade;
      if (n.spinSpeed !== 0) {
        n.sprite.rotation += n.spinSpeed * dt;
      }
      return true;
    });

    for (const imp of pendingImpacts) {
      const impTex = spriteManager.getVfxTexture(imp.key);
      if (impTex) {
        this.spawnSpriteVfxNode({
          texture: impTex,
          startX: imp.x,
          startY: imp.y,
          endX: imp.x,
          endY: imp.y,
          targetSize: 44,
          maxLife: 0.28,
          baseAlpha: 0.78,
          motion: "burst",
        });
      }
    }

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

  clearAll(): void {
    this.spriteVfxPool.clear();
    this.vfxPool.clear();
    this.monsterVfxPool.clear();
    this.sparkPool.clear();
    this.aftermathPool.clear();
    this.clearLevelPillars();
  }

  // ==========================================================================
  // SHARED GEOMETRY HELPERS (PixiJS v8 Safe Paths — ZERO stray (0,0) lines!)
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
    if (!Number.isFinite(cx) || cx <= 1 || !Number.isFinite(cy)) return;
    g.beginPath().ellipse(cx, cy, rx, ry).stroke({ color, width: 1.4, alpha });
    g.beginPath().ellipse(cx, cy, rx * 0.7, ry * 0.7).stroke({
      color: 0xe2e8f0,
      width: 0.9,
      alpha: alpha * 0.65,
    });
    for (let i = 0; i < 6; i++) {
      const a1 = rot + (i * Math.PI) / 3;
      const a2 = rot + ((i + 2) * Math.PI) / 3;
      safeLine(
        g,
        cx + Math.cos(a1) * rx * 0.9,
        cy + Math.sin(a1) * ry * 0.9,
        cx + Math.cos(a2) * rx * 0.9,
        cy + Math.sin(a2) * ry * 0.9,
        { color, width: 0.85, alpha: alpha * 0.6 }
      );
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
      g.beginPath().circle(px, py, 1.4).fill({ color, alpha });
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

    safePolyline(g, pts, { color, width: 4.0, alpha: alpha * 0.4 });
    safePolyline(g, pts, { color, width: 2.0, alpha: alpha * 0.85 });
    safePolyline(g, pts, { color: 0xf8fafc, width: 1.0, alpha: alpha * 0.9 });

    for (let i = 2; i < pts.length - 1; i += 2) {
      const [px, py] = pts[i];
      const bDir = seededRand(seed + i * 19) > 0.5 ? 1 : -1;
      const bx = this.clampX(px + bDir * (6 + seededRand(seed + i * 31) * 9));
      const by = Math.min(safeY2, py + 7 + seededRand(seed + i * 43) * 8);
      safeLine(g, px, py, bx, by, { color, width: 1.1, alpha: alpha * 0.65 });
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
    if (!Number.isFinite(x) || x <= 1 || !Number.isFinite(y)) return;
    const len = Math.hypot(vx, vy) || 1;
    const dx = vx / len;
    const dy = vy / len;
    const nx = -dy;
    const ny = dx;

    g.beginPath()
      .poly([
        x,
        y,
        x - dx * trailLen + nx * 1.6,
        y - dy * trailLen + ny * 1.6,
        x - dx * trailLen - nx * 1.6,
        y - dy * trailLen - ny * 1.6,
      ])
      .fill({ color: trailColor, alpha: alpha * 0.42 });

    const shaftLen = 9;
    safeLine(g, x - dx * shaftLen, y - dy * shaftLen, x, y, {
      color: 0xfef3c7,
      width: 1.4,
      alpha,
    });

    g.beginPath()
      .poly([
        x + dx * 3.5,
        y + dy * 3.5,
        x - dx * 1.2 + nx * 2.4,
        y - dy * 1.2 + ny * 2.4,
        x - dx * 1.2 - nx * 2.4,
        y - dy * 1.2 - ny * 2.4,
      ])
      .fill({ color: tipColor, alpha });

    const fx = x - dx * shaftLen;
    const fy = y - dy * shaftLen;
    safeLine(g, fx, fy, fx - dx * 2.8 + nx * 2.2, fy - dy * 2.8 + ny * 2.2, {
      color: 0xe2e8f0,
      width: 1.0,
      alpha: alpha * 0.85,
    });
    safeLine(g, fx, fy, fx - dx * 2.8 - nx * 2.2, fy - dy * 2.8 - ny * 2.2, {
      color: 0xe2e8f0,
      width: 1.0,
      alpha: alpha * 0.85,
    });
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
      g.beginPath().ellipse(m.x, gy, m.radius, 3.5).fill({ color: 0x7c2d12, alpha: 0.3 * fade });
      g.beginPath().ellipse(m.x, gy, m.radius * 0.65, 2.2).stroke({
        color: 0xf97316,
        width: 1.1,
        alpha: 0.45 * fade,
      });
    } else if (m.kind === "frost") {
      g.beginPath().ellipse(m.x, gy, m.radius, 3.5).fill({ color: 0x0369a1, alpha: 0.25 * fade });
      g.beginPath().ellipse(m.x, gy, m.radius, 3.5).stroke({
        color: 0x7dd3fc,
        width: 1.1,
        alpha: 0.48 * fade,
      });
    } else if (m.kind === "poison") {
      g.beginPath().ellipse(m.x, gy, m.radius, 3.5).fill({ color: 0x166534, alpha: 0.28 * fade });
      g.beginPath().ellipse(m.x, gy, m.radius, 3.5).stroke({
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

    g.beginPath().rect(lp.x - width, topY, width * 2, h).fill({ color: 0xf59e0b, alpha: 0.16 * fade });
    g.beginPath().rect(lp.x - width * 0.45, topY, width * 0.9, h).fill({ color: 0xfef08a, alpha: 0.26 * fade });
    g.beginPath().rect(lp.x - width * 0.15, topY, width * 0.3, h).fill({ color: 0xffffff, alpha: 0.34 * fade });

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

    if (t < 0.22) {
      this.drawCastAnticipation(g, node.casterX, meta.color, t / 0.22, node.seed);
    }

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
        const cx = this.clampX(node.casterX + (node.targetX - node.casterX) * execT);
        const startA = dir > 0 ? -Math.PI * 0.48 : Math.PI * 0.52;
        const endA = dir > 0 ? Math.PI * 0.48 : Math.PI * 1.48;
        safeArc(g, cx, y, 13, startA, endA, { color: edgeCol, width: 4.5, alpha: softA * 0.8 });
        safeArc(g, cx, y, 11.5, startA + 0.08, endA - 0.08, {
          color: innerCol,
          width: 2.0,
          alpha: softA,
        });
        for (let i = -1; i <= 1; i += 2) {
          safeLine(g, cx - dir * 15, y + i * 5, cx - dir * 3, y + i * 3, {
            color: innerCol,
            width: 1.1,
            alpha: softA * 0.75,
          });
        }
        if (isVenom) {
          for (let i = 0; i < 3; i++) {
            const dx = cx - dir * (4 + i * 5);
            const dy = y + Math.sin(node.seed + i * 2) * 6 + execT * 5;
            g.beginPath().circle(dx, dy, 1.5).fill({ color: 0x4ade80, alpha: softA });
          }
        }
        break;
      }

      case "whirlwind": {
        const r = 12 + execT * 28;
        const spin = t * 12;
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * Math.PI * 2) / 3;
          safeArc(g, node.casterX, y, r, a, a + 1.2, { color: 0x38bdf8, width: 3.6, alpha: softA * 0.85 });
          safeArc(g, node.casterX, y, r - 1.5, a + 0.1, a + 1.05, {
            color: 0xe0f2fe,
            width: 1.3,
            alpha: softA,
          });
        }
        g.beginPath().ellipse(node.casterX, gy - 3, r * 0.9, 4).stroke({ color: 0x7dd3fc, width: 1.4, alpha: softA * 0.75 });
        break;
      }

      case "shield_bash":
      case "holy_aura": {
        const cx = node.vfxType === "holy_aura" ? node.casterX : node.targetX;
        const r = 9 + execT * 26;
        this.drawMagicCircle(g, cx, gy - 3, r, 4.5, t * 4.5, 0xfbbf24, softA);
        g.beginPath().rect(cx - 5 * fade, gy - 42, 10 * fade, 38).fill({ color: 0xfef08a, alpha: softA * 0.55 });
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
          const ax = this.clampX(node.casterX + (node.targetX - node.casterX) * localT);
          this.drawDetailedArrow(g, ax, y + offsetY, dir, 0, tipCol, trailCol, softA, 18);
          if (isIce) {
            for (let k = 0; k < 2; k++) {
              const sx = ax - dir * (7 + k * 6);
              const sy = y + offsetY + Math.sin(node.seed + k * 4) * 3;
              g.beginPath().poly([sx, sy - 2, sx + 2, sy, sx, sy + 2, sx - 2, sy]).fill({
                color: 0xe0f2fe,
                alpha: softA * 0.85,
              });
            }
          }
        }
        break;
      }

      case "fireball": {
        const fx = this.clampX(node.casterX + (node.targetX - node.casterX) * execT);
        const spin = t * 14;
        for (let i = 1; i <= 3; i++) {
          const tx = fx - dir * i * 4.5;
          const ty = y + Math.sin(node.seed + i * 2 + t * 12) * 2.2;
          g.beginPath().circle(tx, ty, (4 - i) * 1.1).fill({
            color: i % 2 === 0 ? 0xea580c : 0xf97316,
            alpha: softA * (0.7 - i * 0.14),
          });
        }
        g.beginPath().circle(fx, y, 7).fill({ color: 0xdc2626, alpha: softA * 0.7 });
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * Math.PI * 2) / 3;
          g.beginPath().circle(fx + Math.cos(a) * 3.5, y + Math.sin(a) * 3.5, 2.5).fill({
            color: 0xf97316,
            alpha: softA * 0.9,
          });
        }
        g.beginPath().circle(fx, y, 3.6).fill({ color: 0xfde047, alpha: softA });
        break;
      }

      case "lightning": {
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
        g.beginPath().ellipse(node.targetX, gy - 4, 10 + execT * 15, 3.8).stroke({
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
          g.beginPath().poly([ix, iy - 4.5, ix + 2.5, iy, ix, iy + 3, ix - 2.5, iy]).fill({
            color: 0x7dd3fc,
            alpha: softA,
          });
        }
        g.beginPath().ellipse(cx, gy - 3, r, 4.5).stroke({ color: 0x38bdf8, width: 1.6, alpha: softA });
        break;
      }

      case "shadow_clone":
      case "dagger_fan": {
        if (node.vfxType === "dagger_fan") {
          for (let i = -1; i <= 1; i++) {
            const dx = this.clampX(node.casterX + (node.targetX - node.casterX) * execT + i * 6);
            const dy = y + i * 3.5;
            this.drawDetailedArrow(g, dx, dy, dir, i * 0.08, 0x4ade80, 0xa855f7, softA, 12);
          }
        } else {
          const cloneX = this.clampX(node.casterX + (node.targetX - node.casterX) * execT);
          g.beginPath().ellipse(cloneX - dir * 6, gy - 14, 5, 8).fill({ color: 0x9333ea, alpha: softA * 0.6 });
          safeLine(g, node.targetX - 11, y - 9, node.targetX + 11, y + 8, { color: 0xc084fc, width: 3.2, alpha: softA });
          safeLine(g, node.targetX + 11, y - 9, node.targetX - 11, y + 8, { color: 0xc084fc, width: 3.2, alpha: softA });
          safeLine(g, node.targetX - 9, y - 7, node.targetX + 9, y + 6, { color: 0xf8fafc, width: 1.2, alpha: softA });
          safeLine(g, node.targetX + 9, y - 7, node.targetX - 9, y + 6, { color: 0xf8fafc, width: 1.2, alpha: softA });
        }
        break;
      }

      case "summon_circle": {
        const r = 9 + execT * 17;
        this.drawMagicCircle(g, node.casterX, gy - 3, r, 4, t * 5, 0x2dd4bf, softA);
        g.beginPath().rect(node.casterX - 4.5, gy - 34, 9, 30).fill({ color: 0x5eead4, alpha: softA * 0.45 });
        break;
      }

      default: {
        const bx = this.clampX(node.casterX + (node.targetX - node.casterX) * execT);
        const by = y - Math.sin(execT * Math.PI) * 9;
        safeQuadratic(g, node.casterX, y, (node.casterX + bx) * 0.5, y - 11, bx, by, {
          color: meta.color,
          width: 2.6,
          alpha: softA * 0.75,
        });
        g.beginPath().circle(bx, by, 4.5).fill({ color: meta.color, alpha: softA });
        g.beginPath().circle(bx, by, 2.0).fill({ color: 0xf8fafc, alpha: softA });
        break;
      }
    }

    if (impactT > 0 && !this.focusMode) {
      const ix =
        node.vfxType === "whirlwind" || node.vfxType === "holy_aura" || node.vfxType === "summon_circle"
          ? node.casterX
          : node.targetX;
      const shockR = 8 + impactT * 26;
      const shockFade = (1 - impactT) * 0.55;
      g.beginPath().ellipse(ix, gy - 4, shockR, 3.8 + impactT * 3.5).stroke({
        color: meta.color,
        width: 2.0 * (1 - impactT),
        alpha: shockFade,
      });
    }
  }

  // ==========================================================================
  // COMPACT ULTIMATE VFX (Gentle `add` glow <= 0.35, strictly localized inside 110px strip)
  // ==========================================================================
  private drawUltimate(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const gy = this.groundY;
    const tx = this.clampX(node.targetX);
    const startY = this.stripTopY;
    const baseA = this.safeUltAlpha;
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
      const dropT = Math.min(1, Math.max(0, (t - 0.08) / 0.36));
      const startX = this.clampX(tx + (seededRand(node.seed) - 0.5) * 36);
      const sx = startX + (tx - startX) * dropT;
      const tipY = startY + 14 + (gy - (startY + 14)) * dropT;
      const bladeH = Math.min(58, Math.max(36, tipY - startY));
      const hiltY = Math.max(startY, tipY - bladeH);

      this.drawMagicCircle(g, startX, startY + 8, 22 * Math.min(1, t * 4), 6, t * 4, 0xfde047, a);

      g.beginPath()
        .poly([sx, tipY, sx - 8, tipY - 18, sx - 6, hiltY + 10, sx + 6, hiltY + 10, sx + 8, tipY - 18])
        .fill({ color: 0xf59e0b, alpha: a * 0.9 });
      g.beginPath()
        .poly([sx, tipY - 4, sx - 3, tipY - 16, sx - 2.5, hiltY + 11, sx + 2.5, hiltY + 11, sx + 3, tipY - 16])
        .fill({ color: 0xffffff, alpha: a });
      g.beginPath().rect(sx - 18, hiltY + 7, 36, 5).fill({ color: 0xfde047, alpha: a });
      g.beginPath().rect(sx - 3, Math.max(startY, hiltY - 5), 6, 13).fill({ color: 0xfbbf24, alpha: a * 0.9 });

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
        g.beginPath().ellipse(tx, gy - 4, 16 + s * 96, 5 + s * 7).stroke({
          color: 0xfde047,
          width: 2.6,
          alpha: a * (1 - s),
        });
      }
    } else if (node.vfxType === "ult_arrow_rain") {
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
          g.beginPath().ellipse(landX, gy - 3, 8, 2.5).stroke({ color: 0x86efac, width: 1.2, alpha: a });
        }
      }
    } else if (node.vfxType === "ult_meteor") {
      const dropT = Math.min(1, Math.max(0, (t - 0.08) / 0.38));
      const startX = this.clampX(tx + (seededRand(node.seed) - 0.5) * 50);
      const mx = startX + (tx - startX) * dropT;
      const my = startY + 6 + (gy - 10 - (startY + 6)) * dropT;

      this.drawMagicCircle(g, startX, startY + 7, 22, 6, t * 6, 0xf97316, a * (1 - dropT * 0.5));

      if (dropT < 0.96) {
        for (let i = 1; i <= 4; i++) {
          const px = mx - (tx - startX) * 0.08 * i;
          const py = Math.max(startY, my - (gy - startY) * 0.08 * i);
          g.beginPath().circle(px, py, Math.max(3, 13 - i * 2)).fill({
            color: 0xea580c,
            alpha: a * (0.75 - i * 0.12),
          });
        }
        g.beginPath().circle(mx, my, 15).fill({ color: 0xdc2626, alpha: a * 0.85 });
        g.beginPath().circle(mx, my, 10).fill({ color: 0xf97316, alpha: a });
        g.beginPath().circle(mx, my, 5.5).fill({ color: 0xfef08a, alpha: a });
      } else {
        const s = (t - 0.44) / 0.56;
        g.beginPath().circle(tx, gy - 10, 14 + s * 52).fill({ color: 0xf97316, alpha: a * 0.75 * (1 - s) });
        g.beginPath().ellipse(tx, gy - 4, 18 + s * 98, 6 + s * 8).stroke({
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

        safeLine(g, x1, y1, cx, cy, { color: 0xa855f7, width: 4.2, alpha: a });
        safeLine(g, x1, y1, cx, cy, { color: 0xffffff, width: 1.4, alpha: a });
        g.beginPath().ellipse(cx, cy, 4.5, 8).fill({ color: 0x7c3aed, alpha: a * (1 - phase * 0.5) });
      }
    } else {
      const circleY = startY + 14;
      const r = 24 + Math.min(1, t * 3) * 18;
      this.drawMagicCircle(g, tx, circleY, r, r * 0.3, t * 4, 0x2dd4bf, a);
      g.beginPath().rect(tx - 13, circleY, 26, gy - circleY).fill({ color: 0x14b8a6, alpha: a * 0.65 });
      g.beginPath().rect(tx - 4, circleY, 8, gy - circleY).fill({ color: 0xffffff, alpha: a * 0.85 });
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
        g.beginPath().ellipse(node.fromX, gy - 4, r, 4.5 + t * 2.5).stroke({ color: col, width: 2.4, alpha: softA });
        g.beginPath().ellipse(node.fromX, gy - 4, r * 0.65, 2.5 + t * 1.4).stroke({
          color: 0xf8fafc,
          width: 1.0,
          alpha: softA * 0.85,
        });
        break;
      }

      case "projectile": {
        const travel = Math.min(1, t * 1.45);
        const cx = this.clampX(node.fromX + (node.targetX - node.fromX) * travel);
        safeLine(g, cx - dir * 14, y, cx, y, { color: col, width: 3.4, alpha: softA * 0.8 });
        g.beginPath().circle(cx, y, 4.2).fill({ color: col, alpha: softA });
        g.beginPath().circle(cx, y, 2.0).fill({ color: 0xf8fafc, alpha: softA });
        if (travel >= 0.92) {
          g.beginPath().circle(node.targetX, y, 6 + t * 9).stroke({ color: col, width: 1.5, alpha: softA });
        }
        break;
      }

      case "beam": {
        const len = Math.min(135, node.aoeRadius * 1.4);
        const endX = this.clampX(node.fromX + dir * len * Math.min(1, t * 3.5));
        const pulse = 1 + Math.sin(t * 24) * 0.14;
        safeLine(g, node.fromX, y, endX, y, { color: col, width: 6.5 * pulse, alpha: softA * 0.7 });
        safeLine(g, node.fromX, y, endX, y, { color: 0xf8fafc, width: 2.0, alpha: softA });
        g.beginPath().circle(endX, y, 4.5 * fade).fill({ color: col, alpha: softA });
        break;
      }

      case "dash_knockback": {
        safeLine(g, node.fromX, y, node.targetX, y, { color: col, width: 4.5, alpha: softA * 0.75 });
        safeLine(g, node.fromX, y, node.targetX, y, { color: 0xf8fafc, width: 1.3, alpha: softA });
        g.beginPath().ellipse(node.targetX, y, 8 + t * 13, 10 + t * 5).stroke({ color: col, width: 1.8, alpha: softA });
        break;
      }

      case "rain_aoe": {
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
          safeLine(g, cx - (landX - startX) * 0.1, Math.max(startY, cy - 10), cx, cy, {
            color: col,
            width: 2.2,
            alpha: softA,
          });
          g.beginPath().circle(cx, cy, 1.6).fill({ color: 0xf8fafc, alpha: softA });
          if (localT > 0.9) {
            g.beginPath().ellipse(landX, gy - 3, 5, 2).stroke({ color: col, width: 1.1, alpha: softA });
          }
        }
        break;
      }

      case "ground_trap": {
        const r = Math.min(34, node.aoeRadius);
        g.beginPath().ellipse(node.targetX, gy - 3, r * (0.45 + t * 0.55), 4.2).fill({ color: col, alpha: softA * 0.55 });
        g.beginPath().ellipse(node.targetX, gy - 3, r, 4.2).stroke({ color: col, width: 1.6, alpha: softA });
        break;
      }

      case "summon": {
        const r = 9 + t * 20;
        g.beginPath().ellipse(node.fromX, gy - 4, r, 4.2).stroke({ color: col, width: 1.8, alpha: softA });
        g.beginPath().rect(node.fromX - 6, gy - 34, 12, 30).fill({ color: col, alpha: softA * 0.4 });
        break;
      }

      case "shield": {
        const r = 11 + t * 10;
        g.beginPath().circle(node.fromX, gy - 16, r).stroke({ color: col, width: 2.4, alpha: softA });
        g.beginPath().circle(node.fromX, gy - 16, r * 0.8).fill({ color: col, alpha: softA * 0.35 });
        break;
      }

      case "life_drain": {
        const midX = (node.fromX + node.targetX) * 0.5;
        const midY = y - 9 - Math.sin(t * Math.PI) * 5;
        safeQuadratic(g, node.targetX, y, midX, midY, node.fromX, y, { color: col, width: 3.0, alpha: softA });
        safeQuadratic(g, node.targetX, y, midX, midY, node.fromX, y, { color: 0xf8fafc, width: 1.0, alpha: softA * 0.9 });
        for (let k = 0; k < 2; k++) {
          const p = (t * 1.4 + k * 0.45) % 1;
          const ox = node.targetX + (node.fromX - node.targetX) * p;
          const oy = y - Math.sin(p * Math.PI) * 9;
          g.beginPath().circle(ox, oy, 2.2).fill({ color: 0xf8fafc, alpha: softA });
        }
        break;
      }

      case "boss_ultimate": {
        const startY = this.stripTopY;
        const ultA = Math.min(0.32, this.safeUltAlpha) * (t < 0.2 ? t / 0.2 : fade);
        const beamH = Math.max(36, gy - startY);
        g.beginPath().rect(node.targetX - 20, startY, 40, beamH).fill({ color: col, alpha: ultA * 0.55 });
        g.beginPath().rect(node.targetX - 6, startY, 12, beamH).fill({ color: 0xffffff, alpha: ultA * 0.7 });

        const r = 14 + t * Math.min(96, node.aoeRadius * 1.2);
        g.beginPath().ellipse(node.targetX, gy - 4, r, 5.5 + t * 4.5).stroke({
          color: col,
          width: 2.6,
          alpha: ultA * 1.1,
        });
        g.beginPath().ellipse(node.targetX, gy - 4, r * 0.7, 3.5 + t * 2.5).stroke({
          color: 0xffffff,
          width: 1.2,
          alpha: ultA,
        });
        break;
      }
    }
  }
}
