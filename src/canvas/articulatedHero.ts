import { Container, Graphics, Sprite } from "pixi.js";
import { safeArc, safePolyline } from "./safeGraphics";
import { resolveAutoWingId, spriteManager } from "./spriteManager";
import type {
  ClassId,
  HeroAnimState,
  ItemRarity,
  WeaponPassive,
  WeaponType,
} from "../types";

export interface HeroRigState {
  classId: ClassId;
  facing: "left" | "right";
  anim: HeroAnimState;
  isCasting: boolean;
  isHurt: boolean;
  isDead: boolean;
  level: number;
  rebirthCount?: number;
  advancedClassId?: string | null;
  hasBuff: boolean;
  rageReady: boolean;
  weaponType: WeaponType | null;
  weaponRarity: ItemRarity | null;
  weaponEnhance: number;
  weaponPassive: WeaponPassive | null;
  weaponCompatible: boolean;
  velocityX: number;
  advancedClassAura?: string | null;
  hasLegendaryGear?: boolean;
  hasMythicGear?: boolean;
  hasRelic?: boolean;
  hasSet4Bonus?: boolean;
  set4Id?: string | null;
  showWingsAura?: boolean;
  equippedWingId?: number | null;
}

interface RigPalette {
  shadow: number;
  base: number;
  hi: number;
  rim: number;
  capeDark: number;
  capeMid: number;
  capeHi: number;
  trim: number;
  eye: number;
  skin: number;
}

const RIG_PALETTES: Record<ClassId, RigPalette> = {
  knight: {
    shadow: 0x334155,
    base: 0x94a3b8,
    hi: 0xe2e8f0,
    rim: 0xffffff,
    capeDark: 0x991b1b,
    capeMid: 0xdc2626,
    capeHi: 0xf87171,
    trim: 0xfacc15,
    eye: 0x38bdf8,
    skin: 0xfde68a,
  },
  archer: {
    shadow: 0x14532d,
    base: 0x15803d,
    hi: 0x4ade80,
    rim: 0xbbf7d0,
    capeDark: 0x365314,
    capeMid: 0x65a30d,
    capeHi: 0xa3e635,
    trim: 0xfbbf24,
    eye: 0xa7f3d0,
    skin: 0xfde68a,
  },
  mage: {
    shadow: 0x1e3a8a,
    base: 0x2563eb,
    hi: 0x60a5fa,
    rim: 0xbae6fd,
    capeDark: 0x4c1d95,
    capeMid: 0x7c3aed,
    capeHi: 0xc084fc,
    trim: 0xfde047,
    eye: 0x7dd3fc,
    skin: 0xfef3c7,
  },
  assassin: {
    shadow: 0x18181b,
    base: 0x3f3f46,
    hi: 0x71717a,
    rim: 0xd8b4fe,
    capeDark: 0x701a75,
    capeMid: 0xa855f7,
    capeHi: 0xe879f9,
    trim: 0xf43f5e,
    eye: 0xf43f5e,
    skin: 0xfef3c7,
  },
  summoner: {
    shadow: 0x115e59,
    base: 0x0d9488,
    hi: 0x2dd4bf,
    rim: 0x99f6e4,
    capeDark: 0x4c1d95,
    capeMid: 0x6d28d9,
    capeHi: 0xa78bfa,
    trim: 0xfacc15,
    eye: 0x5eead4,
    skin: 0xfef3c7,
  },
};

const OUTLINE = 0x090b12;

const PASSIVE_COLORS: Record<WeaponPassive, number> = {
  frost_strike: 0x38bdf8,
  venom_edge: 0x4ade80,
  chain_lightning: 0xfde047,
  blood_crit: 0xf43f5e,
  armor_break: 0xfb923c,
  bleed_slash: 0xe11d48,
};

const RARITY_GLOW: Record<ItemRarity, number> = {
  common: 0x94a3b8,
  uncommon: 0x4ade80,
  rare: 0x38bdf8,
  epic: 0xc084fc,
  legendary: 0xf59e0b,
  mythic: 0xdc2626,
};

