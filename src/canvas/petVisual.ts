import { Container, Graphics } from "pixi.js";
import type { Facing } from "../types";

const OUTLINE = 0x090b12;

export interface PetRenderState {
  petId: string;
  stage: number; // 1 = Baby/Egg, 2 = Adult, 3 = Ancient
  facing: Facing;
  x: number;
  groundY: number;
}

/**
 * Compact pixel-vector Companion Pet Renderer (v7.0):
 * Draws 4 distinct species (`fire_dragon`, `lucky_cat`, `snow_owl`, `void_sprite`)
 * across 3 visual Evolution Stages while remaining crisp inside the 110px Taskbar strip.
 */
export class PetVisual {
  public readonly container = new Container();
  private auraGfx = new Graphics();
  private bodyGfx = new Graphics();
  private time = 0;

  constructor() {
    this.container.addChild(this.auraGfx, this.bodyGfx);
    this.container.visible = false;
  }

  hide(): void {
    this.container.visible = false;
  }

  update(dt: number, state: PetRenderState): void {
    this.time += dt;
    this.container.visible = true;
    const hover =
      state.petId === "lucky_cat"
        ? Math.abs(Math.sin(this.time * 6.5)) * -2.2
        : Math.sin(this.time * 5.2) * 2.6 - 5.5;
    this.container.x = Math.round(state.x);
    this.container.y = Math.round(state.groundY + hover);
    const dir = state.facing === "right" ? 1 : -1;
    this.bodyGfx.scale.set(dir, 1);

    const g = this.bodyGfx;
    g.clear();
    const aura = this.auraGfx;
    aura.clear();

    const stage = Math.max(1, Math.min(3, state.stage));
    const flap = Math.sin(this.time * 11) * 2.2;

    // Ground shadow
    aura.ellipse(0, -hover - 1, 7 + stage * 1.5, 2.0).fill({ color: 0x05070d, alpha: 0.36 });

    // Stage 3 Ancient radiant halo ring
    if (stage >= 3) {
      const col =
        state.petId === "fire_dragon"
          ? 0xf97316
          : state.petId === "lucky_cat"
            ? 0xfacc15
            : state.petId === "snow_owl"
              ? 0x38bdf8
              : 0xc084fc;
      const pulse = 0.32 + 0.16 * Math.sin(this.time * 6);
      aura
        .beginPath()
        .circle(0, -9, 11.5)
        .stroke({ color: col, width: 1.3, alpha: pulse });
    }

    if (state.petId === "fire_dragon") {
      this.drawFireDragon(g, stage, flap);
    } else if (state.petId === "lucky_cat") {
      this.drawLuckyCat(g, stage);
    } else if (state.petId === "snow_owl") {
      this.drawSnowOwl(g, stage, flap);
    } else {
      this.drawVoidSprite(g, stage, flap);
    }
  }

  private drawFireDragon(g: Graphics, stage: number, flap: number): void {
    if (stage === 1) {
      // Stage 1: Glowing ember dragon egg with crack & little horns
      g.ellipse(0, -7, 5.5, 7)
        .fill({ color: 0xea580c })
        .stroke({ color: OUTLINE, width: 1.2 });
      g.ellipse(-1.5, -9, 2.2, 3.2).fill({ color: 0xfdba74, alpha: 0.7 });
      g.beginPath()
        .poly([-2, -6, 0, -8, 2, -5])
        .stroke({ color: 0xfef08a, width: 1.2 });
      return;
    }
    const sc = stage === 3 ? 1.18 : 1.0;
    // Wings
    g.beginPath()
      .poly([-2 * sc, -9 * sc, -10 * sc, (-15 + flap) * sc, -8 * sc, (-6 + flap * 0.5) * sc])
      .fill({ color: stage === 3 ? 0xfacc15 : 0xf97316, alpha: 0.9 })
      .stroke({ color: OUTLINE, width: 1.0 });
    // Body & snout
    g.roundRect(-5 * sc, -11 * sc, 10 * sc, 8 * sc, 3)
      .fill({ color: 0xea580c })
      .stroke({ color: OUTLINE, width: 1.2 });
    g.rect(3 * sc, -12 * sc, 5 * sc, 5 * sc)
      .fill({ color: 0xf97316 })
      .stroke({ color: OUTLINE, width: 1.1 });
    // Eye & belly
    g.rect(5 * sc, -11 * sc, 1.8, 1.8).fill({ color: 0xfef08a });
    g.rect(-2 * sc, -6 * sc, 5 * sc, 2.5 * sc).fill({ color: 0xfde047 });
    // Stage 3 Ancient Crown & Flame Tail
    if (stage === 3) {
      g.beginPath()
        .poly([3, -15, 5, -19, 7, -15, 9, -18, 9, -14, 3, -14])
        .fill({ color: 0xfacc15 });
      g.circle(-8, -5 + Math.sin(this.time * 12) * 1.5, 2.6).fill({ color: 0xfef08a, alpha: 0.9 });
    }
  }

