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
  CombatEvent,
  DroppedLoot,
  GameSnapshot,
  HeroAnimState,
  ItemRarity,
  MonsterInstance,
} from "../types";
import { ObjectPool } from "./objectPool";
import { loadSpriteBank, type SpriteBank } from "./spriteLoader";

interface FloatingTextNode {
  text: Text;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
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
  hpBg: Graphics;
  hpFill: Graphics;
  bossCrown: Graphics;
  baseTint: number;
  scale: number;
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
  private callbacks: RendererCallbacks;
  private hostEl: HTMLElement;

  private worldLayer = new Container();
  private lootLayer = new Container();
  private monsterLayer = new Container();
  private heroLayer = new Container();
  private vfxLayer = new Container();

  private heroContainer = new Container();
  private heroSprite!: AnimatedSprite;
  private heroHpBg = new Graphics();
  private heroHpFill = new Graphics();
  private heroAnim: HeroAnimState = "idle";

  private monsterVisuals = new Map<number, MonsterVisual>();
  private lootVisuals = new Map<number, LootVisual>();

  private textPool!: ObjectPool<FloatingTextNode>;
  private slashPool!: ObjectPool<SlashVfxNode>;

  private stageWidth = 1280;
  private stageHeight = 48;
  private elapsedSec = 0;
  private activeHovers = 0;
  private lastSnapshot: GameSnapshot | null = null;
  private isRenderingEnabled = true;

  constructor(hostEl: HTMLElement, callbacks: RendererCallbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;
  }

  async init(width: number, taskbarHeight: number): Promise<void> {
    TextureStyle.defaultOptions.scaleMode = "nearest";

    this.stageWidth = Math.max(320, Math.round(width));
    this.stageHeight = Math.max(36, Math.round(taskbarHeight));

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

    // Lock default framerate to 30 FPS for ultra-low background CPU/GPU footprint
    this.app.ticker.maxFPS = 30;
    this.hostEl.innerHTML = "";
    this.hostEl.appendChild(this.app.canvas);

    this.sprites = await loadSpriteBank();

    this.worldLayer.addChild(this.lootLayer, this.monsterLayer, this.heroLayer, this.vfxLayer);
    this.app.stage.addChild(this.worldLayer);

    this.setupHero();
    this.setupPools();

    this.app.ticker.add((ticker) => {
      const dt = Math.min(ticker.deltaMS / 1000, 0.1);
      this.elapsedSec += dt;
      this.updateVisualAnimations(dt);
    });
  }

  private setupHero(): void {
    this.heroSprite = new AnimatedSprite(this.sprites.hero.idle);
    this.heroSprite.anchor.set(0.5, 1);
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

    this.heroHpBg.rect(-14, -37, 28, 4).fill({ color: 0x0f172a, alpha: 0.85 });
    this.heroContainer.addChild(this.heroSprite, this.heroHpBg, this.heroHpFill);
    this.heroContainer.y = this.stageHeight - 2;
    this.heroLayer.addChild(this.heroContainer);
  }