function parseAuraHex(hex: string | null | undefined, fallback: number): number {
  if (!hex) return fallback;
  const parsed = Number.parseInt(hex.replace(/^#/, ""), 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function defaultWeaponForClass(classId: ClassId): WeaponType {
  switch (classId) {
    case "knight":
      return "sword";
    case "archer":
      return "longbow";
    case "mage":
      return "staff";
    case "assassin":
      return "dagger";
    case "summoner":
      return "scepter";
  }
}

interface WingMote {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: number;
  size: number;
}

const WING_MOTE_POOL_SIZE = 14;

/**
 * Hero Renderer v7.2:
 * - Primary: 15 Pixel Art Hero Sprites (`heroes_base`, `heroes_adv_1`, `heroes_adv_2`)
 *   normalized to 46px height with smooth procedural Idle/Run/Attack/Hurt motion,
 *   paired with 64 Animated Pixel Art Wings (`wings_sheet.png`) behind the hero's back.
 * - Fallback: Full 8-layer procedural Articulated Hero Rig if any sprite sheet fails to load.
 */
export class ArticulatedHeroRig {
  public readonly container = new Container();

  private rigPivot = new Container();
  private shadowGfx = new Graphics();
  private floorAuraGfx = new Graphics();
  private wingSprite = new Sprite();
  private wingsGfx = new Graphics();
  private heroSprite = new Sprite();
  private heroFlashGfx = new Graphics();
  private capeGfx = new Graphics();
  private bodyGfx = new Graphics();
  private headGfx = new Graphics();
  private weaponPivot = new Container();
  private weaponGfx = new Graphics();
  private weaponTrailGfx = new Graphics();
  private enhanceGfx = new Graphics();
  private gearFxGfx = new Graphics();
  private moteGfx = new Graphics();

  private time = 0;
  private attackSwingPhase = 0;
  private castPulse = 0;
  private hurtShake = 0;
  private moteSpawnAccum = 0;
  private motes: WingMote[] = [];

  // Geometry caches to avoid unnecessary Graphics.clear() + tessellation at 30fps
  private lastBodyKey = "";
  private lastHeadKey = "";
  private lastWeaponKey = "";
  private cachedTipX = 0;
  private cachedTipY = -14;
  private floorAuraWasEmpty = true;
  private wingsWereEmpty = true;
  private gearFxWasEmpty = true;

  constructor() {
    this.floorAuraGfx.blendMode = "normal";
    this.wingsGfx.blendMode = "normal";
    this.weaponTrailGfx.blendMode = "normal";
    this.enhanceGfx.blendMode = "normal";
    this.gearFxGfx.blendMode = "normal";
    this.moteGfx.blendMode = "normal";

    this.wingSprite.anchor.set(0.5, 0.55);
    this.wingSprite.visible = false;
    this.heroSprite.anchor.set(0.5, 1.0);
    this.heroSprite.visible = false;

    for (let i = 0; i < WING_MOTE_POOL_SIZE; i++) {
      this.motes.push({
        active: false,
        x: 0,
        y: -16,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.6,
        color: 0xfacc15,
        size: 1.8,
      });
    }

    // Static soft oval ground shadow (drawn ONCE instead of 30x/sec)
    this.shadowGfx.ellipse(0, -1, 14, 3.4).fill({ color: 0x05070d, alpha: 0.44 });

    this.weaponPivot.addChild(this.weaponTrailGfx, this.weaponGfx, this.enhanceGfx);
    this.rigPivot.addChild(
      this.wingSprite,
      this.wingsGfx,
      this.capeGfx,
      this.bodyGfx,
      this.headGfx,
      this.weaponPivot,
      this.heroSprite,
      this.heroFlashGfx
    );
    this.container.addChild(
      this.shadowGfx,
      this.floorAuraGfx,
      this.moteGfx,
      this.rigPivot,
      this.gearFxGfx
    );
  }

  triggerAttack(isCast = false): void {
    this.attackSwingPhase = 1.0;
    if (isCast) {
      this.castPulse = 1.0;
    }
  }

  triggerHurt(): void {
    this.hurtShake = 1.0;
  }

  update(dt: number, state: HeroRigState): void {
    this.time += dt;
    this.attackSwingPhase = Math.max(0, this.attackSwingPhase - dt * 4.4);
    this.castPulse = Math.max(0, this.castPulse - dt * 2.6);
    this.hurtShake = Math.max(0, this.hurtShake - dt * 10.0);

    const pal = RIG_PALETTES[state.classId] ?? RIG_PALETTES.knight;
    const facingDir = state.facing === "right" ? 1 : -1;
    const isRunning = state.anim === "run" && !state.isDead;
    const isAttacking = (state.anim === "attack" || this.attackSwingPhase > 0.05) && !state.isDead;
    const isCasting = (state.isCasting || this.castPulse > 0.05) && !state.isDead;
    const isHurt = state.isHurt || this.hurtShake > 0.05;

    this.rigPivot.alpha = state.isDead ? 0.35 : 1.0;
    this.rigPivot.scale.set(facingDir, 1);

    // Smooth procedural locomotion (Idle breath, Run hop, Attack lunge + lean, Hurt recoil)
    const breath = isRunning
      ? Math.abs(Math.sin(this.time * 13)) * -2.6
      : Math.sin(this.time * 4.0) * 0.9;
    const attackLunge = isAttacking ? Math.sin(this.attackSwingPhase * Math.PI) * 5.2 : 0;
    const hurtOffsetX = isHurt ? Math.sin(this.time * 60) * 2.2 : 0;
    const bodyTilt = isAttacking
      ? 0.11 * Math.sin(this.attackSwingPhase * Math.PI)
      : isRunning
        ? 0.055
        : isHurt
          ? -0.14
          : isCasting
            ? -0.04
            : 0;
    this.rigPivot.x = hurtOffsetX + attackLunge * facingDir;
    this.rigPivot.y = breath;
    this.rigPivot.rotation = bodyTilt * facingDir;

    // 1. Layer 1: Ground Shadow & Rotating Floor Aura
    this.drawShadowAndFloorAura(state, pal);

    // 1b. Layer 1b: 64 Animated Pixel Art Wings (with procedural fallback)
    const activeWingId =
      state.isDead || state.showWingsAura === false
        ? null
        : resolveAutoWingId({
            classId: state.classId,
            advancedClass: state.advancedClassId ?? null,
            rebirthCount: state.rebirthCount ?? 0,
            weaponEnhance: state.weaponEnhance,
            hasSet4: Boolean(state.hasSet4Bonus),
            hasLegendary: Boolean(state.hasLegendaryGear),
            hasMythic: Boolean(state.hasMythicGear),
            hasRelic: Boolean(state.hasRelic),
            equippedWingId: state.equippedWingId,
          });
    const wingAnim = activeWingId !== null ? spriteManager.getWingAnim(activeWingId) : null;
    const wingTex = wingAnim
      ? wingAnim.allFrames[Math.floor(this.time * (wingAnim.spec.fps ?? 8)) % wingAnim.allFrames.length]
      : activeWingId !== null
        ? spriteManager.getWingTexture(activeWingId)
        : null;
    if (wingTex) {
      this.wingSprite.texture = wingTex;
      this.wingSprite.visible = true;
      const isMythicWing = activeWingId !== null && (activeWingId >= 56 || activeWingId % 8 === 7);
      const wingScaleMul = wingAnim?.spec.scale ?? 1.0;
      const targetWingH = (isMythicWing ? 46 : 40) * wingScaleMul;
      const baseScale = targetWingH / Math.max(1, wingTex.height);
      const flapSpeed = isRunning ? 10.5 : 5.4;
      const flapCycle = Math.sin(this.time * flapSpeed);
      this.wingSprite.scale.set(
        baseScale * (wingAnim ? 1.0 : 0.91 + 0.12 * flapCycle),
        baseScale * (wingAnim ? 1.0 : 0.97 - 0.04 * flapCycle)
      );
      this.wingSprite.x = -3 + (wingAnim?.spec.offsetX ?? 0);
      this.wingSprite.y = -24 + (wingAnim?.spec.offsetY ?? 0) + (wingAnim ? 0 : flapCycle * 1.4);
      this.wingSprite.alpha = isMythicWing ? 0.96 : 0.92;
      if (!this.wingsWereEmpty) {
        this.wingsGfx.clear();
        this.wingsWereEmpty = true;
      }
    } else {
      this.wingSprite.visible = false;
      this.drawAnimatedWings(state, pal, isRunning);
    }

    // 2. Primary Pixel Art Hero Sprite (15 Classes — 4x3 AnimatedSprite frames with shared baseline)
    const heroAnim = spriteManager.getHeroAnim(state.classId, state.advancedClassId);
    let heroTex = spriteManager.getHeroTexture(state.classId, state.advancedClassId);
    if (heroAnim) {
      const frames = isAttacking ? heroAnim.attack : isRunning ? heroAnim.run : heroAnim.idle;
      const fps = isAttacking
        ? (heroAnim.spec.fps ?? 8) * 1.5
        : isRunning
          ? (heroAnim.spec.fps ?? 8) * 1.15
          : Math.max(4, (heroAnim.spec.fps ?? 8) * 0.75);
      const idx = Math.floor(this.time * fps) % Math.max(1, frames.length);
      heroTex = frames[idx] ?? heroTex;
      this.heroSprite.anchor.set(heroAnim.spec.anchorX, heroAnim.spec.anchorY);
    } else {
      this.heroSprite.anchor.set(0.5, 1.0);
    }

    if (heroTex) {
      this.heroSprite.texture = heroTex;
      this.heroSprite.visible = true;
      const specScale = heroAnim?.spec.scale ?? 1.0;
      const targetH = (state.advancedClassId ? 47 : 45) * specScale;
      const baseScale = targetH / Math.max(1, heroTex.height);
      const squashY = heroAnim
        ? 1.0
        : isAttacking
          ? 1 + Math.sin(this.attackSwingPhase * Math.PI) * 0.06
          : 1 + Math.sin(this.time * 4.0) * 0.02;
      const squashX = 2 - squashY;
      this.heroSprite.scale.set(baseScale * squashX, baseScale * squashY);
      this.heroSprite.x = heroAnim?.spec.offsetX ?? 0;
      this.heroSprite.y = 1 + (heroAnim?.spec.offsetY ?? 0);
      this.heroSprite.tint = isHurt ? 0xffffff : 0xffffff;

      this.heroFlashGfx.clear();
      if (isHurt) {
        this.heroFlashGfx
          .ellipse(0, -22, 13, 19)
          .fill({ color: 0xffffff, alpha: 0.55 });
      }

      // Hide procedural body/head/weapon layers while real Pixel Art sprite is active
      this.capeGfx.visible = false;
      this.bodyGfx.visible = false;
      this.headGfx.visible = false;
      this.weaponPivot.visible = false;
    } else {
      this.heroSprite.visible = false;
      this.heroFlashGfx.clear();
      this.capeGfx.visible = true;
      this.bodyGfx.visible = true;
      this.headGfx.visible = true;
      this.weaponPivot.visible = true;

      // 2. Layer 2: Flowing Cape / Scarf
      this.drawFlowingCape(state, pal, isRunning);

      // 3. Layer 3: Legs & 4-Tone Shaded Torso Armor (cached when idle/unchanged!)
      const strideStep = isRunning ? Math.round(Math.sin(this.time * 14) * 5) : 0;
      const bodyKey = `${state.classId}|${strideStep}|${isRunning ? 1 : 0}|${isAttacking ? 1 : 0}|${isHurt ? 1 : 0}`;
      if (bodyKey !== this.lastBodyKey) {
        this.lastBodyKey = bodyKey;
        this.drawBodyAndLegs(pal, isRunning, isAttacking, isHurt);
      }

      // 4. Layer 4: Class-Signature Head (cached; knight plume quantized to 8Hz)
      const plumeBucket = state.classId === "knight" ? Math.floor(this.time * 8) % 16 : 0;
      const headKey = `${state.classId}|${isHurt ? 1 : 0}|${plumeBucket}`;
      if (headKey !== this.lastHeadKey) {
        this.lastHeadKey = headKey;
        this.drawHead(state.classId, pal, isHurt);
      }

      // 5 & 6. Layers 5 & 6: Weapon Rig + Enhancement & Passive VFX
      this.drawWeaponAndEffects(state, pal, isRunning, isAttacking, isCasting, isHurt);
    }

    // 7. Layer 7: Special High-Tier Gear VFX (Mythic Orbs, Legendary Rim, Set 4pc Wave, Relic Sigil, Pooled Wing Feathers)
    this.drawSpecialGearFx(dt, state, pal, facingDir, isRunning);
  }

  private resolveWingTier(state: HeroRigState): number {
    if (state.isDead || state.showWingsAura === false) return 0;
    if (state.hasMythicGear || state.hasRelic) return 3;
    if ((state.rebirthCount ?? 0) >= 1 || Boolean(state.advancedClassId) || Boolean(state.advancedClassAura)) {
      return 2;
    }
    if (state.hasSet4Bonus || state.weaponEnhance >= 12) return 1;
    return 0;
  }

  private resolveWingStyle(state: HeroRigState): "angel" | "demon" | "phoenix" | "void" | "energy" {
    switch (state.advancedClassId) {
      case "paladin":
      case "spirit_master":
      case "archmage":
        return "angel";
      case "berserker":
      case "necromancer":
      case "venom_lord":
        return "demon";
      case "sniper":
      case "ancient_overlord":
        return "phoenix";
      case "shadow_hunter":
      case "phantom_blade":
        return "void";
      default:
        return (state.rebirthCount ?? 0) >= 1 ? "angel" : "energy";
    }
  }

  private drawAnimatedWings(state: HeroRigState, pal: RigPalette, isRunning: boolean): void {
    const tier = this.resolveWingTier(state);
    if (tier === 0) {
      if (!this.wingsWereEmpty) {
        this.wingsGfx.clear();
        this.wingsWereEmpty = true;
      }
      return;
    }
    this.wingsWereEmpty = false;
    const g = this.wingsGfx;
    g.clear();

    const style = this.resolveWingStyle(state);
    const flapSpeed = isRunning ? 11.5 : 5.2;
    const flap = Math.sin(this.time * flapSpeed) * (isRunning ? 3.4 : 2.3);
    const pulse = 0.38 + 0.14 * Math.sin(this.time * 4.5);

    const primaryCol =
      tier === 3 && state.hasMythicGear
        ? 0xdc2626
        : state.advancedClassAura
          ? parseAuraHex(state.advancedClassAura, pal.hi)
          : style === "demon"
            ? 0xef4444
            : style === "phoenix"
              ? 0xf97316
              : style === "void"
                ? 0xc084fc
                : pal.hi;
    const accentCol =
      tier === 3 && state.hasMythicGear
        ? 0xfef08a
        : style === "phoenix"
          ? 0xfde047
          : style === "void"
            ? 0x38bdf8
            : 0xffffff;

    if (tier === 1) {
      // Tier 1: Compact Class Energy Wings (Set 4pc or +12 weapon)
      g.beginPath()
        .poly([
          -4, -21,
          -14, -27 + flap,
          -16, -21 + flap * 0.6,
          -12, -16 + flap * 0.3,
          -5, -16,
        ])
        .fill({ color: primaryCol, alpha: pulse * 0.9 })
        .stroke({ color: 0xffffff, width: 0.8, alpha: pulse });
      return;
    }

    // Tier 2 & Tier 3: Distinctive Wing Silhouette by Advanced Class Branch
    if (style === "demon") {
      // Jagged Demon / Crimson Bat Wings
      g.beginPath()
        .poly([
          -4, -22,
          -15, -33 + flap,
          -23, -27 + flap * 0.85,
          -17, -22 + flap * 0.5,
          -22, -16 + flap * 0.4,
          -13, -15 + flap * 0.25,
          -5, -15,
        ])
        .fill({ color: primaryCol, alpha: pulse * 1.15 })
        .stroke({ color: OUTLINE, width: 1.0, alpha: 0.75 });
      g.beginPath()
        .poly([-4, -21, -13, -29 + flap * 0.8, -15, -20 + flap * 0.5, -6, -17])
        .fill({ color: 0x450a0a, alpha: pulse * 0.9 });
    } else if (style === "phoenix") {
      // Layered Phoenix Flame Pinions
      g.beginPath()
        .poly([
          -4, -22,
          -17, -34 + flap,
          -24, -25 + flap * 0.8,
          -16, -20 + flap * 0.5,
          -22, -13 + flap * 0.35,
          -11, -14,
          -5, -15,
        ])
        .fill({ color: primaryCol, alpha: pulse * 1.1 })
        .stroke({ color: accentCol, width: 1.0, alpha: pulse * 1.2 });
      g.beginPath()
        .poly([-3, -21, -14, -29 + flap * 0.85, -17, -19 + flap * 0.45, -5, -16])
        .fill({ color: accentCol, alpha: pulse * 0.75 });
    } else if (style === "void") {
      // Floating Crystalline Void / Astral Wing Shards
      g.beginPath()
        .poly([-5, -23, -17, -33 + flap, -22, -26 + flap * 0.8, -11, -19])
        .fill({ color: primaryCol, alpha: pulse * 1.1 })
        .stroke({ color: accentCol, width: 0.9, alpha: pulse * 1.3 });
      g.beginPath()
        .poly([-7, -17, -18, -21 + flap * 0.6, -20, -14 + flap * 0.4, -8, -13])
        .fill({ color: accentCol, alpha: pulse * 0.85 });
    } else {
      // Angel / Seraph Feathered Wings
      g.beginPath()
        .poly([
          -4, -22,
          -16, -34 + flap,
          -23, -27 + flap * 0.8,
          -16, -21 + flap * 0.55,
          -21, -15 + flap * 0.4,
          -13, -13 + flap * 0.25,
          -6, -15,
        ])
        .fill({ color: primaryCol, alpha: pulse * 1.1 })
        .stroke({ color: 0xffffff, width: 1.0, alpha: pulse * 1.25 });
      g.beginPath()
        .poly([-2, -21, -12, -28 + flap * 0.8, -14, -19 + flap * 0.5, -4, -17])
        .fill({ color: 0xffffff, alpha: pulse * 0.7 });
    }

    // Tier 3 Mythic / Relic Extra Outer Radiant Wing Layer
    if (tier >= 3) {
      g.beginPath()
        .poly([
          -5, -23,
          -20, -37 + flap * 1.15,
          -27, -28 + flap * 0.95,
          -20, -21 + flap * 0.65,
          -24, -13 + flap * 0.45,
          -12, -14,
        ])
        .stroke({ color: accentCol, width: 1.2, alpha: pulse * 1.15 });
    }

    // Ascension Halo behind helmet for Advanced Classes / Mythic
    if (state.advancedClassAura || state.hasMythicGear) {
      g.beginPath()
        .ellipse(-1, -37 + Math.sin(this.time * 4.0) * 0.8, 7.5, 2.0)
        .stroke({ color: primaryCol, width: 1.3, alpha: 0.52 });
    }
  }

  private drawSpecialGearFx(
    dt: number,
    state: HeroRigState,
    pal: RigPalette,
    facingDir: number,
    isRunning: boolean
  ): void {
    const enabled = !state.isDead && state.showWingsAura !== false;
    const hasMythic = enabled && Boolean(state.hasMythicGear);
    const hasLegendary = enabled && Boolean(state.hasLegendaryGear);
    const hasRelic = enabled && Boolean(state.hasRelic);
    const hasSet4 = enabled && Boolean(state.hasSet4Bonus);
    const tier = this.resolveWingTier(state);

    if (!hasMythic && !hasLegendary && !hasRelic && !hasSet4 && tier < 3) {
      if (!this.gearFxWasEmpty) {
        this.gearFxGfx.clear();
        this.moteGfx.clear();
        for (const m of this.motes) m.active = false;
        this.gearFxWasEmpty = true;
      }
      return;
    }

    this.gearFxWasEmpty = false;
    const g = this.gearFxGfx;
    g.clear();

    // 1. Legendary Golden-Amber Subtle Rim Halo around hero
    if (hasLegendary && !hasMythic) {
      const pulse = 0.22 + 0.1 * Math.sin(this.time * 5.0);
      g.beginPath()
        .ellipse(0, -18, 12.5, 17)
        .stroke({ color: 0xf59e0b, width: 1.2, alpha: pulse });
    }

    // 2. Mythic Crimson Orbiting Energy Orbs / Mini Floating Blades (3 satellites)
    if (hasMythic) {
      const orbCount = 3;
      for (let i = 0; i < orbCount; i++) {
        const ang = this.time * 2.8 + (i * Math.PI * 2) / orbCount;
        const ox = Math.cos(ang) * 16.5;
        const oy = -17 + Math.sin(ang) * 5.2;
        const depthAlpha = 0.45 + 0.35 * ((Math.sin(ang) + 1) * 0.5);
        g.beginPath()
          .poly([ox, oy - 3.2, ox + 2.0, oy, ox, oy + 3.2, ox - 2.0, oy])
          .fill({ color: 0xdc2626, alpha: depthAlpha })
          .stroke({ color: 0xfef08a, width: 0.7, alpha: depthAlpha });
      }
    }

    // 3. Set 4-Piece Periodic Resonance Energy Wave (every 3.5s)
    if (hasSet4) {
      const cycle = (this.time % 3.5) / 3.5;
      if (cycle < 0.28) {
        const t = cycle / 0.28;
        const setCol =
          state.set4Id === "warlord"
            ? 0xf97316
            : state.set4Id === "shadow"
              ? 0xc084fc
              : 0xfacc15;
        const rx = 10 + t * 18;
        const ry = 12 + t * 14;
        g.beginPath()
          .ellipse(0, -17, rx, ry)
          .stroke({ color: setCol, width: 1.5 * (1 - t), alpha: 0.45 * (1 - t) });
      }
    }

    // 4. Relic Floating Luminous Crest Sigil hovering above hero's back shoulder
    if (hasRelic) {
      const sx = -facingDir * 12;
      const sy = -31 + Math.sin(this.time * 4.8) * 1.8;
      const spin = Math.sin(this.time * 3.5) * 1.4;
      g.beginPath()
        .poly([sx, sy - 4.2, sx + 3.2 + spin * 0.3, sy, sx, sy + 4.2, sx - 3.2 - spin * 0.3, sy])
        .fill({ color: 0xf43f5e, alpha: 0.72 })
        .stroke({ color: 0xfef08a, width: 1.0, alpha: 0.9 });
      g.circle(sx, sy, 1.3).fill({ color: 0xffffff, alpha: 0.95 });
    }

    // 5. Pooled Trailing Feathers (Tier 3 Wings when moving) & Rising Mythic Crimson Embers
    this.moteSpawnAccum += dt;
    const spawnInterval = isRunning && tier >= 3 ? 0.11 : hasMythic ? 0.18 : 99;
    if (this.moteSpawnAccum >= spawnInterval) {
      this.moteSpawnAccum = 0;
      const slot = this.motes.find((m) => !m.active);
      if (slot) {
        slot.active = true;
        slot.life = 0;
        slot.maxLife = 0.55 + Math.random() * 0.35;
        if (hasMythic && (!isRunning || Math.random() < 0.5)) {
          slot.x = (Math.random() - 0.5) * 18;
          slot.y = -4 - Math.random() * 14;
          slot.vx = (Math.random() - 0.5) * 8;
          slot.vy = -16 - Math.random() * 14;
          slot.color = Math.random() < 0.35 ? 0xfef08a : 0xdc2626;
          slot.size = 1.6;
        } else {
          slot.x = -facingDir * (10 + Math.random() * 8);
          slot.y = -18 - Math.random() * 10;
          slot.vx = -facingDir * (12 + Math.random() * 14);
          slot.vy = 6 + Math.random() * 8;
          slot.color = state.hasMythicGear
            ? 0xfca5a5
            : state.advancedClassAura
              ? parseAuraHex(state.advancedClassAura, pal.hi)
              : 0xfef08a;
          slot.size = 2.0;
        }
      }
    }

    const mg = this.moteGfx;
    mg.clear();
    for (const m of this.motes) {
      if (!m.active) continue;
      m.life += dt;
      if (m.life >= m.maxLife) {
        m.active = false;
        continue;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      const alpha = (1 - m.life / m.maxLife) * 0.65;
      mg.circle(m.x, m.y, m.size * (1 - (m.life / m.maxLife) * 0.4)).fill({
        color: m.color,
        alpha,
      });
    }
  }

  private drawShadowAndFloorAura(state: HeroRigState, pal: RigPalette): void {
    const showAura = state.showWingsAura !== false;
    const needsAura =
      !state.isDead &&
      (!state.weaponCompatible ||
        (showAura &&
          (state.level >= 10 ||
            state.hasBuff ||
            state.rageReady ||
            Boolean(state.advancedClassAura) ||
            Boolean(state.hasLegendaryGear) ||
            Boolean(state.hasMythicGear))));

    if (!needsAura) {
      if (!this.floorAuraWasEmpty) {
        this.floorAuraGfx.clear();
        this.floorAuraWasEmpty = true;
      }
      return;
    }

    this.floorAuraWasEmpty = false;
    this.floorAuraGfx.clear();

    // Incompatible weapon red pulsing warning ring
    if (!state.weaponCompatible) {
      const pulse = 0.45 + 0.35 * Math.sin(this.time * 11);
      this.floorAuraGfx
        .ellipse(0, -1.5, 15, 4)
        .stroke({ color: 0xef4444, width: 1.8, alpha: pulse });
      return;
    }

    // Priority aura color: Mythic crimson > Legendary gold > Advanced Class > Rage > Buff > Class
    const col = state.hasMythicGear
      ? 0xdc2626
      : state.hasLegendaryGear
        ? 0xf59e0b
        : state.advancedClassAura
          ? parseAuraHex(state.advancedClassAura, pal.hi)
          : state.rageReady
            ? 0xfacc15
            : state.hasBuff
              ? 0xf97316
              : pal.hi;
    const alpha = state.hasMythicGear ? 0.68 : state.hasLegendaryGear || state.rageReady ? 0.58 : 0.42;
    const r = state.hasMythicGear ? 18 : state.rageReady ? 17 : 15;
    this.floorAuraGfx
      .ellipse(0, -1.5, r, 4.2)
      .stroke({ color: col, width: state.hasMythicGear ? 2.0 : 1.6, alpha });
    // Rotating runic ticks on floor ring
    const tickCount = state.hasMythicGear ? 6 : 4;
    for (let i = 0; i < tickCount; i++) {
      const ang = this.time * 2.4 + (i * Math.PI * 2) / tickCount;
      const rx = Math.cos(ang) * r;
      const ry = -1.5 + Math.sin(ang) * 4.2;
      this.floorAuraGfx
        .circle(rx, ry, state.hasMythicGear ? 1.8 : 1.6)
        .fill({ color: state.hasMythicGear ? 0xfca5a5 : 0xffffff, alpha: alpha * 1.15 });
    }
  }

  private drawFlowingCape(state: HeroRigState, pal: RigPalette, isRunning: boolean): void {
    const g = this.capeGfx;
    g.clear();

    const speedRatio = Math.min(1, Math.abs(state.velocityX) / 65 + (isRunning ? 0.65 : 0.15));
    const wind1 = Math.sin(this.time * (isRunning ? 14 : 4.5)) * (2.2 + speedRatio * 2.5);
    const wind2 = Math.cos(this.time * (isRunning ? 14 : 4.5) - 0.9) * (2.8 + speedRatio * 3.2);
    const sweepBack = 5 + speedRatio * 7.5;

    // Outer dark cape silhouette with crisp dark outline
    const pts = [
      -3, -23,
      -5 - sweepBack * 0.5, -16 + wind1 * 0.4,
      -6 - sweepBack, -6 + wind2 * 0.6,
      -1 - sweepBack * 0.45, -5 + wind1 * 0.3,
      2, -16,
    ];
    g.poly(pts)
      .fill({ color: pal.capeDark })
      .stroke({ color: OUTLINE, width: 1.2 });

    // Mid-tone inner cape fold
    g.poly([
      -2.5, -22,
      -4.5 - sweepBack * 0.45, -15 + wind1 * 0.35,
      -4.5 - sweepBack * 0.8, -7.5 + wind2 * 0.5,
      -1 - sweepBack * 0.3, -7 + wind1 * 0.25,
      1, -16,
    ]).fill({ color: pal.capeMid });

    // Rim highlight stripe along upper flowing edge
    g.moveTo(-3, -22)
      .lineTo(-4.5 - sweepBack * 0.45, -15 + wind1 * 0.35)
      .lineTo(-5 - sweepBack * 0.85, -8 + wind2 * 0.5)
      .stroke({ color: pal.capeHi, width: 1.2, alpha: 0.85 });
  }

  private drawBodyAndLegs(
    pal: RigPalette,
    isRunning: boolean,
    isAttacking: boolean,
    isHurt: boolean
  ): void {
    const g = this.bodyGfx;
    g.clear();

    const stride = isRunning ? Math.sin(this.time * 14) * 3.8 : 0;
    const liftL = isRunning ? Math.max(0, -Math.cos(this.time * 14)) * 2.2 : 0;
    const liftR = isRunning ? Math.max(0, Math.cos(this.time * 14)) * 2.2 : 0;

    // Back leg
    g.roundRect(-4.5 - stride, -10 - liftL, 4.2, 9.5, 1.2)
      .fill({ color: pal.shadow })
      .stroke({ color: OUTLINE, width: 1.1 });
    // Front leg
    g.roundRect(0.5 + stride, -10 - liftR, 4.4, 9.5, 1.2)
      .fill({ color: pal.base })
      .stroke({ color: OUTLINE, width: 1.1 });
    // Front leg highlight
    g.rect(1.3 + stride, -9.2 - liftR, 1.6, 7.5).fill({ color: pal.hi, alpha: 0.85 });

    // Torso / Chestplate (4-tone shading: shadow -> base -> highlight -> rim light)
    const lean = isAttacking ? 1.2 : 0;
    const baseCol = isHurt ? 0xfca5a5 : pal.base;
    g.roundRect(-6 + lean, -24, 12.5, 15, 2.5)
      .fill({ color: pal.shadow })
      .stroke({ color: OUTLINE, width: 1.3 });
    // Main base torso plate
    g.roundRect(-5.2 + lean, -23.2, 9.6, 13.2, 2)
      .fill({ color: baseCol });
    // Highlight upper-front chest
    g.roundRect(-4.4 + lean, -22.6, 5.5, 8.5, 1.5)
      .fill({ color: pal.hi, alpha: 0.9 });
    // Rim light edge along leading contour
    g.moveTo(5.6 + lean, -22.5)
      .lineTo(5.6 + lean, -11)
      .stroke({ color: pal.rim, width: 1.1, alpha: 0.9 });

    // Shoulder Pauldrons (back & front)
    g.roundRect(-8.2 + lean, -24.2, 5.2, 5.6, 2)
      .fill({ color: pal.shadow })
      .stroke({ color: OUTLINE, width: 1.1 });
    g.roundRect(3.4 + lean, -24.2, 5.5, 5.8, 2)
      .fill({ color: pal.base })
      .stroke({ color: OUTLINE, width: 1.1 });
    g.rect(4.2 + lean, -23.5, 3.2, 2.2).fill({ color: pal.hi });

    // Belt + Gold/Trim Buckle
    g.rect(-5.6 + lean, -12.6, 11.8, 2.8)
      .fill({ color: pal.capeDark })
      .stroke({ color: OUTLINE, width: 0.8 });
    g.rect(-1.2 + lean, -13.1, 3.6, 3.6)
      .fill({ color: pal.trim })
      .stroke({ color: OUTLINE, width: 0.7 });
  }

  private drawHead(classId: ClassId, pal: RigPalette, isHurt: boolean): void {
    const g = this.headGfx;
    g.clear();

    const hy = -31;
    // Base head silhouette
    g.roundRect(-5.8, hy - 4, 11.8, 10.6, 3)
      .fill({ color: isHurt ? 0xfca5a5 : pal.skin })
      .stroke({ color: OUTLINE, width: 1.25 });

    if (classId === "knight") {
      // Full steel helmet + visor slit + sweeping crimson crest plume
      g.roundRect(-6.2, hy - 4.8, 12.6, 11.2, 3)
        .fill({ color: pal.base })
        .stroke({ color: OUTLINE, width: 1.25 });
      g.roundRect(-5.2, hy - 4, 6.4, 5.2, 2).fill({ color: pal.hi });
      g.moveTo(5.6, hy - 3.5).lineTo(5.6, hy + 5.2).stroke({ color: pal.rim, width: 1 });
      // Flowing crimson plume crest on top of helmet
      const plumeWave = Math.sin(this.time * 7) * 1.4;
      g.poly([
        -1, hy - 4.8,
        -5.5, hy - 9.5 + plumeWave * 0.4,
        -9.5, hy - 6.8 + plumeWave,
        -4, hy - 3.5,
      ])
        .fill({ color: pal.capeMid })
        .stroke({ color: OUTLINE, width: 1.0 });
      g.moveTo(-1.5, hy - 5.2).lineTo(-7, hy - 8 + plumeWave * 0.5).stroke({ color: pal.capeHi, width: 1.2 });
      // Dark visor + glowing sky-blue eyes
      g.rect(-1.5, hy - 0.5, 7.6, 3.4).fill({ color: 0x090b12 });
      g.rect(0.8, hy + 0.3, 1.8, 1.8).fill({ color: pal.eye });
      g.rect(4.1, hy + 0.3, 1.8, 1.8).fill({ color: pal.eye });
      // Gold cheek guard trim
      g.rect(-1.5, hy + 3.6, 7.5, 1.6).fill({ color: pal.trim });
    } else if (classId === "archer") {
      // Forest Ranger Hood + golden feather
      g.poly([-7.2, hy + 1, -5.5, hy - 5.5, 5.2, hy - 5.2, 7.2, hy - 1.2, 2, hy - 1.5, -5.5, hy + 4.5])
        .fill({ color: pal.base })
        .stroke({ color: OUTLINE, width: 1.2 });
      g.poly([-5, hy - 4.8, 3.5, hy - 4.4, 4.5, hy - 2.2, -3.5, hy - 2]).fill({ color: pal.hi });
      // Feather plume
      g.poly([-4.5, hy - 5, -7.8, hy - 9.5, -3.5, hy - 7.5, -2.5, hy - 4.5])
        .fill({ color: pal.trim })
        .stroke({ color: OUTLINE, width: 0.9 });
      // Eyes
      g.rect(0.2, hy + 0.2, 1.8, 2.2).fill({ color: 0x0f172a });
      g.rect(3.8, hy + 0.2, 1.8, 2.2).fill({ color: 0x0f172a });
      g.rect(0.4, hy + 0.4, 1, 1).fill({ color: pal.eye });
      g.rect(4.0, hy + 0.4, 1, 1).fill({ color: pal.eye });
    } else if (classId === "mage") {
      // Tall pointed wizard hat with golden brim band
      g.poly([-10.5, hy - 1.2, 10.5, hy - 1.2, 6, hy - 4.2, -6, hy - 4.2])
        .fill({ color: pal.shadow })
        .stroke({ color: OUTLINE, width: 1.15 });
      const hatTipWave = Math.sin(this.time * 4) * 0.9;
      g.poly([-5.6, hy - 3.6, 5.2, hy - 3.6, 1.5 + hatTipWave, hy - 12.5, -4.5 + hatTipWave, hy - 8.5])
        .fill({ color: pal.base })
        .stroke({ color: OUTLINE, width: 1.2 });
      g.poly([-4.2, hy - 4, 0.8 + hatTipWave, hy - 11.2, -2.8 + hatTipWave, hy - 7.5])
        .fill({ color: pal.hi });
      // Golden rune band on hat
      g.rect(-5.4, hy - 4.2, 10.6, 1.8).fill({ color: pal.trim });
      // Glowing arcane eyes
      g.rect(0.2, hy + 0.4, 2, 2.2).fill({ color: pal.eye });
      g.rect(3.7, hy + 0.4, 2, 2.2).fill({ color: pal.eye });
    } else if (classId === "assassin") {
      // Shadow hood + crimson lower face mask + piercing neon eyes
      g.roundRect(-6.4, hy - 5, 12.8, 6.2, 2.5)
        .fill({ color: pal.shadow })
        .stroke({ color: OUTLINE, width: 1.2 });
      g.rect(-4.6, hy - 4.2, 6, 2.2).fill({ color: pal.hi, alpha: 0.7 });
      // Face mask
      g.roundRect(-6.0, hy + 1.4, 12.2, 5.2, 2)
        .fill({ color: pal.capeDark })
        .stroke({ color: OUTLINE, width: 1.1 });
      g.rect(-4.2, hy + 1.8, 8.6, 1.8).fill({ color: pal.capeMid });
      // Glowing crimson assassin eyes
      g.rect(0.2, hy - 0.3, 2.2, 1.6).fill({ color: pal.eye });
      g.rect(3.8, hy - 0.3, 2.2, 1.6).fill({ color: pal.eye });
      g.rect(0.6, hy - 0.1, 1, 1).fill({ color: 0xffffff });
      g.rect(4.2, hy - 0.1, 1, 1).fill({ color: 0xffffff });
    } else {
      // Summoner: Horned Golden Runic Diadem + Violet Mantle Hood
      g.roundRect(-6.2, hy - 4.6, 12.4, 5.6, 2.5)
        .fill({ color: pal.capeMid })
        .stroke({ color: OUTLINE, width: 1.2 });
      // Twin golden crown horns + glowing center rune gem
      g.poly([-5.6, hy - 3.6, -8.5, hy - 9.4, -3.2, hy - 5.2])
        .fill({ color: pal.trim })
        .stroke({ color: OUTLINE, width: 1.0 });
      g.poly([5.6, hy - 3.6, 8.5, hy - 9.4, 3.2, hy - 5.2])
        .fill({ color: pal.trim })
        .stroke({ color: OUTLINE, width: 1.0 });
      g.circle(0, hy - 4.6, 1.8).fill({ color: pal.eye });
      // Teal spirit eyes
      g.rect(0.2, hy + 0.5, 2, 2.2).fill({ color: pal.eye });
      g.rect(3.7, hy + 0.5, 2, 2.2).fill({ color: pal.eye });
    }
  }

  private drawWeaponAndEffects(
    state: HeroRigState,
    pal: RigPalette,
    isRunning: boolean,
    isAttacking: boolean,
    isCasting: boolean,
    isHurt: boolean
  ): void {
    const wg = this.weaponGfx;
    const tg = this.weaponTrailGfx;
    const eg = this.enhanceGfx;
    tg.clear();
    eg.clear();

    const wtype: WeaponType = state.weaponType ?? defaultWeaponForClass(state.classId);
    const rarityCol = state.weaponRarity ? RARITY_GLOW[state.weaponRarity] : 0xe2e8f0;
    const enh = state.weaponEnhance;

    // Articulated shoulder/hand anchor & swing animation per weapon category
    const swing = this.attackSwingPhase;
    const runSwing = isRunning ? Math.sin(this.time * 14) * 0.18 : Math.sin(this.time * 3.5) * 0.05;
    let pivotX = 6.5;
    let pivotY = -17.5;
    let rot = runSwing;

    const isMelee =
      wtype === "sword" ||
      wtype === "greatsword" ||
      wtype === "spear" ||
      wtype === "dagger" ||
      wtype === "twin_blades" ||
      wtype === "katana";
    const isFloatingBook = wtype === "grimoire" || wtype === "ancient_tome";
    const isBow = wtype === "longbow" || wtype === "crossbow" || wtype === "twin_bow";

    if (isFloatingBook) {
      pivotX = 11.5;
      pivotY = -21 + Math.sin(this.time * 5.2) * 2.5 + (isCasting || isAttacking ? -3.5 : 0);
      rot = Math.sin(this.time * 3.2) * 0.14;
    } else if (isHurt) {
      rot = -0.55;
      pivotX = 4.5;
    } else if (isCasting) {
      // Raise weapon high to channel energy!
      pivotY = -22;
      rot = -0.85 + Math.sin(this.time * 22) * 0.08;
    } else if (isAttacking) {
      if (wtype === "spear") {
        // Forward spear thrust!
        pivotX = 6.5 + Math.sin(swing * Math.PI) * 9.5;
        rot = 0.05;
      } else if (isMelee) {
        // Overhead wind-up -> rapid downward slash arc
        const arc = swing > 0.65 ? -1.35 : -1.35 + ((0.65 - swing) / 0.65) * 2.65;
        rot = arc;
      } else if (isBow) {
        pivotX = 8.0;
        rot = -0.06;
      } else {
        // Staff / Wand / Scepter / Bell channel forward
        pivotY = -19.5;
        rot = -0.45 + (1 - swing) * 0.7;
      }
    }

    this.weaponPivot.x = pivotX;
    this.weaponPivot.y = pivotY;
    this.weaponPivot.rotation = rot;

    // Blade length hint used for +7/+12/+15 glow & trail placement (cached across frames!)
    const weaponKey = `${state.classId}|${wtype}|${rarityCol}|${enh}|${isBow && isAttacking ? 1 : 0}`;
    if (weaponKey !== this.lastWeaponKey) {
      this.lastWeaponKey = weaponKey;
      wg.clear();
      let tipX = 0;
      let tipY = -14;

      // Draw exact WeaponType shape!
      switch (wtype) {
      case "sword": {
        // Knight Heater Shield on off-hand (drawn in body space via offset)
        if (state.classId === "knight") {
          wg.roundRect(-13.5, -2.5, 6.2, 8.8, 1.5)
            .fill({ color: pal.base })
            .stroke({ color: OUTLINE, width: 1.1 });
          wg.rect(-11.2, -1.5, 1.6, 6.5).fill({ color: pal.trim });
          wg.rect(-12.6, 1, 4.4, 1.6).fill({ color: pal.trim });
        }
        // Gleaming straight sword
        wg.rect(-1.4, -15.5, 3.2, 13.5)
          .fill({ color: 0xcbd5e1 })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.rect(-0.8, -15.2, 1.3, 12.8).fill({ color: 0xffffff });
        wg.poly([-1.4, -15.5, 0.2, -19.2, 1.8, -15.5])
          .fill({ color: 0xf8fafc })
          .stroke({ color: OUTLINE, width: 0.9 });
        wg.rect(-4.2, -2.6, 8.6, 2.4)
          .fill({ color: pal.trim })
          .stroke({ color: OUTLINE, width: 0.9 });
        wg.rect(-1.2, -0.2, 2.6, 4).fill({ color: 0x78350f }).stroke({ color: OUTLINE, width: 0.8 });
        tipX = 0.2;
        tipY = -18;
        break;
      }

      case "greatsword": {
        // Heavy broad greatsword with glowing rune fuller
        wg.poly([-2.6, -2.5, -3.2, -19.5, 0, -24, 3.2, -19.5, 2.6, -2.5])
          .fill({ color: 0x94a3b8 })
          .stroke({ color: OUTLINE, width: 1.2 });
        wg.poly([-1.5, -3.5, -1.8, -19, 0, -22.5, 0.6, -3.5]).fill({ color: 0xf1f5f9 });
        wg.rect(-0.5, -18, 1.2, 13).fill({ color: rarityCol, alpha: 0.9 });
        wg.rect(-5.5, -3, 11, 2.8)
          .fill({ color: pal.trim })
          .stroke({ color: OUTLINE, width: 1 });
        wg.rect(-1.4, -0.2, 2.8, 5).fill({ color: 0x451a03 }).stroke({ color: OUTLINE, width: 0.9 });
        tipX = 0;
        tipY = -22;
        break;
      }

      case "spear": {
        // Long horizontal/angled battle lance with crimson tassel
        wg.rect(-10, -1.3, 24, 2.6)
          .fill({ color: 0x78350f })
          .stroke({ color: OUTLINE, width: 1 });
        wg.poly([14, -3.2, 23, 0, 14, 3.2])
          .fill({ color: 0xe2e8f0 })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.poly([14.5, -1.8, 21.5, 0, 14.5, 0.4]).fill({ color: 0xffffff });
        // Crimson tassel under spearhead
        wg.poly([11.5, 1.5, 13.5, 5.5, 10, 4.8]).fill({ color: 0xef4444 });
        tipX = 21;
        tipY = 0;
        break;
      }

      case "longbow": {
        const pull = isAttacking ? 3.5 : 0;
        wg.moveTo(0, -12)
          .quadraticCurveTo(6.5, 0, 0, 12)
          .stroke({ color: OUTLINE, width: 4.2 });
        wg.moveTo(0, -12)
          .quadraticCurveTo(6.5, 0, 0, 12)
          .stroke({ color: 0xb45309, width: 2.4 });
        wg.moveTo(0, -11.5)
          .lineTo(-1.5 - pull, 0)
          .lineTo(0, 11.5)
          .stroke({ color: 0xe2e8f0, width: 1 });
        if (isAttacking || isCasting) {
          wg.moveTo(-1.5 - pull, 0)
            .lineTo(11 - pull * 0.3, 0)
            .stroke({ color: 0xfef08a, width: 1.8 });
          wg.poly([10, -2.5, 14.5, 0, 10, 2.5]).fill({ color: rarityCol });
        }
        tipX = 6;
        tipY = 0;
        break;
      }

      case "crossbow": {
        // Heavy mechanical crossbow
        wg.rect(-3, -2, 13, 3.8)
          .fill({ color: 0x78350f })
          .stroke({ color: OUTLINE, width: 1.1 });
        wg.moveTo(8, -8.5)
          .quadraticCurveTo(11.5, 0, 8, 8.5)
          .stroke({ color: 0x94a3b8, width: 2.6 });
        wg.moveTo(8, -8)
          .lineTo(2, 0)
          .lineTo(8, 8)
          .stroke({ color: 0xe2e8f0, width: 1 });
        wg.moveTo(2, 0).lineTo(14.5, 0).stroke({ color: rarityCol, width: 2 });
        tipX = 13;
        tipY = 0;
        break;
      }

      case "twin_bow": {
        // Dual sleek compact bows
        wg.moveTo(1, -9)
          .quadraticCurveTo(6.5, -1, 1, 7)
          .stroke({ color: 0x4ade80, width: 2.2 });
        wg.moveTo(1, -8.5).lineTo(-1, -1).lineTo(1, 6.5).stroke({ color: 0xf8fafc, width: 0.9 });
        // Second off-hand mini bow
        wg.moveTo(-8, -6)
          .quadraticCurveTo(-4, 0, -8, 6)
          .stroke({ color: 0x22c55e, width: 1.8 });
        tipX = 6;
        tipY = -1;
        break;
      }

      case "staff": {
        wg.rect(-1.4, -14, 2.8, 25)
          .fill({ color: 0x78350f })
          .stroke({ color: OUTLINE, width: 1.1 });
        // Ornate gold cradle + glowing crystal orb
        safeArc(wg, 0, -16, 4.4, 0.2, Math.PI - 0.2, { color: pal.trim, width: 1.8 }, { local: true });
        wg.circle(0, -17.5, 3.8)
          .fill({ color: rarityCol })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.circle(-1, -18.5, 1.5).fill({ color: 0xffffff });
        tipX = 0;
        tipY = -17.5;
        break;
      }

      case "wand": {
        wg.moveTo(-1, 3)
          .lineTo(3, -12)
          .stroke({ color: OUTLINE, width: 3.4 });
        wg.moveTo(-1, 3)
          .lineTo(3, -12)
          .stroke({ color: 0xd97706, width: 1.8 });
        wg.circle(3.4, -13.5, 2.8).fill({ color: rarityCol });
        wg.circle(3.4, -13.5, 1.2).fill({ color: 0xffffff });
        tipX = 3.4;
        tipY = -13.5;
        break;
      }

      case "grimoire":
      case "ancient_tome": {
        const coverCol = wtype === "grimoire" ? 0x581c87 : 0x0f766e;
        const pageGlow = wtype === "grimoire" ? 0x38bdf8 : 0x2dd4bf;
        // Floating open book pages
        wg.poly([-6.5, -4, 0, -2.2, 6.5, -4, 5.8, 4.2, 0, 5.4, -5.8, 4.2])
          .fill({ color: coverCol })
          .stroke({ color: OUTLINE, width: 1.1 });
        wg.poly([-5.2, -3, 0, -1.6, 5.2, -3, 4.8, 3.2, 0, 4.2, -4.8, 3.2])
          .fill({ color: 0xfef3c7 });
        // Glowing rune sigil rising off open pages
        wg.circle(0, -5.5, 2.8).stroke({ color: pageGlow, width: 1.3, alpha: 0.9 });
        wg.circle(0, -5.5, 1.2).fill({ color: 0xffffff });
        tipX = 0;
        tipY = -5.5;
        break;
      }

      case "dagger": {
        wg.poly([-1.2, -1.5, 0.5, -12.5, 2.2, -1.5])
          .fill({ color: 0xe879f9 })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.moveTo(0.2, -2).lineTo(0.5, -11.5).stroke({ color: 0xffffff, width: 1.0 });
        wg.rect(-2.8, -1.6, 6.2, 1.8).fill({ color: pal.trim });
        tipX = 0.5;
        tipY = -12;
        break;
      }

      case "twin_blades": {
        // Main hand curved shadow blade
        wg.poly([-1.2, -1, 1.8, -14.5, 3.4, -10.5, 1.6, -1])
          .fill({ color: 0xc084fc })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.moveTo(0.2, -2).lineTo(1.8, -13).stroke({ color: 0xffffff, width: 1.0 });
        // Off-hand crimson twin blade
        wg.poly([-11, 2, -16, -7, -13, -6, -9, 1.5])
          .fill({ color: 0xf43f5e })
          .stroke({ color: OUTLINE, width: 1.0 });
        tipX = 2;
        tipY = -13.5;
        break;
      }

      case "katana": {
        // Curved sleek katana with hamon sheen & crimson tsuba
        wg.moveTo(-1, -1.5)
          .quadraticCurveTo(3.5, -11, 0.5, -20.5)
          .stroke({ color: OUTLINE, width: 3.6 });
        wg.moveTo(-1, -1.5)
          .quadraticCurveTo(3.5, -11, 0.5, -20.5)
          .stroke({ color: 0xf1f5f9, width: 2.0 });
        wg.moveTo(0, -2.5)
          .quadraticCurveTo(3.8, -11, 0.8, -19.8)
          .stroke({ color: 0xf43f5e, width: 0.9, alpha: 0.85 });
        wg.rect(-3.4, -2, 6.4, 2).fill({ color: 0xdc2626 }).stroke({ color: OUTLINE, width: 0.8 });
        wg.rect(-1.2, 0, 2.2, 4.5).fill({ color: 0x18181b });
        tipX = 1;
        tipY = -20;
        break;
      }

      case "scepter": {
        wg.rect(-1.3, -12, 2.6, 22)
          .fill({ color: 0x4c1d95 })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.poly([-4, -13, 0, -20, 4, -13, 0, -10.5])
          .fill({ color: 0x2dd4bf })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.circle(0, -15, 1.6).fill({ color: 0xffffff });
        tipX = 0;
        tipY = -16;
        break;
      }

      case "spirit_bell": {
        wg.rect(-1.2, -10, 2.4, 15)
          .fill({ color: 0x78350f })
          .stroke({ color: OUTLINE, width: 1.0 });
        // Golden bell dome at top
        wg.poly([-4.5, -10, -2.5, -16, 2.5, -16, 4.5, -10])
          .fill({ color: 0xfacc15 })
          .stroke({ color: OUTLINE, width: 1.0 });
        wg.circle(0, -9.5, 1.5).fill({ color: 0x2dd4bf });
        tipX = 0;
        tipY = -13;
        break;
      }
      }
      this.cachedTipX = tipX;
      this.cachedTipY = tipY;
    }

    const tipX = this.cachedTipX;
    const tipY = this.cachedTipY;

    if (wtype === "spirit_bell" && !state.isDead) {
      const chime = (this.time * 2.5) % 1;
      eg.circle(0, -13, 5 + chime * 6).stroke({
        color: 0x5eead4,
        width: 1.2,
        alpha: (1 - chime) * 0.65,
      });
    }

    if (state.isDead || !state.weaponCompatible) return;

    // Layer 6A: Rarity Soft Glow around weapon
    if (
      state.weaponRarity === "rare" ||
      state.weaponRarity === "epic" ||
      state.weaponRarity === "legendary"
    ) {
      const pulse = 0.55 + 0.35 * Math.sin(this.time * 7);
      eg.circle(tipX * 0.65, tipY * 0.65, state.weaponRarity === "legendary" ? 8.5 : 6.5)
        .fill({ color: rarityCol, alpha: (state.weaponRarity === "legendary" ? 0.3 : 0.18) * pulse });
    }

    // Layer 6B: Enhancement Effects (+7 blade glint, +12 orbiting energy motes, +15 weapon trail!)
    if (enh >= 7) {
      const glintPhase = (this.time * 2.2) % 1;
      const gx = tipX * glintPhase;
      const gy = tipY * glintPhase;
      const enhCol = enh >= 15 ? 0xfef08a : enh >= 12 ? 0xfb923c : 0x7dd3fc;
      // Traveling gleam along the weapon blade/shaft
      eg.circle(gx, gy, enh >= 12 ? 3.2 : 2.3).fill({ color: 0xffffff, alpha: 0.92 });
      eg.circle(gx, gy, enh >= 12 ? 6.2 : 4.2).fill({ color: enhCol, alpha: 0.45 });

      // +12: Orbiting energy motes around weapon
      if (enh >= 12) {
        const motes = enh >= 15 ? 4 : 3;
        for (let i = 0; i < motes; i++) {
          const ang = this.time * (enh >= 15 ? 7.5 : 5.2) + (i * Math.PI * 2) / motes;
          const mx = tipX * 0.65 + Math.cos(ang) * 7.5;
          const my = tipY * 0.65 + Math.sin(ang) * 7.5;
          eg.rect(mx - 1.2, my - 1.2, 2.4, 2.4).fill({
            color: i % 2 === 0 ? 0xffffff : enhCol,
            alpha: 0.9,
          });
        }
      }

      // +15: Sweeping Luminous Weapon Trail when swinging or casting (safeArc prevents stray (0,0) line!)
      if (enh >= 15 && (isAttacking || isCasting)) {
        const trailLen = Math.hypot(tipX, tipY) || 16;
        safeArc(tg, 0, 0, trailLen + 2, -Math.PI * 0.85, -Math.PI * 0.12, { color: 0xf59e0b, width: 4.5, alpha: 0.45 }, { local: true });
        safeArc(tg, 0, 0, trailLen + 1, -Math.PI * 0.82, -Math.PI * 0.14, { color: 0xfef08a, width: 2.5, alpha: 0.58 }, { local: true });
        safeArc(tg, 0, 0, trailLen, -Math.PI * 0.78, -Math.PI * 0.16, { color: 0xffffff, width: 1.2, alpha: 0.62 }, { local: true });
      }
    }

    // Layer 6C: Weapon Passive Elemental Particles on Weapon Tip
    if (state.weaponPassive) {
      const pCol = PASSIVE_COLORS[state.weaponPassive];
      for (let i = 0; i < 2; i++) {
        const p = (this.time * 2.4 + i * 0.5) % 1;
        const px = tipX * 0.8 + Math.sin(this.time * 8 + i * 3.1) * 4.5;
        const py = tipY * 0.8 - p * 10;
        if (state.weaponPassive === "chain_lightning") {
          safePolyline(
            eg,
            [
              [tipX * 0.5, tipY * 0.5],
              [px, py],
              [tipX, tipY],
            ],
            { color: pCol, width: 1.2, alpha: 0.6 },
            { local: true }
          );
        } else {
          eg.beginPath().circle(px, py, 1.8).fill({ color: pCol, alpha: (1 - p) * 0.65 });
        }
      }
    }
  }
}
