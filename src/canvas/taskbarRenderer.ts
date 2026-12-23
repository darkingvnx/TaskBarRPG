import {
  AnimatedSprite,
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  TextureStyle,
} from "pixi.js";
import type {
  ClassId,
  CombatEvent,
  DroppedLoot,
  EnvironmentTheme,
  GameSnapshot,
  HeroAnimState,
  ItemRarity,
  MonsterInstance,
  SummonInstance,
} from "../types";
import { EnvironmentLayer } from "./environmentLayer";
import { ObjectPool } from "./objectPool";
import { loadSpriteBank, type SpriteBank } from "./spriteLoader";
import { VfxSystem } from "./vfxSystem";

interface FloatingTextNode {
  text: Text;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  popScale: number;
}

interface SlashVfxNode {
  gfx: Graphics;
  life: number;
  maxLife: number;
  isCrit: boolean;
}

interface MonsterVisual {
  container: Container;
  sprite: AnimatedSprite;
  flashOverlay: Graphics;
  hpBg: Graphics;
  hpFill: Graphics;
  bossCrown: Graphics;
  baseTint: number;
  scale: number;
  recoilX: number;
  squash: number;
  prevHp: number;
}

interface SummonVisual {
  container: Container;
  sprite: AnimatedSprite;
  lifeBg: Graphics;
  lifeFill: Graphics;
  kind: string;
}

interface LootVisual {
  container: Container;
  aura: Graphics;
  sprite: Sprite;
  baseY: number;
}

export interface RendererCallbacks {
  onHeroClick: (heroX: number) => void;
  onMonsterClick: (monsterUid: number) => void;
  onLootClick: (lootUid: number) => void;
  onInteractiveHoverChange: (hovering: boolean) => void;
}

const RARITY_HEX: Record<ItemRarity, number> = {
  common: 0xd4d4d8,
  uncommon: 0x4ade80,
  rare: 0x38bdf8,
  epic: 0xc084fc,
  legendary: 0xfacc15,
};