  private setupPools(): void {
    const baseStyle = new TextStyle({
      fontFamily: "Consolas, monospace",
      fontSize: 11,
      fontWeight: "bold",
      fill: 0xffffff,
      stroke: { color: 0x090b12, width: 3 },
    });

    this.textPool = new ObjectPool<FloatingTextNode>(
      20,
      48,
      () => {
        const text = new Text({ text: "", style: baseStyle.clone() });
        text.anchor.set(0.5, 1);
        text.visible = false;
        this.vfxLayer.addChild(text);
        return { text, vx: 0, vy: 0, life: 0, maxLife: 0.7 };
      },
      (node) => {
        node.text.visible = false;
        node.text.alpha = 1;
        node.text.scale.set(1);
        node.life = 0;
      }
    );

    this.slashPool = new ObjectPool<SlashVfxNode>(
      10,
      28,
      () => {
        const gfx = new Graphics();
        gfx.visible = false;
        this.vfxLayer.addChild(gfx);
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

  resize(width: number, taskbarHeight: number): void {
    const nextW = Math.max(320, Math.round(width));
    const nextH = Math.max(36, Math.round(taskbarHeight));
    if (nextW === this.stageWidth && nextH === this.stageHeight) {
      return;
    }
    this.stageWidth = nextW;
    this.stageHeight = nextH;
    this.hostEl.style.height = `${nextH}px`;
    this.app.renderer.resize(nextW, nextH);
    this.heroContainer.y = nextH - 2;

    for (const mv of this.monsterVisuals.values()) {
      mv.container.y = nextH - 2;
    }
    for (const lv of this.lootVisuals.values()) {
      lv.baseY = nextH - 4;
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

    // 1. Update Hero
    const hero = snapshot.player;
    this.heroContainer.x = Math.round(hero.x);
    this.heroContainer.y = this.stageHeight - 2;
    this.heroSprite.scale.x = hero.facing === "right" ? 1 : -1;
    this.heroSprite.tint = snapshot.hero_hit_flash_ms > 0 ? 0xff7b7b : 0xffffff;

    if (this.heroAnim !== hero.anim_state) {
      this.heroAnim = hero.anim_state;
      const frames = this.sprites.hero[hero.anim_state] ?? this.sprites.hero.idle;
      this.heroSprite.textures = frames;
      this.heroSprite.animationSpeed =
        hero.anim_state === "attack" ? 0.36 : hero.anim_state === "run" ? 0.24 : 0.14;
      this.heroSprite.gotoAndPlay(0);
    }

    const hpRatio = Math.max(0, Math.min(1, hero.current_hp / Math.max(1, snapshot.derived_stats.max_hp)));
    this.heroHpFill.clear();
    this.heroHpFill
      .rect(-13, -36, Math.round(26 * hpRatio), 2)
      .fill({ color: hpRatio > 0.35 ? 0x22c55e : 0xef4444 });

    // 2. Sync Monsters
    this.syncMonsters(snapshot.monsters);

    // 3. Sync Dropped Loots
    this.syncLoots(snapshot.loots);

    // 4. Spawn Pooled Combat Events
    for (const ev of snapshot.events) {
      this.handleCombatEvent(ev);
    }
  }

  private syncMonsters(monsters: MonsterInstance[]): void {
    const aliveUids = new Set<number>();

    for (const m of monsters) {
      aliveUids.add(m.uid);
      let visual = this.monsterVisuals.get(m.uid);
      if (!visual) {
        visual = this.createMonsterVisual(m);
        this.monsterVisuals.set(m.uid, visual);
        this.monsterLayer.addChild(visual.container);
      }

      visual.container.x = Math.round(m.x);
      visual.container.y = this.stageHeight - 2;
      visual.sprite.scale.x = (m.facing === "right" ? 1 : -1) * m.scale;
      visual.sprite.scale.y = m.scale;
      visual.sprite.tint = m.hit_flash_ms > 0 ? 0xffffff : visual.baseTint;
      visual.sprite.alpha = m.hit_flash_ms > 0 ? 0.85 : 1;

      const hpRatio = Math.max(0, Math.min(1, m.hp / Math.max(1, m.max_hp)));
      const barY = Math.round(-34 * m.scale);
      visual.hpBg.clear().rect(-12, barY, 24, 4).fill({ color: 0x0f172a, alpha: 0.85 });
      visual.hpFill
        .clear()
        .rect(-11, barY + 1, Math.round(22 * hpRatio), 2)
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

    const hpBg = new Graphics();
    const hpFill = new Graphics();
    const bossCrown = new Graphics();
    if (m.is_boss) {
      const cy = Math.round(-39 * m.scale);
      bossCrown
        .rect(-5, cy, 10, 3)
        .rect(-5, cy - 2, 2, 2)
        .rect(-1, cy - 3, 2, 3)
        .rect(3, cy - 2, 2, 2)
        .fill({ color: 0xfacc15 });
    }

    container.eventMode = "static";
    container.cursor = "crosshair";
    container.on("pointerover", () => this.adjustHover(1));
    container.on("pointerout", () => this.adjustHover(-1));
    container.on("pointerdown", () => {
      this.callbacks.onMonsterClick(m.uid);
    });

    container.addChild(sprite, hpBg, hpFill, bossCrown);
    return { container, sprite, hpBg, hpFill, bossCrown, baseTint, scale: m.scale };
  }

  private syncLoots(loots: DroppedLoot[]): void {
    const activeUids = new Set<number>();

    for (const loot of loots) {
      activeUids.add(loot.uid);
      let visual = this.lootVisuals.get(loot.uid);
      if (!visual) {
        visual = this.createLootVisual(loot);
        this.lootVisuals.set(loot.uid, visual);
        this.lootLayer.addChild(visual.container);
      }
      visual.container.x = Math.round(loot.x);
      visual.baseY = this.stageHeight - 4;

      // Subtle blink when close to 5s auto-pickup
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
    const rarityColor = RARITY_HEX[loot.rarity] ?? 0xfacc15;
    aura.circle(0, -10, 10).fill({ color: rarityColor, alpha: 0.25 });

    const tex = this.sprites.items[loot.sprite_key] ?? this.sprites.items.coin;
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5, 1);
    sprite.scale.set(0.75);
    sprite.tint = parseTint(loot.tint);

    container.eventMode = "static";
    container.cursor = "pointer";
    container.on("pointerover", () => this.adjustHover(1));
    container.on("pointerout", () => this.adjustHover(-1));
    container.on("pointerdown", () => {
      this.callbacks.onLootClick(loot.uid);
    });

    container.addChild(aura, sprite);
    const baseY = this.stageHeight - 4;
    container.y = baseY;
    return { container, aura, sprite, baseY };
  }

  private handleCombatEvent(ev: CombatEvent): void {
    const yBase = this.stageHeight - 24;

    if (ev.type === "damage") {
      if (!ev.is_player_hit) {
        this.spawnSlashVfx(ev.x, this.stageHeight - 16, ev.is_crit || ev.from_click);
      }
      const label = ev.is_crit ? `${ev.amount}!` : `${ev.amount}`;
      const color = ev.is_player_hit
        ? 0xf87171
        : ev.from_click
          ? 0xfacc15
          : ev.is_crit
            ? 0xfb923c
            : 0xffffff;
      this.spawnFloatingText(ev.x, yBase, label, color, ev.is_crit ? 14 : 11);
    } else if (ev.type === "loot_picked_up") {
      const color = RARITY_HEX[ev.rarity] ?? 0xfacc15;
      this.spawnFloatingText(ev.x, yBase - 4, ev.label, color, 10);
    } else if (ev.type === "level_up") {
      this.spawnFloatingText(ev.x, yBase - 8, `LEVEL UP! LV.${ev.new_level}`, 0x38bdf8, 13);
    } else if (ev.type === "hero_respawned") {
      this.spawnFloatingText(ev.x, yBase - 6, "HỒI SINH!", 0x4ade80, 12);
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    message: string,
    color: number,
    fontSize: number
  ): void {
    const node = this.textPool.acquire();
    node.text.text = message;
    node.text.style.fill = color;
    node.text.style.fontSize = fontSize;
    node.text.x = Math.round(x + (Math.random() - 0.5) * 14);
    node.text.y = Math.round(y);
    node.text.alpha = 1;
    node.text.visible = true;
    node.vx = (Math.random() - 0.5) * 16;
    node.vy = -34 - Math.random() * 10;
    node.life = 0;
    node.maxLife = 0.72;
  }

  private spawnSlashVfx(x: number, y: number, isCrit: boolean): void {
    const node = this.slashPool.acquire();
    node.gfx.clear();
    const color = isCrit ? 0xfacc15 : 0xe0f2fe;
    const radius = isCrit ? 15 : 10;
    node.gfx
      .arc(0, 0, radius, -Math.PI * 0.7, Math.PI * 0.35)
      .stroke({ color, width: isCrit ? 3 : 2 });
    if (isCrit) {
      node.gfx
        .moveTo(-10, -10)
        .lineTo(10, 10)
        .moveTo(10, -10)
        .lineTo(-10, 10)
        .stroke({ color: 0xfef08a, width: 2 });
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
    // Gentle vertical bobbing for dropped loot on the taskbar
    let idx = 0;
    for (const lv of this.lootVisuals.values()) {
      lv.container.y = Math.round(lv.baseY + Math.sin(this.elapsedSec * 5 + idx) * 2.5);
      idx += 1;
    }

    // Update pooled floating combat numbers
    this.textPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = node.life / node.maxLife;
      node.text.x += node.vx * dt;
      node.text.y += node.vy * dt;
      node.vy += 40 * dt;
      node.text.alpha = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;
      return true;
    });

    // Update pooled slash effects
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
