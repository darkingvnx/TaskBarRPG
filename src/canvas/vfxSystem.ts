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

/**
 * Full-Screen Translucent Ultimate VFX + Compact Taskbar Normal & Monster Skill VFX + Hit Spark Pool.
 * Uses `blendMode = 'add'` so effects shine cleanly while keeping desktop windows underneath readable.
 */
export class VfxSystem {
  public readonly container = new Container();

  private normalLayer = new Container();
  private ultimateLayer = new Container();
  private sparkLayer = new Container();

  private vfxPool: ObjectPool<ActiveSkillVfx>;
  private monsterVfxPool: ObjectPool<ActiveMonsterSkillVfx>;
  private sparkPool: ObjectPool<SparkParticle>;

  private screenWidth = 1920;
  private screenHeight = 1080;
  private taskbarHeight = 40;

  private fullscreenEnabled = true;
  private vfxOpacity = 0.30;

  constructor(width: number, height: number, taskbarHeight: number) {
    this.screenWidth = width;
    this.screenHeight = height;
    this.taskbarHeight = taskbarHeight;

    this.container.addChild(this.ultimateLayer, this.normalLayer, this.sparkLayer);

    this.vfxPool = new ObjectPool<ActiveSkillVfx>(
      16,
      44,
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
          maxLife: 0.4,
          isUltimate: false,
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
      32,
      110,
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
          maxLife: 0.3,
          size: 2,
        };
      },
      (p) => {
        p.gfx.clear();
        p.gfx.visible = false;
        p.life = 0;
      }
    );
  }

  resize(width: number, height: number, taskbarHeight: number): void {
    this.screenWidth = Math.max(320, width);
    this.screenHeight = Math.max(200, height);
    this.taskbarHeight = Math.max(36, taskbarHeight);
  }

  setSettings(fullscreenEnabled: boolean, vfxOpacity: number): void {
    this.fullscreenEnabled = fullscreenEnabled;
    this.vfxOpacity = Math.max(0.1, Math.min(0.8, vfxOpacity));
  }

  /**
   * Bursts 6-10 bright additive pixel sparks from an impact point inside the Taskbar.
   */
  spawnHitSparks(x: number, y: number, isCrit: boolean): void {
    const count = isCrit ? 9 : 6;
    const primary = isCrit ? 0xfacc15 : 0x7dd3fc;
    const secondary = isCrit ? 0xfb923c : 0xffffff;

    for (let i = 0; i < count; i++) {
      const p = this.sparkPool.acquire();
      const angle = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
      const speed = (isCrit ? 95 : 65) + Math.random() * 95;
      p.x = x + (Math.random() - 0.5) * 8;
      p.y = y + (Math.random() - 0.5) * 8;
      p.vx = Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1);
      p.vy = -38 - Math.random() * 88;
      p.life = 0;
      p.maxLife = 0.22 + Math.random() * 0.14;
      p.size = isCrit ? 2.5 : 2;
      p.gfx.clear();
      p.gfx
        .rect(-p.size / 2, -p.size / 2, p.size, p.size)
        .fill({ color: i % 2 === 0 ? primary : secondary });
      p.gfx.x = p.x;
      p.gfx.y = p.y;
      p.gfx.alpha = 0.9;
      p.gfx.visible = true;
    }
  }

  spawnSkill(vfxType: string, casterX: number, targetX: number, isUltimate: boolean): void {
    const node = this.vfxPool.acquire();
    node.vfxType = vfxType;
    node.casterX = casterX;
    node.targetX = targetX;
    node.isUltimate = isUltimate;
    node.life = 0;
    node.maxLife = isUltimate ? 1.1 : 0.36;
    node.seed = Math.random() * 1000;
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
      p.vy += 360 * dt;
      p.gfx.x = Math.round(p.x);
      p.gfx.y = Math.round(p.y);
      p.gfx.alpha = 1 - t;
      return true;
    });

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

  // ==========================================================================
  // MONSTER SKILL VFX (All 10 Archetypes — blendMode = 'add')
  // Compact around Taskbar; ONLY `boss_ultimate` projects subtle upper-screen warning (alpha <= 0.30).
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
        // Twin upward shock crests
        const h = Math.round(24 * fade);
        g.rect(node.fromX - r, gy - h, 5, h).fill({ color: col, alpha: fade * 0.65 });
        g.rect(node.fromX + r - 5, gy - h, 5, h).fill({ color: col, alpha: fade * 0.65 });
        break;
      }

      case "projectile": {
        const travel = Math.min(1, t * 1.45);
        const cx = node.fromX + (node.targetX - node.fromX) * travel;
        g.moveTo(cx - dir * 24, y)
          .lineTo(cx, y)
          .stroke({ color: col, width: 6, alpha: fade * 0.65 });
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
        g.moveTo(node.fromX, y)
          .lineTo(endX, y)
          .stroke({ color: col, width: 12 * pulse, alpha: fade * 0.55 });
        g.moveTo(node.fromX, y)
          .lineTo(endX, y)
          .stroke({ color: 0xffffff, width: 3.5, alpha: fade * 0.95 });
        g.circle(endX, y, 8 * fade).fill({ color: col, alpha: fade * 0.8 });
        break;
      }

      case "dash_knockback": {
        g.moveTo(node.fromX, y)
          .lineTo(node.targetX, y)
          .stroke({ color: col, width: 8, alpha: fade * 0.55 });
        g.moveTo(node.fromX, y)
          .lineTo(node.targetX, y)
          .stroke({ color: 0xffffff, width: 2, alpha: fade * 0.85 });
        g.ellipse(node.targetX, y, 12 + t * 22, 16 + t * 8).stroke({
          color: col,
          width: 3,
          alpha: fade,
        });
        break;
      }

      case "rain_aoe": {
        const span = Math.min(130, node.aoeRadius * 1.4);
        const topY = Math.max(0, gy - 96);
        for (let i = 0; i < 9; i++) {
          const dropX = node.targetX - span * 0.5 + ((i * 29 + node.seed) % span);
          const localT = Math.min(1, Math.max(0, t * 1.5 - (i % 4) * 0.12));
          const cy = topY + (gy - topY) * localT;
          g.moveTo(dropX, cy - 14)
            .lineTo(dropX, cy)
            .stroke({ color: col, width: 3.5, alpha: fade * 0.8 });
          g.circle(dropX, cy, 2.5).fill({ color: 0xffffff, alpha: fade });
          if (localT > 0.9) {
            g.ellipse(dropX, gy - 3, 8, 3).stroke({ color: col, width: 1.5, alpha: fade });
          }
        }
        break;
      }

      case "ground_trap": {
        const r = Math.min(54, node.aoeRadius);
        g.ellipse(node.targetX, gy - 3, r * (0.4 + t * 0.6), 7).fill({
          color: col,
          alpha: fade * 0.42,
        });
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
        // Pulsing crimson/purple energy tether connecting Hero back to Monster
        const midX = (node.fromX + node.targetX) * 0.5;
        const midY = y - 14 - Math.sin(t * Math.PI) * 8;
        g.moveTo(node.targetX, y)
          .quadraticCurveTo(midX, midY, node.fromX, y)
          .stroke({ color: col, width: 5, alpha: fade * 0.75 });
        g.moveTo(node.targetX, y)
          .quadraticCurveTo(midX, midY, node.fromX, y)
          .stroke({ color: 0xffffff, width: 1.6, alpha: fade });
        // Flowing orbs traveling from Hero -> Monster
        for (let k = 0; k < 3; k++) {
          const p = (t * 1.4 + k * 0.28) % 1;
          const ox = node.targetX + (node.fromX - node.targetX) * p;
          const oy = y - Math.sin(p * Math.PI) * 14;
          g.circle(ox, oy, 3.5).fill({ color: 0xffffff, alpha: fade });
        }
        break;
      }

      case "boss_ultimate": {
        // Subtle translucent upper-screen warning veil (strictly alpha <= 0.30) + Taskbar cataclysm wave
        const ultAlpha = Math.min(0.28, this.vfxOpacity * 0.9) * (t < 0.2 ? t / 0.2 : fade);
        if (this.fullscreenEnabled && this.screenHeight > 180) {
          g.rect(0, 0, this.screenWidth, 56).fill({ color: col, alpha: ultAlpha * 0.55 });
          g.rect(node.targetX - 38, 0, 76, gy).fill({ color: col, alpha: ultAlpha * 0.45 });
          g.rect(node.targetX - 10, 0, 20, gy).fill({ color: 0xffffff, alpha: ultAlpha * 0.55 });
        }
        const waveR = 32 + t * Math.min(260, node.aoeRadius);
        g.ellipse(node.targetX, gy - 5, waveR, 12 + t * 14).stroke({
          color: col,
          width: 4.5,
          alpha: fade * 0.9,
        });
        g.ellipse(node.targetX, gy - 5, waveR * 0.65, 7 + t * 8).stroke({
          color: 0xffffff,
          width: 2,
          alpha: fade,
        });
        break;
      }
    }
  }

  // ==========================================================================
  // COMPACT FULL-SCREEN TRANSLUCENT ULTIMATE VFX (50-60% scale, alpha 0.25-0.35)
  // ONLY Ultimate skills may render in the full-screen canvas space.
  // ==========================================================================
  private drawUltimate(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    // Keep translucency crisp and gentle (default 0.30, calibrated in 0.25..0.35 sweet spot)
    const baseAlpha = this.vfxOpacity;
    const groundY = this.groundY;
    const useFull = this.fullscreenEnabled && this.screenHeight > 180;
    const topY = useFull ? 0 : Math.max(0, groundY - 110);
    const spanH = Math.max(110, groundY - topY);

    switch (node.vfxType) {
      // 1. HIỆP SĨ — THÁNH KIẾM GIÁNG LÂM (~55% compact scale)
      case "ult_judgment": {
        const dropPhase = Math.min(1, t / 0.42);
        const impactPhase = Math.max(0, (t - 0.42) / 0.58);
        const easeDrop = dropPhase * dropPhase;
        const tipY = topY - 48 + (groundY - (topY - 48)) * easeDrop;
        const swordH = useFull ? Math.min(185, spanH * 0.26) : 72;
        const fade = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);
        const a = baseAlpha * fade;
        const cx = node.targetX;

        // Subtle narrow holy beam
        g.rect(cx - 22, topY, 44, spanH).fill({ color: 0xfacc15, alpha: a * 0.28 });
        g.rect(cx - 8, topY, 16, spanH).fill({ color: 0xffffff, alpha: a * 0.42 });

        // Compact radiant greatsword
        const bladeTop = tipY - swordH;
        g.moveTo(cx, tipY)
          .lineTo(cx - 14, tipY - 22)
          .lineTo(cx - 11, bladeTop)
          .lineTo(cx + 11, bladeTop)
          .lineTo(cx + 14, tipY - 22)
          .closePath()
          .fill({ color: 0xfacc15, alpha: a * 1.05 });
        g.moveTo(cx, tipY - 4)
          .lineTo(cx - 5.5, tipY - 20)
          .lineTo(cx - 4, bladeTop + 4)
          .lineTo(cx + 4, bladeTop + 4)
          .lineTo(cx + 5.5, tipY - 20)
          .closePath()
          .fill({ color: 0xffffff, alpha: a * 1.15 });
        g.rect(cx - 31, bladeTop - 8, 62, 8).fill({ color: 0xfde047, alpha: a });
        g.rect(cx - 4.5, bladeTop - 28, 9, 22).fill({ color: 0xf59e0b, alpha: a * 0.95 });
        g.circle(cx, bladeTop - 31, 6.5).fill({ color: 0xffffff, alpha: a * 1.1 });

        // Compact shockwaves racing along the Taskbar
        if (impactPhase > 0) {
          const waveDist = impactPhase * (useFull ? 230 : 120);
          const waveA = baseAlpha * (1 - impactPhase) * 1.1;
          g.ellipse(cx, groundY - 5, 18 + waveDist, 8 + impactPhase * 12).stroke({
            color: 0xfde047,
            width: 3,
            alpha: waveA,
          });
          g.ellipse(cx, groundY - 5, 10 + waveDist * 0.65, 5 + impactPhase * 7).stroke({
            color: 0xffffff,
            width: 1.8,
            alpha: waveA,
          });
          const crestH = Math.min(28, Math.round(this.taskbarHeight * 0.65));
          g.rect(cx - waveDist - 10, groundY - crestH, 10, crestH).fill({
            color: 0xfacc15,
            alpha: waveA * 0.75,
          });
          g.rect(cx + waveDist, groundY - crestH, 10, crestH).fill({
            color: 0xfacc15,
            alpha: waveA * 0.75,
          });
        }
        break;
      }

      // 2. CUNG THỦ — MƯA TÊN HỦY DIỆT (~55% compact scale)
      case "ult_arrow_rain": {
        const count = useFull ? 20 : 10;
        const spreadW = useFull ? Math.min(this.screenWidth * 0.52, 700) : 240;
        const leftBound = Math.max(40, node.targetX - spreadW / 2);

        for (let i = 0; i < count; i++) {
          const delay = (i % 7) * 0.05;
          const localT = (t - delay) / 0.55;
          if (localT < 0 || localT > 1.15) continue;

          const landX = leftBound + ((i * 73 + node.seed) % spreadW);
          const startX = landX - (useFull ? 150 : 60);
          const clamped = Math.min(1, localT);
          const curX = startX + (landX - startX) * clamped;
          const curY = topY - 24 + (groundY - (topY - 24)) * clamped;
          const fade = localT > 0.85 ? Math.max(0, 1 - (localT - 0.85) / 0.3) : 1;
          const a = baseAlpha * fade;

          const trailDx = (landX - startX) * 0.10;
          const trailDy = (groundY - topY) * 0.10;
          g.moveTo(curX - trailDx, curY - trailDy)
            .lineTo(curX, curY)
            .stroke({ color: 0x4ade80, width: 2.8, alpha: a * 0.75 });
          g.moveTo(curX - trailDx * 0.55, curY - trailDy * 0.55)
            .lineTo(curX, curY)
            .stroke({ color: 0xffffff, width: 1.4, alpha: a * 1.15 });
          g.circle(curX, curY, 2).fill({ color: 0xfef08a, alpha: a * 1.2 });

          if (localT >= 0.92) {
            const imp = (localT - 0.92) / 0.23;
            g.ellipse(landX, groundY - 3, 4 + imp * 13, 2.5 + imp * 3.5).stroke({
              color: 0x86efac,
              width: 1.5,
              alpha: a * (1 - imp),
            });
          }
        }
        break;
      }

      // 3. PHÁP SƯ — THIÊN THẠCH & BÃO SÉT (~55% compact scale)
      case "ult_meteor": {
        const fallT = Math.min(1, t / 0.52);
        const boomT = Math.max(0, (t - 0.52) / 0.48);
        const startX = node.targetX - (useFull ? 230 : 90);
        const startY = topY - 50;

        if (fallT < 1) {
          const ease = fallT * fallT;
          const mx = startX + (node.targetX - startX) * ease;
          const my = startY + (groundY - startY) * ease;
          const a = baseAlpha * 1.05;

          for (let i = 1; i <= 6; i++) {
            const px = mx - (node.targetX - startX) * (i * 0.042);
            const py = my - (groundY - startY) * (i * 0.042);
            const pr = Math.max(4, 20 - i * 2.2);
            g.circle(px, py, pr).fill({
              color: i < 3 ? 0xf97316 : 0xef4444,
              alpha: a * (0.4 - i * 0.05),
            });
          }
          g.circle(mx, my, 23).fill({ color: 0xea580c, alpha: a * 0.65 });
          g.circle(mx, my, 15).fill({ color: 0xfacc15, alpha: a * 1.05 });
          g.circle(mx, my, 8).fill({ color: 0xffffff, alpha: a * 1.2 });
        }

        if (t > 0.3 && t < 0.85) {
          const boltFade = 1 - Math.abs((t - 0.57) / 0.28);
          const boltOffsets = [-90, 0, 90];
          for (let b = 0; b < boltOffsets.length; b++) {
            const bx = Math.max(60, Math.min(this.screenWidth - 60, node.targetX + boltOffsets[b]));
            this.drawLightningBolt(
              g,
              bx,
              topY,
              groundY,
              baseAlpha * boltFade * 1.05,
              b * 17 + Math.floor(t * 24),
              true
            );
          }
        }

        if (boomT > 0) {
          const fade = 1 - boomT;
          const r = 22 + boomT * (useFull ? 155 : 85);
          g.circle(node.targetX, groundY - 6, r).fill({
            color: 0xea580c,
            alpha: baseAlpha * fade * 0.55,
          });
          g.circle(node.targetX, groundY - 6, r * 0.72).stroke({
            color: 0xfef08a,
            width: 3.5,
            alpha: baseAlpha * fade * 1.15,
          });
          g.circle(node.targetX, groundY - 6, r * 0.4).fill({
            color: 0xffffff,
            alpha: baseAlpha * fade * 0.75,
          });
        }
        break;
      }

      // 4. SÁT THỦ — VŨ ĐIỆU BÓNG ĐÊM (~55% compact scale)
      case "ult_phantom": {
        const slashCount = useFull ? 8 : 5;
        const zoneTop = useFull ? Math.max(80, groundY - Math.min(250, spanH * 0.28)) : groundY - 95;
        const zoneSpanX = useFull ? Math.min(this.screenWidth * 0.42, 500) : 200;

        for (let i = 0; i < slashCount; i++) {
          const delay = i * 0.05;
          const localT = (t - delay) / 0.42;
          if (localT < 0 || localT > 1) continue;

          const fade = localT < 0.2 ? localT / 0.2 : Math.max(0, 1 - (localT - 0.2) / 0.8);
          const a = baseAlpha * fade * 1.1;

          const converge = i >= slashCount - 2;
          const cx = converge
            ? node.targetX
            : node.targetX + Math.sin(i * 2.1 + node.seed) * (zoneSpanX * 0.42);
          const cy = converge
            ? groundY - 22
            : zoneTop + ((i * 53) % Math.max(60, groundY - zoneTop - 20));
          const angle = converge ? (i % 2 === 0 ? 0.62 : -0.62) : (i % 2 === 0 ? 0.22 : -0.28);
          const halfLen = (converge ? 72 : 112) * (0.6 + localT * 0.45);

          const x1 = cx - Math.cos(angle) * halfLen;
          const y1 = cy - Math.sin(angle) * halfLen;
          const x2 = cx + Math.cos(angle) * halfLen;
          const y2 = cy + Math.sin(angle) * halfLen;

          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0xa855f7, width: 5.5, alpha: a * 0.6 });
          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0xe879f9, width: 3, alpha: a * 0.9 });
          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0xffffff, width: 1.4, alpha: a * 1.2 });
        }

        if (t > 0.55) {
          const f = (t - 0.55) / 0.45;
          const a = baseAlpha * (1 - f) * 1.2;
          const r = 14 + f * 52;
          g.circle(node.targetX, groundY - 18, r).stroke({ color: 0xf43f5e, width: 2.5, alpha: a });
          g.circle(node.targetX, groundY - 18, r * 0.48).fill({ color: 0xc084fc, alpha: a * 0.45 });
        }
        break;
      }

      // 5. TRIỆU HỒI SƯ — CỔ THẦN GOLEM (~55% compact scale)
      case "ult_summon": {
        const fade = t < 0.2 ? t / 0.2 : t > 0.78 ? Math.max(0, (1 - t) / 0.22) : 1;
        const a = baseAlpha * fade;
        const cx = useFull ? this.screenWidth * 0.5 : node.casterX;
        const cy = useFull ? this.screenHeight * 0.56 : groundY - 62;
        const radius = useFull ? Math.min(100, spanH * 0.125) : 40;
        const rot = t * Math.PI * 1.4;

        g.circle(cx, cy, radius).stroke({ color: 0x2dd4bf, width: 3, alpha: a * 1.05 });
        g.circle(cx, cy, radius * 0.84).stroke({ color: 0xfde047, width: 1.5, alpha: a * 0.85 });
        g.circle(cx, cy, radius * 0.52).stroke({ color: 0x5eead4, width: 1.5, alpha: a * 0.95 });

        for (let tri = 0; tri < 2; tri++) {
          const baseAng = rot + (tri * Math.PI) / 3;
          const pts: [number, number][] = [];
          for (let k = 0; k < 3; k++) {
            const ang = baseAng + (k * Math.PI * 2) / 3;
            pts.push([cx + Math.cos(ang) * radius * 0.84, cy + Math.sin(ang) * radius * 0.84]);
          }
          g.moveTo(pts[0][0], pts[0][1])
            .lineTo(pts[1][0], pts[1][1])
            .lineTo(pts[2][0], pts[2][1])
            .closePath()
            .stroke({ color: 0x99f6e4, width: 1.8, alpha: a * 0.9 });
        }

        for (let k = 0; k < 6; k++) {
          const ang = -rot * 1.3 + (k * Math.PI) / 3;
          const ox = cx + Math.cos(ang) * radius;
          const oy = cy + Math.sin(ang) * radius;
          g.circle(ox, oy, 4).fill({ color: 0xfef08a, alpha: a * 1.15 });
        }

        const beamX = node.casterX;
        const beamW = 13 + Math.sin(t * 24) * 3;
        g.moveTo(cx, cy + radius * 0.2)
          .lineTo(beamX, groundY - 4)
          .stroke({ color: 0x2dd4bf, width: beamW * 1.3, alpha: a * 0.5 });
        g.moveTo(cx, cy + radius * 0.2)
          .lineTo(beamX, groundY - 4)
          .stroke({ color: 0xffffff, width: beamW * 0.4, alpha: a });

        g.ellipse(beamX, groundY - 4, 24 + t * 32, 7).stroke({
          color: 0x5eead4,
          width: 2,
          alpha: a * 1.1,
        });
        break;
      }

      default:
        this.drawNormalSkill(node, t);
        break;
    }
  }

  // ==========================================================================
  // COMPACT TASKBAR-LOCAL NORMAL SKILL VFX (Never full-screen; max <= 110px above groundY)
  // ==========================================================================
  private drawNormalSkill(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const groundY = this.groundY;
    const y = groundY - 18;
    const dir = node.targetX >= node.casterX ? 1 : -1;
    const travel = Math.min(1, t * 1.55);
    const curX = node.casterX + (node.targetX - node.casterX) * travel;
    const fade = 1 - t * 0.78;

    switch (node.vfxType) {
      case "arrow_pierce":
      case "arrow_multi":
      case "ice_arrow":
      case "wind_arrow": {
        const glow =
          node.vfxType === "ice_arrow"
            ? 0x38bdf8
            : node.vfxType === "wind_arrow"
              ? 0x4ade80
              : 0xfacc15;
        const count = node.vfxType === "arrow_multi" ? 3 : 1;
        for (let i = 0; i < count; i++) {
          const ox = curX - dir * i * 13;
          const oy = y + (i - Math.floor(count / 2)) * 5;
          g.moveTo(ox - dir * 24, oy)
            .lineTo(ox + dir * 5, oy)
            .stroke({ color: glow, width: 4, alpha: fade * 0.65 });
          g.moveTo(ox - dir * 14, oy)
            .lineTo(ox + dir * 5, oy)
            .stroke({ color: 0xffffff, width: 1.6, alpha: fade });
          g.circle(ox + dir * 5, oy, 2.5).fill({ color: 0xffffff, alpha: fade });
        }
        break;
      }

      case "fireball": {
        if (t < 0.55) {
          const p = t / 0.55;
          const fx = node.casterX + (node.targetX - node.casterX) * p;
          const fy = y - Math.sin(p * Math.PI) * 12;
          g.moveTo(fx - dir * 22, fy + 1)
            .lineTo(fx, fy)
            .stroke({ color: 0xf97316, width: 7, alpha: 0.55 });
          g.circle(fx, fy, 8.5).fill({ color: 0xf97316, alpha: 0.65 });
          g.circle(fx, fy, 5.5).fill({ color: 0xfacc15, alpha: 0.9 });
          g.circle(fx, fy, 3).fill({ color: 0xffffff, alpha: 1 });
        } else {
          const e = (t - 0.55) / 0.45;
          const r = 9 + e * 24;
          g.circle(node.targetX, y + 2, r).fill({ color: 0xea580c, alpha: (1 - e) * 0.45 });
          g.circle(node.targetX, y + 2, r * 0.72).stroke({ color: 0xfef08a, width: 2.5, alpha: 1 - e });
          g.circle(node.targetX, y + 2, r * 0.35).fill({ color: 0xffffff, alpha: (1 - e) * 0.8 });
        }
        break;
      }

      case "lightning": {
        // Strictly capped to <= 105px above Taskbar (never full-screen for normal skill)
        const boltTop = Math.max(0, groundY - 105);
        this.drawLightningBolt(g, node.targetX, boltTop, groundY, (1 - t) * 0.85, Math.floor(node.seed), false);
        break;
      }

      case "frost_nova":
      case "holy_aura":
      case "whirlwind":
      case "shield_bash": {
        const glow =
          node.vfxType === "frost_nova"
            ? 0x38bdf8
            : node.vfxType === "holy_aura"
              ? 0xfde047
              : node.vfxType === "whirlwind"
                ? 0xf97316
                : 0x60a5fa;
        const cx =
          node.vfxType === "whirlwind" || node.vfxType === "holy_aura"
            ? node.casterX
            : node.targetX;
        const r = 10 + t * 38;
        g.ellipse(cx, groundY - 8, r, r * 0.34).stroke({ color: glow, width: 4.5, alpha: (1 - t) * 0.7 });
        g.ellipse(cx, groundY - 8, r, r * 0.34).stroke({ color: 0xffffff, width: 1.6, alpha: 1 - t });
        break;
      }

      case "shadow_clone":
      case "dagger_fan":
      case "venom_slash": {
        const glow = node.vfxType === "venom_slash" ? 0x4ade80 : 0xc084fc;
        for (let i = -1; i <= 1; i += 2) {
          const sx = node.targetX + i * 8;
          g.moveTo(sx - 15, y - 12)
            .lineTo(sx + 15, y + 12)
            .stroke({ color: glow, width: 4.5, alpha: (1 - t) * 0.75 });
          g.moveTo(sx - 13, y - 10)
            .lineTo(sx + 13, y + 10)
            .stroke({ color: 0xffffff, width: 1.5, alpha: 1 - t });
          g.moveTo(sx + 15, y - 12)
            .lineTo(sx - 15, y + 12)
            .stroke({ color: glow, width: 4, alpha: (1 - t) * 0.65 });
        }
        break;
      }

      case "summon_circle": {
        const r = 12 + t * 22;
        g.ellipse(node.casterX, groundY - 4, r, 5.5).stroke({ color: 0x2dd4bf, width: 3, alpha: 1 - t });
        g.ellipse(node.casterX, groundY - 4, r * 0.7, 4).stroke({ color: 0xffffff, width: 1.2, alpha: 1 - t });
        g.rect(node.casterX - 8, groundY - 64, 16, 60).fill({ color: 0x5eead4, alpha: (1 - t) * 0.28 });
        break;
      }

      default: {
        const glow =
          node.vfxType === "soul_bolt"
            ? 0x2dd4bf
            : node.vfxType === "arcane_bolt"
              ? 0x60a5fa
              : 0xfacc15;
        g.moveTo(curX - dir * 18, y)
          .lineTo(curX, y)
          .stroke({ color: glow, width: 5, alpha: fade * 0.55 });
        g.arc(curX, y, 12, -Math.PI * 0.55, Math.PI * 0.55).stroke({ color: glow, width: 4, alpha: fade * 0.85 });
        g.arc(curX, y, 12, -Math.PI * 0.55, Math.PI * 0.55).stroke({ color: 0xffffff, width: 1.6, alpha: fade });
        break;
      }
    }
  }

  private drawLightningBolt(
    g: Graphics,
    x: number,
    topY: number,
    bottomY: number,
    alpha: number,
    seed: number,
    isUltimate: boolean
  ): void {
    const segments = isUltimate ? 8 : 6;
    const stepY = (bottomY - topY) / segments;
    const jitterAmp = isUltimate ? 11 : 10;
    const pts: [number, number][] = [[x, topY]];
    for (let i = 1; i < segments; i++) {
      const jitter = Math.sin(seed + i * 3.7) * jitterAmp;
      pts.push([x + jitter, topY + i * stepY]);
    }
    pts.push([x, bottomY - 4]);

    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color: 0x38bdf8, width: isUltimate ? 4.5 : 5, alpha: alpha * 0.65 });

    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color: 0xffffff, width: isUltimate ? 1.6 : 2, alpha: Math.min(1, alpha * 1.2) });

    g.ellipse(x, bottomY - 5, isUltimate ? 15 : 18, 5).stroke({
      color: 0x7dd3fc,
      width: 2,
      alpha,
    });
  }
}