  private drawLuckyCat(g: Graphics, stage: number): void {
    const sc = stage === 3 ? 1.16 : stage === 2 ? 1.02 : 0.85;
    const pawWave = Math.sin(this.time * 7) * 2.0;
    // Body
    g.roundRect(-5.5 * sc, -12 * sc, 11 * sc, 11 * sc, 4)
      .fill({ color: stage === 3 ? 0xfef08a : 0xfef9c3 })
      .stroke({ color: OUTLINE, width: 1.2 });
    // Ears
    g.beginPath()
      .poly([-5 * sc, -11 * sc, -4 * sc, -16 * sc, -1 * sc, -12 * sc])
      .fill({ color: 0xfef9c3 })
      .stroke({ color: OUTLINE, width: 1.0 });
    g.beginPath()
      .poly([1 * sc, -12 * sc, 4 * sc, -16 * sc, 5 * sc, -11 * sc])
      .fill({ color: 0xfef9c3 })
      .stroke({ color: OUTLINE, width: 1.0 });
    // Red collar & golden coin charm
    g.rect(-5 * sc, -6 * sc, 10 * sc, 2.2 * sc).fill({ color: 0xe11d48 });
    g.circle(0, -4.5 * sc, 2.2 * sc)
      .fill({ color: 0xfacc15 })
      .stroke({ color: OUTLINE, width: 0.9 });
    // Eyes
    g.rect(-3 * sc, -9.5 * sc, 1.8, 1.8).fill({ color: OUTLINE });
    g.rect(1.5 * sc, -9.5 * sc, 1.8, 1.8).fill({ color: OUTLINE });
    // Waving lucky paw
    g.roundRect(4.5 * sc, (-11 + pawWave) * sc, 3 * sc, 5 * sc, 1.5)
      .fill({ color: 0xfef9c3 })
      .stroke({ color: OUTLINE, width: 1.0 });
    if (stage === 3) {
      g.circle(0, -17.5, 2.4).fill({ color: 0xfacc15, alpha: 0.95 });
    }
  }

  private drawSnowOwl(g: Graphics, stage: number, flap: number): void {
    if (stage === 1) {
      g.ellipse(0, -7, 5, 6.5)
        .fill({ color: 0xbae6fd })
        .stroke({ color: OUTLINE, width: 1.2 });
      g.circle(0, -8, 2.2).fill({ color: 0x38bdf8, alpha: 0.7 });
      return;
    }
    const sc = stage === 3 ? 1.18 : 1.0;
    // Spread owl wings
    g.beginPath()
      .poly([-4 * sc, -9 * sc, -12 * sc, (-13 + flap) * sc, -9 * sc, (-5 + flap * 0.4) * sc])
      .fill({ color: 0xe0f2fe })
      .stroke({ color: OUTLINE, width: 1.0 });
    g.beginPath()
      .poly([4 * sc, -9 * sc, 11 * sc, (-13 - flap * 0.7) * sc, 8 * sc, (-5 - flap * 0.3) * sc])
      .fill({ color: 0xbae6fd })
      .stroke({ color: OUTLINE, width: 1.0 });
    // Round snowy body
    g.ellipse(0, -9 * sc, 5.5 * sc, 6.5 * sc)
      .fill({ color: 0xf0f9ff })
      .stroke({ color: OUTLINE, width: 1.2 });
    // Glowing frost eyes & beak
    g.circle(-2 * sc, -11 * sc, 1.6).fill({ color: 0x38bdf8 });
    g.circle(2.2 * sc, -11 * sc, 1.6).fill({ color: 0x38bdf8 });
    g.beginPath()
      .poly([-1, -9 * sc, 1, -9 * sc, 0, -7 * sc])
      .fill({ color: 0xfbbf24 });
    if (stage === 3) {
      g.beginPath()
        .poly([-4, -15, 0, -20, 4, -15])
        .fill({ color: 0x38bdf8, alpha: 0.9 })
        .stroke({ color: 0xffffff, width: 0.8 });
    }
  }

  private drawVoidSprite(g: Graphics, stage: number, flap: number): void {
    const sc = stage === 3 ? 1.22 : stage === 2 ? 1.0 : 0.78;
    // Core orb
    g.circle(0, -9 * sc, 5.5 * sc)
      .fill({ color: 0x6b21a8 })
      .stroke({ color: 0xe879f9, width: 1.3 });
    g.circle(0, -9 * sc, 3.0 * sc).fill({ color: 0xd8b4fe });
    // Glowing void eyes
    g.rect(-2.5 * sc, -10 * sc, 1.8, 1.8).fill({ color: 0x38bdf8 });
    g.rect(1.2 * sc, -10 * sc, 1.8, 1.8).fill({ color: 0x38bdf8 });

    if (stage >= 2) {
      // Astral energy wisp wings
      g.beginPath()
        .poly([-5 * sc, -9 * sc, -12 * sc, (-14 + flap) * sc, -9 * sc, (-5 + flap * 0.5) * sc])
        .fill({ color: 0xa855f7, alpha: 0.75 });
      g.beginPath()
        .poly([5 * sc, -9 * sc, 11 * sc, (-14 - flap * 0.6) * sc, 8 * sc, (-5 - flap * 0.4) * sc])
        .fill({ color: 0xc084fc, alpha: 0.75 });
    }
    if (stage === 3) {
      // Orbiting mini void crystal
      const ang = this.time * 4.5;
      g.circle(Math.cos(ang) * 10, -9 + Math.sin(ang) * 4, 2.0).fill({ color: 0x38bdf8 });
      g.circle(Math.cos(ang + Math.PI) * 10, -9 + Math.sin(ang + Math.PI) * 4, 2.0).fill({
        color: 0xf472b6,
      });
    }
  }
}