function parseTint(hex: string): number {
  const clean = hex.replace(/^#/, "");
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : 0xffffff;
}

export class TaskbarRenderer {
  private app!: Application;
  private sprites!: SpriteBank;
  private environmentLayer!: EnvironmentLayer;
  private vfxSystem!: VfxSystem;
  private callbacks: RendererCallbacks;
  private hostEl: HTMLElement;

  private worldLayer = new Container();
  private lootLayer = new Container();
  private summonLayer = new Container();
  private monsterLayer = new Container();
  private heroLayer = new Container();
  private textLayer = new Container();

  private heroContainer = new Container();
  private heroRageAura = new Graphics();
  private heroSprite!: AnimatedSprite;
  private heroHpBg = new Graphics();
  private heroHpFill = new Graphics();
  private heroClassId: ClassId = "knight";
  private heroAnim: HeroAnimState = "idle";
  private heroSquash = 0;

  private monsterVisuals = new Map<number, MonsterVisual>();
  private summonVisuals = new Map<number, SummonVisual>();
  private lootVisuals = new Map<number, LootVisual>();

  private textPool!: ObjectPool<FloatingTextNode>;
  private slashPool!: ObjectPool<SlashVfxNode>;

  private zoneEnvironmentMap = new Map<string, EnvironmentTheme>();
  private stageWidth = 1920;
  private stageHeight = 1080;
  private taskbarHeight = 48;
  private elapsedSec = 0;
  private activeHovers = 0;
  private lastSnapshot: GameSnapshot | null = null;
  private isRenderingEnabled = true;

  constructor(hostEl: HTMLElement, callbacks: RendererCallbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;
  }

  setZoneEnvironments(entries: { id: string; environment: EnvironmentTheme }[]): void {
    this.zoneEnvironmentMap.clear();
    for (const e of entries) {
      this.zoneEnvironmentMap.set(e.id, e.environment);
    }
  }

  async init(width: number, height: number, taskbarHeight: number): Promise<void> {
    TextureStyle.defaultOptions.scaleMode = "nearest";

    this.stageWidth = Math.max(320, Math.round(width));
    this.stageHeight = Math.max(200, Math.round(height));
    this.taskbarHeight = Math.max(36, Math.round(taskbarHeight));

    this.app = new Application();
    await this.app.init({
      width: this.stageWidth,
      height: this.stageHeight,
      backgroundAlpha: 0,
      antialias: false,
      preference: "webgl",
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      roundPixels: true,
      powerPreference: "low-power",
    });

    this.app.ticker.maxFPS = 30;
    this.hostEl.innerHTML = "";
    this.hostEl.appendChild(this.app.canvas);

    this.sprites = await loadSpriteBank();
    this.environmentLayer = new EnvironmentLayer(
      this.stageWidth,
      this.stageHeight,
      this.taskbarHeight
    );
    this.vfxSystem = new VfxSystem(this.stageWidth, this.stageHeight, this.taskbarHeight);

    this.worldLayer.addChild(
      this.environmentLayer.container,
      this.lootLayer,
      this.summonLayer,
      this.monsterLayer,
      this.heroLayer,
      this.vfxSystem.container,
      this.textLayer
    );
    this.app.stage.addChild(this.worldLayer);

    this.setupHero();
    this.setupPools();

    this.app.ticker.add((ticker) => {
      const dt = Math.min(ticker.deltaMS / 1000, 0.1);
      this.elapsedSec += dt;
      const hx = this.lastSnapshot?.player.x ?? this.heroContainer.x;
      this.environmentLayer.update(dt, hx);
      this.vfxSystem.update(dt);
      this.updateVisualAnimations(dt);
    });
  }

  private get groundY(): number {
    return this.stageHeight - 1;
  }

  private setupHero(): void {
    this.heroSprite = new AnimatedSprite(this.sprites.heroes.knight.idle);
    this.heroSprite.anchor.set(0.5, 1);
    this.heroSprite.scale.set(0.88);
    this.heroSprite.animationSpeed = 0.18;
    this.heroSprite.play();

    this.heroContainer.eventMode = "static";
    this.heroContainer.cursor = "pointer";
    this.heroContainer.on("pointerover", () => this.adjustHover(1));
    this.heroContainer.on("pointerout", () => this.adjustHover(-1));
    this.heroContainer.on("pointerdown", () => {
      const hx = this.lastSnapshot?.player.x ?? this.heroContainer.x;
      this.callbacks.onHeroClick(hx);
    });

    this.heroHpBg.rect(-17, -58, 34, 4).fill({ color: 0x090b12, alpha: 0.9 });
    this.heroContainer.addChild(
      this.heroRageAura,
      this.heroSprite,
      this.heroHpBg,
      this.heroHpFill
    );
    this.heroContainer.y = this.groundY;
    this.heroLayer.addChild(this.heroContainer);
  }

  private setupPools(): void {
    const baseStyle = new TextStyle({
      fontFamily: "Consolas, monospace",
      fontSize: 12,
      fontWeight: "bold",
      fill: 0xffffff,
      stroke: { color: 0x07090f, width: 3.5 },
    });

    this.textPool = new ObjectPool<FloatingTextNode>(
      24,
      64,
      () => {
        const text = new Text({ text: "", style: baseStyle.clone() });
        text.anchor.set(0.5, 1);
        text.visible = false;
        this.textLayer.addChild(text);
        return { text, vx: 0, vy: 0, life: 0, maxLife: 0.85, popScale: 1 };
      },
      (node) => {
        node.text.visible = false;
        node.text.alpha = 1;
        node.text.scale.set(1);
        node.life = 0;
      }
    );

    this.slashPool = new ObjectPool<SlashVfxNode>(
      12,
      28,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "add";
        gfx.visible = false;
        this.textLayer.addChild(gfx);
        return { gfx, life: 0, maxLife: 0.22, isCrit: false };
      },
      (node) => {
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.gfx.scale.set(1);
        node.life = 0;
      }
    );
  }

  private adjustHover(delta: number): void {
    const prev = this.activeHovers > 0;
    this.activeHovers = Math.max(0, this.activeHovers + delta);
    const now = this.activeHovers > 0;
    if (prev !== now) {
      this.callbacks.onInteractiveHoverChange(now);
    }
  }

  resize(width: number, height: number, taskbarHeight: number): void {
    const nextW = Math.max(320, Math.round(width));
    const nextH = Math.max(200, Math.round(height));
    const nextTb = Math.max(36, Math.round(taskbarHeight));
    if (nextW === this.stageWidth && nextH === this.stageHeight && nextTb === this.taskbarHeight) {
      return;
    }
    this.stageWidth = nextW;
    this.stageHeight = nextH;
    this.taskbarHeight = nextTb;
    this.app.renderer.resize(nextW, nextH);
    this.environmentLayer.resize(nextW, nextH, nextTb);
    this.vfxSystem.resize(nextW, nextH, nextTb);

    const gy = this.groundY;
    this.heroContainer.y = gy;
    for (const mv of this.monsterVisuals.values()) mv.container.y = gy;
    for (const sv of this.summonVisuals.values()) sv.container.y = gy;
    for (const lv of this.lootVisuals.values()) {
      lv.baseY = gy - 4;
      lv.container.y = lv.baseY;
    }
  }

  setRenderingActive(active: boolean): void {
    if (this.isRenderingEnabled === active) return;
    this.isRenderingEnabled = active;
    if (active) {
      this.app.ticker.start();
    } else {
      this.app.ticker.stop();
    }
  }

  applySnapshot(snapshot: GameSnapshot): void {
    this.lastSnapshot = snapshot;

    // 0. Sync Parallax Environment & Full-Screen VFX Settings
    const theme = this.zoneEnvironmentMap.get(snapshot.active_zone_id) ?? "forest";
    this.environmentLayer.setTheme(theme);
    this.environmentLayer.setSettings(snapshot.environment.visible, snapshot.environment.opacity);
    this.vfxSystem.setSettings(
      snapshot.vfx_settings.fullscreen_enabled,
      snapshot.vfx_settings.vfx_opacity
    );

    // 1. Update Hero (64x64 3-tone shaded class sprites)
    const hero = snapshot.player;
    this.heroContainer.x = Math.round(hero.x);
    this.heroContainer.y = this.groundY;
    this.heroSprite.tint = snapshot.hero_hit_flash_ms > 0 ? 0xff9494 : 0xffffff;

    if (this.heroClassId !== hero.class_id || this.heroAnim !== hero.anim_state) {
      if (hero.anim_state === "attack") {
        this.heroSquash = 1;
      }
      this.heroClassId = hero.class_id;
      this.heroAnim = hero.anim_state;
      const classSet = this.sprites.heroes[hero.class_id] ?? this.sprites.heroes.knight;
      const frames = classSet[hero.anim_state] ?? classSet.idle;
      this.heroSprite.textures = frames;
      this.heroSprite.animationSpeed =
        hero.anim_state === "attack" ? 0.4 : hero.anim_state === "run" ? 0.25 : 0.14;
      this.heroSprite.gotoAndPlay(0);
    }

    const hpRatio = Math.max(
      0,
      Math.min(1, hero.current_hp / Math.max(1, snapshot.derived_stats.max_hp))
    );
    this.heroHpFill.clear();
    this.heroHpFill
      .rect(-16, -57, Math.round(32 * hpRatio), 2)
      .fill({ color: hpRatio > 0.35 ? 0x22c55e : 0xef4444 });

    // Glowing gold Rage aura at 100%
    this.heroRageAura.clear();
    if (hero.rage >= 99.5) {
      const pulse = 0.26 + 0.18 * Math.sin(this.elapsedSec * 9);
      this.heroRageAura.blendMode = "add";
      this.heroRageAura.ellipse(0, -24, 22, 26).fill({ color: 0xfacc15, alpha: pulse });
    }

    // 2. Sync Summons, Monsters, Loots
    this.syncSummons(snapshot.summons);
    this.syncMonsters(snapshot.monsters);
    this.syncLoots(snapshot.loots);

    // 3. Process Combat & Full-Screen VFX Events
    for (const ev of snapshot.events) {
      this.handleCombatEvent(ev);
    }
  }

  private syncSummons(summons: SummonInstance[]): void {
    const alive = new Set<number>();
    const gy = this.groundY;

    for (const s of summons) {
      alive.add(s.uid);
      let visual = this.summonVisuals.get(s.uid);
      if (!visual) {
        const container = new Container();
        const frames = this.sprites.summons[s.kind] ?? this.sprites.summons.wolf;
        const sprite = new AnimatedSprite(frames);
        sprite.anchor.set(0.5, 1);
        sprite.animationSpeed = 0.22;
        sprite.play();
        const lifeBg = new Graphics();
        const lifeFill = new Graphics();
        container.addChild(sprite, lifeBg, lifeFill);
        this.summonLayer.addChild(container);
        visual = { container, sprite, lifeBg, lifeFill, kind: s.kind };
        this.summonVisuals.set(s.uid, visual);
      }

      const scale = s.kind === "golem" ? 0.92 : 0.72;
      visual.container.x = Math.round(s.x);
      visual.container.y = gy;
      visual.sprite.scale.set(s.facing === "right" ? scale : -scale, scale);

      const lifeRatio = Math.max(0, Math.min(1, s.remaining_life_ms / Math.max(1, s.max_life_ms)));
      const barY = s.kind === "golem" ? -56 : -44;
      visual.lifeBg.clear().rect(-12, barY, 24, 3).fill({ color: 0x090b12, alpha: 0.8 });
      visual.lifeFill
        .clear()
        .rect(-11, barY + 1, Math.round(22 * lifeRatio), 1)
        .fill({ color: 0x2dd4bf });
    }

    for (const [uid, visual] of this.summonVisuals.entries()) {
      if (!alive.has(uid)) {
        this.summonLayer.removeChild(visual.container);
        visual.container.destroy({ children: true });
        this.summonVisuals.delete(uid);
      }
    }
  }

  private syncMonsters(monsters: MonsterInstance[]): void {
    const aliveUids = new Set<number>();
    const gy = this.groundY;
    const heroX = this.lastSnapshot?.player.x ?? 0;

    for (const m of monsters) {
      aliveUids.add(m.uid);
      let visual = this.monsterVisuals.get(m.uid);
      if (!visual) {
        visual = this.createMonsterVisual(m);
        this.monsterVisuals.set(m.uid, visual);
        this.monsterLayer.addChild(visual.container);
      }

      // Trigger snappy recoil & squash whenever HP drops
      if (m.hp < visual.prevHp) {
        visual.recoilX = m.x >= heroX ? 8 : -8;
        visual.squash = 1;
      }
      visual.prevHp = m.hp;

      visual.container.x = Math.round(m.x + visual.recoilX);
      visual.container.y = gy;

      // Crisp 80ms pure white hit flash overlay + tint
      visual.flashOverlay.clear();
      if (m.hit_flash_ms > 0) {
        visual.sprite.tint = 0xffffff;
        visual.flashOverlay
          .ellipse(0, -24 * m.scale, 18 * m.scale, 20 * m.scale)
          .fill({ color: 0xffffff, alpha: 0.65 });
      } else {
        visual.sprite.tint = visual.baseTint;
      }

      const hpRatio = Math.max(0, Math.min(1, m.hp / Math.max(1, m.max_hp)));
      const barY = Math.round(-56 * m.scale);
      visual.hpBg.clear().rect(-15, barY, 30, 4).fill({ color: 0x090b12, alpha: 0.88 });
      visual.hpFill
        .clear()
        .rect(-14, barY + 1, Math.round(28 * hpRatio), 2)
        .fill({ color: m.is_boss ? 0xfacc15 : 0xef4444 });
    }

    for (const [uid, visual] of this.monsterVisuals.entries()) {
      if (!aliveUids.has(uid)) {
        this.monsterLayer.removeChild(visual.container);
        visual.container.destroy({ children: true });
        this.monsterVisuals.delete(uid);
      }
    }
  }

  private createMonsterVisual(m: MonsterInstance): MonsterVisual {
    const container = new Container();
    const frames = this.sprites.monsters[m.sprite_key] ?? this.sprites.monsters.slime;
    const sprite = new AnimatedSprite(frames);
    sprite.anchor.set(0.5, 1);
    sprite.animationSpeed = m.sprite_key === "slime" ? 0.16 : 0.2;
    sprite.play();

    const baseTint = parseTint(m.tint);
    sprite.tint = baseTint;

    const flashOverlay = new Graphics();
    flashOverlay.blendMode = "add";

    const hpBg = new Graphics();
    const hpFill = new Graphics();
    const bossCrown = new Graphics();
    if (m.is_boss) {
      const cy = Math.round(-62 * m.scale);
      bossCrown
        .rect(-6, cy, 12, 3)
        .rect(-6, cy - 3, 2, 3)
        .rect(-1, cy - 4, 2, 4)
        .rect(4, cy - 3, 2, 3)
        .fill({ color: 0xfacc15 });
    }

    container.eventMode = "static";
    container.cursor = "crosshair";
    container.on("pointerover", () => this.adjustHover(1));
    container.on("pointerout", () => this.adjustHover(-1));
    container.on("pointerdown", () => {
      this.callbacks.onMonsterClick(m.uid);
    });

    container.addChild(sprite, flashOverlay, hpBg, hpFill, bossCrown);
    return {
      container,
      sprite,
      flashOverlay,
      hpBg,
      hpFill,
      bossCrown,
      baseTint,
      scale: m.scale,
      recoilX: 0,
      squash: 0,
      prevHp: m.hp,
    };
  }

  private syncLoots(loots: DroppedLoot[]): void {
    const activeUids = new Set<number>();
    const gy = this.groundY;

    for (const loot of loots) {
      activeUids.add(loot.uid);
      let visual = this.lootVisuals.get(loot.uid);
      if (!visual) {
        visual = this.createLootVisual(loot);
        this.lootVisuals.set(loot.uid, visual);
        this.lootLayer.addChild(visual.container);
      }
      visual.container.x = Math.round(loot.x);
      visual.baseY = gy - 4;

      const remaining = loot.auto_pickup_ms - loot.age_ms;
      visual.container.alpha =
        remaining < 1000 ? 0.65 + 0.35 * Math.sin(this.elapsedSec * 20) : 1;
    }

    for (const [uid, visual] of this.lootVisuals.entries()) {
      if (!activeUids.has(uid)) {
        this.lootLayer.removeChild(visual.container);
        visual.container.destroy({ children: true });
        this.lootVisuals.delete(uid);
      }
    }
  }

  private createLootVisual(loot: DroppedLoot): LootVisual {
    const container = new Container();
    const aura = new Graphics();
    aura.blendMode = "add";
    const rarityColor = RARITY_HEX[loot.rarity] ?? 0xfacc15;
    aura.circle(0, -10, 11).fill({ color: rarityColor, alpha: 0.3 });

    const tex = this.sprites.items[loot.sprite_key] ?? this.sprites.items.coin;
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5, 1);
    sprite.scale.set(0.8);
    sprite.tint = parseTint(loot.tint);

    container.eventMode = "static";
    container.cursor = "pointer";
    container.on("pointerover", () => this.adjustHover(1));
    container.on("pointerout", () => this.adjustHover(-1));
    container.on("pointerdown", () => {
      this.callbacks.onLootClick(loot.uid);
    });

    container.addChild(aura, sprite);
    const baseY = this.groundY - 4;
    container.y = baseY;
    return { container, aura, sprite, baseY };
  }

  private handleCombatEvent(ev: CombatEvent): void {
    // Open sky above the Taskbar -> damage numbers & skill callouts float cleanly without clipping!
    const yBase = this.groundY - 52;

    if (ev.type === "damage") {
      if (!ev.is_player_hit) {
        this.spawnSlashVfx(ev.x, this.groundY - 24, ev.is_crit || ev.from_click);
        this.vfxSystem.spawnHitSparks(ev.x, this.groundY - 24, ev.is_crit || ev.from_click);
      }
      const label = ev.is_crit ? `${ev.amount}!` : `${ev.amount}`;
      const color = ev.is_player_hit
        ? 0xf87171
        : ev.from_click || ev.is_crit
          ? 0xf59e0b
          : 0xffffff;
      this.spawnFloatingText(ev.x, yBase, label, color, ev.is_crit ? 17 : 12, ev.is_crit ? 1.35 : 1.0);
    } else if (ev.type === "skill_cast") {
      this.vfxSystem.spawnSkill(ev.vfx_type, ev.caster_x, ev.target_x, ev.is_ultimate);
      if (ev.label) {
        this.spawnFloatingText(
          ev.caster_x,
          yBase - (ev.is_ultimate ? 22 : 12),
          ev.is_ultimate ? `★ ${ev.label.toUpperCase()} ★` : ev.label,
          ev.is_ultimate ? 0xfde047 : 0x7dd3fc,
          ev.is_ultimate ? 14 : 10,
          ev.is_ultimate ? 1.25 : 1.0
        );
      }
    } else if (ev.type === "loot_picked_up") {
      const color = RARITY_HEX[ev.rarity] ?? 0xfacc15;
      this.spawnFloatingText(ev.x, yBase - 4, ev.label, color, 11, 1.0);
    } else if (ev.type === "level_up") {
      this.spawnFloatingText(ev.x, yBase - 18, `LEVEL UP! LV.${ev.new_level}`, 0x38bdf8, 15, 1.3);
    } else if (ev.type === "hero_respawned") {
      this.spawnFloatingText(ev.x, yBase - 10, "HỒI SINH!", 0x4ade80, 13, 1.15);
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    message: string,
    color: number,
    fontSize: number,
    popScale: number
  ): void {
    const node = this.textPool.acquire();
    node.text.text = message;
    node.text.style.fill = color;
    node.text.style.fontSize = fontSize;
    node.text.x = Math.round(x + (Math.random() - 0.5) * 18);
    node.text.y = Math.round(y);
    node.text.alpha = 1;
    node.text.scale.set(popScale);
    node.text.visible = true;
    node.vx = (Math.random() - 0.5) * 20;
    node.vy = -52 - Math.random() * 14;
    node.life = 0;
    node.maxLife = 0.88;
    node.popScale = popScale;
  }

  private spawnSlashVfx(x: number, y: number, isCrit: boolean): void {
    const node = this.slashPool.acquire();
    node.gfx.clear();
    const glow = isCrit ? 0xf59e0b : 0x7dd3fc;
    const radius = isCrit ? 19 : 13;
    node.gfx
      .arc(0, 0, radius, -Math.PI * 0.72, Math.PI * 0.35)
      .stroke({ color: glow, width: isCrit ? 5 : 3.5, alpha: 0.85 });
    node.gfx
      .arc(0, 0, radius, -Math.PI * 0.72, Math.PI * 0.35)
      .stroke({ color: 0xffffff, width: 2 });
    if (isCrit) {
      node.gfx
        .moveTo(-13, -13)
        .lineTo(13, 13)
        .moveTo(13, -13)
        .lineTo(-13, 13)
        .stroke({ color: 0xfef08a, width: 2.5 });
    }
    node.gfx.x = Math.round(x);
    node.gfx.y = Math.round(y);
    node.gfx.rotation = (Math.random() - 0.5) * 0.5;
    node.gfx.visible = true;
    node.isCrit = isCrit;
    node.life = 0;
    node.maxLife = isCrit ? 0.24 : 0.16;
  }

  private updateVisualAnimations(dt: number): void {
    // 1. Hero smooth breathing + attack squash & stretch
    if (this.lastSnapshot) {
      this.heroSquash = Math.max(0, this.heroSquash - dt * 5.5);
      const breath = this.heroAnim === "idle" ? Math.sin(this.elapsedSec * 4.2) * 0.028 : 0;
      const sx = 0.88 * (1 + this.heroSquash * 0.16);
      const sy = 0.88 * (1 - this.heroSquash * 0.12 + breath);
      const facing = this.lastSnapshot.player.facing === "right" ? 1 : -1;
      this.heroSprite.scale.set(facing * sx, sy);
    }

    // 2. Monster recoil spring-back & hit squash/stretch
    const monstersByUid = new Map<number, MonsterInstance>();
    if (this.lastSnapshot) {
      for (const m of this.lastSnapshot.monsters) monstersByUid.set(m.uid, m);
    }
    for (const [uid, mv] of this.monsterVisuals.entries()) {
      mv.recoilX *= Math.pow(0.001, dt);
      if (Math.abs(mv.recoilX) < 0.2) mv.recoilX = 0;
      mv.squash = Math.max(0, mv.squash - dt * 6.5);

      const m = monstersByUid.get(uid);
      if (m) {
        const base = 0.8 * m.scale;
        const idleBreath = Math.sin(this.elapsedSec * 4.5 + uid) * 0.025;
        const sx = base * (1 + mv.squash * 0.18);
        const sy = base * (1 - mv.squash * 0.15 + idleBreath);
        mv.sprite.scale.set((m.facing === "right" ? 1 : -1) * sx, sy);
        mv.container.x = Math.round(m.x + mv.recoilX);
      }
    }

    // 3. Loot bobbing
    let idx = 0;
    for (const lv of this.lootVisuals.values()) {
      lv.container.y = Math.round(lv.baseY + Math.sin(this.elapsedSec * 5 + idx) * 2.5);
      idx += 1;
    }

    // 4. Pooled unclipped floating combat texts
    this.textPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = node.life / node.maxLife;
      node.text.x += node.vx * dt;
      node.text.y += node.vy * dt;
      node.vy += 48 * dt;
      const s = 1 + (node.popScale - 1) * Math.max(0, 1 - t * 3.5);
      node.text.scale.set(s);
      node.text.alpha = t > 0.58 ? Math.max(0, 1 - (t - 0.58) / 0.42) : 1;
      return true;
    });

    // 5. Pooled additive hit slash arcs
    this.slashPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = node.life / node.maxLife;
      const s = 0.8 + t * (node.isCrit ? 0.65 : 0.35);
      node.gfx.scale.set(s);
      node.gfx.alpha = 1 - t;
      return true;
    });
  }
}
