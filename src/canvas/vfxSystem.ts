import { Container, Graphics } from "pixi.js";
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

/**
 * Full-Screen Translucent Ultimate VFX + Additive Normal Skill VFX + Hit Spark Pool.
 * Uses `blendMode = 'add'` and user-configurable alpha (default 0.35, range 0.10..0.80)
 * so effects shine vividly while keeping all text and desktop windows underneath legible.
 */
export class VfxSystem {
  public readonly container = new Container();

  private normalLayer = new Container();
  private ultimateLayer = new Container();
  private sparkLayer = new Container();

  private vfxPool: ObjectPool<ActiveSkillVfx>;
  private sparkPool: ObjectPool<SparkParticle>;

  private screenWidth = 1920;
  private screenHeight = 1080;
  private taskbarHeight = 48;

  private fullscreenEnabled = true;
  private vfxOpacity = 0.35;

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
   * Bursts 6-10 bright additive pixel sparks from an impact point.
   */
  spawnHitSparks(x: number, y: number, isCrit: boolean): void {
    const count = isCrit ? 10 : 7;
    const primary = isCrit ? 0xfacc15 : 0x7dd3fc;
    const secondary = isCrit ? 0xfb923c : 0xffffff;

    for (let i = 0; i < count; i++) {
      const p = this.sparkPool.acquire();
      const angle = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
      const speed = (isCrit ? 110 : 75) + Math.random() * 115;
      p.x = x + (Math.random() - 0.5) * 10;
      p.y = y + (Math.random() - 0.5) * 10;
      p.vx = Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1);
      p.vy = -45 - Math.random() * 110;
      p.life = 0;
      p.maxLife = 0.24 + Math.random() * 0.16;
      p.size = isCrit ? 3 : 2;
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

  spawnSkill(vfxType: string, casterX: number, targetX: number, isUltimate: boolean): void {
    const node = this.vfxPool.acquire();
    node.vfxType = vfxType;
    node.casterX = casterX;
    node.targetX = targetX;
    node.isUltimate = isUltimate;
    node.life = 0;
    node.maxLife = isUltimate ? 1.15 : 0.38;
    node.seed = Math.random() * 1000;
    node.gfx.visible = true;
    node.gfx.alpha = 1;

    // Move ultimate graphics to the full-screen ultimate container
    const targetParent = isUltimate ? this.ultimateLayer : this.normalLayer;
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
      p.vy += 380 * dt;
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
  }

  private get groundY(): number {
    return this.screenHeight - 4;
  }

  // ==========================================================================
  // FULL-SCREEN TRANSLUCENT ULTIMATE VFX (blendMode = 'add', alpha = vfxOpacity)
  // ==========================================================================
  private drawUltimate(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const baseAlpha = this.vfxOpacity; // default 0.35 (range 0.10..0.80)
    const groundY = this.groundY;
    const useFull = this.fullscreenEnabled && this.screenHeight > 180;
    const topY = useFull ? 0 : Math.max(0, groundY - 120);
    const spanH = Math.max(120, groundY - topY);

    switch (node.vfxType) {
      // 1. HIỆP SĨ — THÁNH KIẾM GIÁNG LÂM
      case "ult_judgment": {
        const dropPhase = Math.min(1, t / 0.42);
        const impactPhase = Math.max(0, (t - 0.42) / 0.58);
        const easeDrop = dropPhase * dropPhase;
        const tipY = topY - 80 + (groundY - (topY - 80)) * easeDrop;
        const swordH = useFull ? Math.min(340, spanH * 0.48) : 95;
        const fade = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);
        const a = baseAlpha * fade;
        const cx = node.targetX;

        // Soft vertical holy light column from top of monitor
        g.rect(cx - 42, topY, 84, spanH).fill({ color: 0xfacc15, alpha: a * 0.35 });
        g.rect(cx - 16, topY, 32, spanH).fill({ color: 0xffffff, alpha: a * 0.5 });

        // Colossal translucent radiant greatsword
        const bladeTop = tipY - swordH;
        // Glowing outer blade
        g.moveTo(cx, tipY)
          .lineTo(cx - 26, tipY - 38)
          .lineTo(cx - 20, bladeTop)
          .lineTo(cx + 20, bladeTop)
          .lineTo(cx + 26, tipY - 38)
          .closePath()
          .fill({ color: 0xfacc15, alpha: a * 1.15 });
        // Pure white radiant core
        g.moveTo(cx, tipY - 6)
          .lineTo(cx - 10, tipY - 34)
          .lineTo(cx - 7, bladeTop + 6)
          .lineTo(cx + 7, bladeTop + 6)
          .lineTo(cx + 10, tipY - 34)
          .closePath()
          .fill({ color: 0xffffff, alpha: a * 1.35 });
        // Golden crossguard & pommel
        g.rect(cx - 56, bladeTop - 14, 112, 14).fill({ color: 0xfde047, alpha: a * 1.1 });
        g.rect(cx - 8, bladeTop - 52, 16, 40).fill({ color: 0xf59e0b, alpha: a });
        g.circle(cx, bladeTop - 56, 12).fill({ color: 0xffffff, alpha: a * 1.2 });

        // Horizontal shockwaves racing along the Taskbar on impact
        if (impactPhase > 0) {
          const waveDist = impactPhase * (useFull ? 420 : 180);
          const waveA = baseAlpha * (1 - impactPhase) * 1.2;
          g.ellipse(cx, groundY - 6, 30 + waveDist, 14 + impactPhase * 22).stroke({
            color: 0xfde047,
            width: 5,
            alpha: waveA,
          });
          g.ellipse(cx, groundY - 6, 16 + waveDist * 0.65, 8 + impactPhase * 12).stroke({
            color: 0xffffff,
            width: 3,
            alpha: waveA,
          });
          // Twin outward shock crests scaled to Taskbar height
          const crestH = Math.round(this.taskbarHeight * 0.72);
          g.rect(cx - waveDist - 18, groundY - crestH, 18, crestH).fill({ color: 0xfacc15, alpha: waveA * 0.8 });
          g.rect(cx + waveDist, groundY - crestH, 18, crestH).fill({ color: 0xfacc15, alpha: waveA * 0.8 });
        }
        break;
      }

      // 2. CUNG THỦ — MƯA TÊN HỦY DIỆT
      case "ult_arrow_rain": {
        const count = useFull ? 34 : 14;
        const spreadW = useFull ? Math.min(this.screenWidth * 0.88, 1280) : 340;
        const leftBound = Math.max(40, node.targetX - spreadW / 2);

        for (let i = 0; i < count; i++) {
          const delay = (i % 9) * 0.045;
          const localT = (t - delay) / 0.56;
          if (localT < 0 || localT > 1.15) continue;

          const landX = leftBound + ((i * 73 + node.seed) % spreadW);
          const startX = landX - (useFull ? 280 : 90);
          const clamped = Math.min(1, localT);
          const curX = startX + (landX - startX) * clamped;
          const curY = topY - 40 + (groundY - (topY - 40)) * clamped;
          const fade = localT > 0.85 ? Math.max(0, 1 - (localT - 0.85) / 0.3) : 1;
          const a = baseAlpha * fade;

          // Elongated translucent motion trail
          const trailDx = (landX - startX) * 0.16;
          const trailDy = (groundY - topY) * 0.16;
          g.moveTo(curX - trailDx, curY - trailDy)
            .lineTo(curX, curY)
            .stroke({ color: 0x4ade80, width: 4, alpha: a * 0.75 });
          g.moveTo(curX - trailDx * 0.55, curY - trailDy * 0.55)
            .lineTo(curX, curY)
            .stroke({ color: 0xffffff, width: 2, alpha: a * 1.25 });
          // Bright arrowhead
          g.circle(curX, curY, 3).fill({ color: 0xfef08a, alpha: a * 1.3 });

          // Impact ripple at Taskbar ground
          if (localT >= 0.92) {
            const imp = (localT - 0.92) / 0.23;
            g.ellipse(landX, groundY - 4, 6 + imp * 22, 4 + imp * 5).stroke({
              color: 0x86efac,
              width: 2,
              alpha: a * (1 - imp),
            });
          }
        }
        break;
      }

      // 3. PHÁP SƯ — THIÊN THẠCH & BÃO SÉT
      case "ult_meteor": {
        const fallT = Math.min(1, t / 0.52);
        const boomT = Math.max(0, (t - 0.52) / 0.48);
        const startX = node.targetX - (useFull ? 420 : 140);
        const startY = topY - 90;

        if (fallT < 1) {
          const ease = fallT * fallT;
          const mx = startX + (node.targetX - startX) * ease;
          const my = startY + (groundY - startY) * ease;
          const a = baseAlpha * 1.15;

          // Soft trailing fire/smoke plume
          for (let i = 1; i <= 7; i++) {
            const px = mx - (node.targetX - startX) * (i * 0.045);
            const py = my - (groundY - startY) * (i * 0.045);
            const pr = Math.max(6, 36 - i * 3.5);
            g.circle(px, py, pr).fill({
              color: i < 3 ? 0xf97316 : 0xef4444,
              alpha: a * (0.42 - i * 0.045),
            });
          }
          // Molten meteor core
          g.circle(mx, my, 42).fill({ color: 0xea580c, alpha: a * 0.7 });
          g.circle(mx, my, 28).fill({ color: 0xfacc15, alpha: a * 1.1 });
          g.circle(mx, my, 15).fill({ color: 0xffffff, alpha: a * 1.35 });
        }

        // Jagged sky-to-ground lightning storm bolts striking alongside meteor
        if (t > 0.3 && t < 0.85) {
          const boltFade = 1 - Math.abs((t - 0.57) / 0.28);
          const boltOffsets = [-160, 0, 160];
          for (let b = 0; b < boltOffsets.length; b++) {
            const bx = Math.max(60, Math.min(this.screenWidth - 60, node.targetX + boltOffsets[b]));
            this.drawLightningBolt(g, bx, topY, groundY, baseAlpha * boltFade * 1.15, b * 17 + Math.floor(t * 24));
          }
        }

        // Massive translucent fiery explosion dome on Taskbar
        if (boomT > 0) {
          const fade = 1 - boomT;
          const r = 40 + boomT * (useFull ? 290 : 130);
          g.circle(node.targetX, groundY - 8, r).fill({
            color: 0xea580c,
            alpha: baseAlpha * fade * 0.65,
          });
          g.circle(node.targetX, groundY - 8, r * 0.72).stroke({
            color: 0xfef08a,
            width: 6,
            alpha: baseAlpha * fade * 1.25,
          });
          g.circle(node.targetX, groundY - 8, r * 0.42).fill({
            color: 0xffffff,
            alpha: baseAlpha * fade * 0.85,
          });
        }
        break;
      }

      // 4. SÁT THỦ — VŨ ĐIỆU BÓNG ĐÊM
      case "ult_phantom": {
        const slashCount = useFull ? 12 : 6;
        const zoneTop = useFull ? Math.max(60, groundY - Math.min(460, spanH * 0.52)) : groundY - 110;
        const zoneSpanX = useFull ? Math.min(this.screenWidth * 0.72, 920) : 280;

        for (let i = 0; i < slashCount; i++) {
          const delay = i * 0.042;
          const localT = (t - delay) / 0.42;
          if (localT < 0 || localT > 1) continue;

          const fade = localT < 0.2 ? localT / 0.2 : Math.max(0, 1 - (localT - 0.2) / 0.8);
          const a = baseAlpha * fade * 1.2;

          // First slashes slice across the area above the Taskbar; final slashes converge sharply on target
          const converge = i >= slashCount - 3;
          const cx = converge
            ? node.targetX
            : node.targetX + Math.sin(i * 2.1 + node.seed) * (zoneSpanX * 0.42);
          const cy = converge
            ? groundY - 34
            : zoneTop + ((i * 67) % Math.max(80, groundY - zoneTop - 24));
          const angle = converge ? (i % 2 === 0 ? 0.62 : -0.62) : (i % 2 === 0 ? 0.22 : -0.28);
          const halfLen = (converge ? 130 : 210) * (0.6 + localT * 0.5);

          const x1 = cx - Math.cos(angle) * halfLen;
          const y1 = cy - Math.sin(angle) * halfLen;
          const x2 = cx + Math.cos(angle) * halfLen;
          const y2 = cy + Math.sin(angle) * halfLen;

          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0xa855f7, width: 10, alpha: a * 0.6 });
          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0xe879f9, width: 5, alpha: a * 0.95 });
          g.moveTo(x1, y1).lineTo(x2, y2).stroke({ color: 0xffffff, width: 2, alpha: a * 1.35 });
        }

        // Converging finale X-burst on target
        if (t > 0.55) {
          const f = (t - 0.55) / 0.45;
          const a = baseAlpha * (1 - f) * 1.35;
          const r = 24 + f * 95;
          g.circle(node.targetX, groundY - 26, r).stroke({ color: 0xf43f5e, width: 4, alpha: a });
          g.circle(node.targetX, groundY - 26, r * 0.5).fill({ color: 0xc084fc, alpha: a * 0.5 });
        }
        break;
      }

      // 5. TRIỆU HỒI SƯ — CỔ THẦN GOLEM
      case "ult_summon": {
        const fade = t < 0.2 ? t / 0.2 : t > 0.78 ? Math.max(0, (1 - t) / 0.22) : 1;
        const a = baseAlpha * fade;
        const cx = useFull ? this.screenWidth * 0.5 : node.casterX;
        const cy = useFull ? this.screenHeight * 0.44 : groundY - 78;
        const radius = useFull ? Math.min(185, spanH * 0.22) : 56;
        const rot = t * Math.PI * 1.4;

        // Rotating translucent Magic Circle in mid-screen
        g.circle(cx, cy, radius).stroke({ color: 0x2dd4bf, width: 5, alpha: a * 1.1 });
        g.circle(cx, cy, radius * 0.84).stroke({ color: 0xfde047, width: 2, alpha: a * 0.9 });
        g.circle(cx, cy, radius * 0.52).stroke({ color: 0x5eead4, width: 2, alpha: a });

        // Rotating hexagram (2 overlaid triangles)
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
            .stroke({ color: 0x99f6e4, width: 2.5, alpha: a * 0.95 });
        }

        // Orbiting rune orbs
        for (let k = 0; k < 6; k++) {
          const ang = -rot * 1.3 + (k * Math.PI) / 3;
          const ox = cx + Math.cos(ang) * radius;
          const oy = cy + Math.sin(ang) * radius;
          g.circle(ox, oy, 7).fill({ color: 0xfef08a, alpha: a * 1.25 });
        }

        // Descending spectral energy beam channeling from circle down to Hero/Golem on Taskbar
        const beamX = node.casterX;
        const beamW = 24 + Math.sin(t * 24) * 6;
        g.moveTo(cx, cy + radius * 0.2)
          .lineTo(beamX, groundY - 4)
          .stroke({ color: 0x2dd4bf, width: beamW * 1.4, alpha: a * 0.55 });
        g.moveTo(cx, cy + radius * 0.2)
          .lineTo(beamX, groundY - 4)
          .stroke({ color: 0xffffff, width: beamW * 0.45, alpha: a * 1.15 });

        // Summoning seal pulsing on Taskbar ground
        g.ellipse(beamX, groundY - 5, 42 + t * 55, 11).stroke({
          color: 0x5eead4,
          width: 3,
          alpha: a * 1.2,
        });
        break;
      }

      default:
        this.drawNormalSkill(node, t);
        break;
    }
  }

  // ==========================================================================
  // ADDITIVE NORMAL SKILL VFX (Bright white core + colored outer glow + trail)
  // ==========================================================================
  private drawNormalSkill(node: ActiveSkillVfx, t: number): void {
    const g = node.gfx;
    g.clear();

    const groundY = this.groundY;
    const y = groundY - 26;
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
          const ox = curX - dir * i * 16;
          const oy = y + (i - Math.floor(count / 2)) * 7;
          // Colored outer glow trail
          g.moveTo(ox - dir * 34, oy)
            .lineTo(ox + dir * 6, oy)
            .stroke({ color: glow, width: 5, alpha: fade * 0.65 });
          // Bright white core
          g.moveTo(ox - dir * 20, oy)
            .lineTo(ox + dir * 6, oy)
            .stroke({ color: 0xffffff, width: 2, alpha: fade });
          g.circle(ox + dir * 6, oy, 3).fill({ color: 0xffffff, alpha: fade });
        }
        break;
      }

      case "fireball": {
        if (t < 0.55) {
          const p = t / 0.55;
          const fx = node.casterX + (node.targetX - node.casterX) * p;
          const fy = y - Math.sin(p * Math.PI) * 14;
          // Motion trail
          g.moveTo(fx - dir * 28, fy + 2)
            .lineTo(fx, fy)
            .stroke({ color: 0xf97316, width: 9, alpha: 0.55 });
          g.circle(fx, fy, 11).fill({ color: 0xf97316, alpha: 0.65 });
          g.circle(fx, fy, 7).fill({ color: 0xfacc15, alpha: 0.9 });
          g.circle(fx, fy, 4).fill({ color: 0xffffff, alpha: 1 });
        } else {
          const e = (t - 0.55) / 0.45;
          const r = 12 + e * 36;
          g.circle(node.targetX, y + 4, r).fill({ color: 0xea580c, alpha: (1 - e) * 0.5 });
          g.circle(node.targetX, y + 4, r * 0.72).stroke({ color: 0xfef08a, width: 3, alpha: 1 - e });
          g.circle(node.targetX, y + 4, r * 0.35).fill({ color: 0xffffff, alpha: (1 - e) * 0.85 });
        }
        break;
      }

      case "lightning": {
        const boltTop = this.fullscreenEnabled
          ? Math.max(0, groundY - Math.min(460, this.screenHeight * 0.5))
          : Math.max(0, groundY - 120);
        this.drawLightningBolt(g, node.targetX, boltTop, groundY, (1 - t) * 0.9, Math.floor(node.seed));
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
        const r = 12 + t * 54;
        g.ellipse(cx, groundY - 10, r, r * 0.36).stroke({ color: glow, width: 6, alpha: (1 - t) * 0.7 });
        g.ellipse(cx, groundY - 10, r, r * 0.36).stroke({ color: 0xffffff, width: 2, alpha: 1 - t });
        break;
      }

      case "shadow_clone":
      case "dagger_fan":
      case "venom_slash": {
        const glow = node.vfxType === "venom_slash" ? 0x4ade80 : 0xc084fc;
        for (let i = -1; i <= 1; i += 2) {
          const sx = node.targetX + i * 10;
          g.moveTo(sx - 20, y - 16)
            .lineTo(sx + 20, y + 16)
            .stroke({ color: glow, width: 6, alpha: (1 - t) * 0.75 });
          g.moveTo(sx - 18, y - 14)
            .lineTo(sx + 18, y + 14)
            .stroke({ color: 0xffffff, width: 2, alpha: 1 - t });
          g.moveTo(sx + 20, y - 16)
            .lineTo(sx - 20, y + 16)
            .stroke({ color: glow, width: 5, alpha: (1 - t) * 0.65 });
        }
        break;
      }

      case "summon_circle": {
        const r = 16 + t * 28;
        g.ellipse(node.casterX, groundY - 5, r, 7).stroke({ color: 0x2dd4bf, width: 4, alpha: 1 - t });
        g.ellipse(node.casterX, groundY - 5, r * 0.7, 5).stroke({ color: 0xffffff, width: 1.5, alpha: 1 - t });
        g.rect(node.casterX - 10, groundY - 72, 20, 68).fill({ color: 0x5eead4, alpha: (1 - t) * 0.32 });
        break;
      }

      default: {
        // Slash wave / Arcane bolt / Soul bolt
        const glow =
          node.vfxType === "soul_bolt"
            ? 0x2dd4bf
            : node.vfxType === "arcane_bolt"
              ? 0x60a5fa
              : 0xfacc15;
        g.moveTo(curX - dir * 24, y)
          .lineTo(curX, y)
          .stroke({ color: glow, width: 7, alpha: fade * 0.55 });
        g.arc(curX, y, 16, -Math.PI * 0.55, Math.PI * 0.55).stroke({ color: glow, width: 5, alpha: fade * 0.85 });
        g.arc(curX, y, 16, -Math.PI * 0.55, Math.PI * 0.55).stroke({ color: 0xffffff, width: 2, alpha: fade });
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
    seed: number
  ): void {
    const segments = 9;
    const stepY = (bottomY - topY) / segments;
    const pts: [number, number][] = [[x, topY]];
    for (let i = 1; i < segments; i++) {
      const jitter = Math.sin(seed + i * 3.7) * 18;
      pts.push([x + jitter, topY + i * stepY]);
    }
    pts.push([x, bottomY - 4]);

    // Outer electric cyan glow
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color: 0x38bdf8, width: 8, alpha: alpha * 0.65 });

    // Pure white core
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.stroke({ color: 0xffffff, width: 2.5, alpha: Math.min(1, alpha * 1.25) });

    // Ground flash ring
    g.ellipse(x, bottomY - 6, 26, 7).stroke({ color: 0x7dd3fc, width: 3, alpha });
  }
}
