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

interface SkillVfxNode {
  gfx: Graphics;
  vfxType: string;
  startX: number;
  endX: number;
  baseY: number;
  life: number;
  maxLife: number;
  isUltimate: boolean;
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
  private callbacks: RendererCallbacks;
  private hostEl: HTMLElement;

  private worldLayer = new Container();
  private lootLayer = new Container();
  private summonLayer = new Container();
  private monsterLayer = new Container();
  private heroLayer = new Container();
  private vfxLayer = new Container();

  private heroContainer = new Container();
  private heroRageAura = new Graphics();
  private heroSprite!: AnimatedSprite;
  private heroHpBg = new Graphics();
  private heroHpFill = new Graphics();
  private heroClassId: ClassId = "knight";
  private heroAnim: HeroAnimState = "idle";

  private monsterVisuals = new Map<number, MonsterVisual>();
  private summonVisuals = new Map<number, SummonVisual>();
  private lootVisuals = new Map<number, LootVisual>();

  private textPool!: ObjectPool<FloatingTextNode>;
  private slashPool!: ObjectPool<SlashVfxNode>;
  private skillVfxPool!: ObjectPool<SkillVfxNode>;

  private zoneEnvironmentMap = new Map<string, EnvironmentTheme>();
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

  setZoneEnvironments(entries: { id: string; environment: EnvironmentTheme }[]): void {
    this.zoneEnvironmentMap.clear();
    for (const e of entries) {
      this.zoneEnvironmentMap.set(e.id, e.environment);
    }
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

    this.app.ticker.maxFPS = 30;
    this.hostEl.innerHTML = "";
    this.hostEl.appendChild(this.app.canvas);

    this.sprites = await loadSpriteBank();
    this.environmentLayer = new EnvironmentLayer(this.stageWidth, this.stageHeight);

    this.worldLayer.addChild(
      this.environmentLayer.container,
      this.lootLayer,
      this.summonLayer,
      this.monsterLayer,
      this.heroLayer,
      this.vfxLayer
    );
    this.app.stage.addChild(this.worldLayer);

    this.setupHero();
    this.setupPools();

    this.app.ticker.add((ticker) => {
      const dt = Math.min(ticker.deltaMS / 1000, 0.1);
      this.elapsedSec += dt;
      const hx = this.lastSnapshot?.player.x ?? this.heroContainer.x;
      this.environmentLayer.update(dt, hx);
      this.updateVisualAnimations(dt);
    });
  }

  private setupHero(): void {
    this.heroSprite = new AnimatedSprite(this.sprites.heroes.knight.idle);
    this.heroSprite.anchor.set(0.5, 1);
    this.heroSprite.scale.set(0.92);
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

    this.heroHpBg.rect(-15, -44, 30, 4).fill({ color: 0x0f172a, alpha: 0.85 });
    this.heroContainer.addChild(
      this.heroRageAura,
      this.heroSprite,
      this.heroHpBg,
      this.heroHpFill
    );
    this.heroContainer.y = this.stageHeight - 1;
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
      22,
      56,
      () => {
        const text = new Text({ text: "", style: baseStyle.clone() });
        text.anchor.set(0.5, 1);
        text.visible = false;
        this.vfxLayer.addChild(text);
        return { text, vx: 0, vy: 0, life: 0, maxLife: 0.72 };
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

    this.skillVfxPool = new ObjectPool<SkillVfxNode>(
      14,
      36,
      () => {
        const gfx = new Graphics();
        gfx.visible = false;
        this.vfxLayer.addChild(gfx);
        return {
          gfx,
          vfxType: "slash_wave",
          startX: 0,
          endX: 0,
          baseY: 28,
          life: 0,
          maxLife: 0.35,
          isUltimate: false,
        };
      },
      (node) => {
        node.gfx.clear();
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.gfx.scale.set(1);
        node.gfx.rotation = 0;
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
    this.environmentLayer.resize(nextW, nextH);
    this.heroContainer.y = nextH - 1;

    for (const mv of this.monsterVisuals.values()) {
      mv.container.y = nextH - 1;
    }
    for (const sv of this.summonVisuals.values()) {
      sv.container.y = nextH - 1;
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

    // 0. Sync Parallax Environment Theme & Opacity
    const theme = this.zoneEnvironmentMap.get(snapshot.active_zone_id) ?? "forest";
    this.environmentLayer.setTheme(theme);
    this.environmentLayer.setSettings(
      snapshot.environment.visible,
      snapshot.environment.opacity
    );

    // 1. Update Hero (including live 5-class sprite switching)
    const hero = snapshot.player;
    this.heroContainer.x = Math.round(hero.x);
    this.heroContainer.y = this.stageHeight - 1;
    const scaleX = hero.facing === "right" ? 0.92 : -0.92;
    this.heroSprite.scale.set(scaleX, 0.92);
    this.heroSprite.tint = snapshot.hero_hit_flash_ms > 0 ? 0xff7b7b : 0xffffff;

    if (this.heroClassId !== hero.class_id || this.heroAnim !== hero.anim_state) {
      this.heroClassId = hero.class_id;
      this.heroAnim = hero.anim_state;
      const classSet = this.sprites.heroes[hero.class_id] ?? this.sprites.heroes.knight;
      const frames = classSet[hero.anim_state] ?? classSet.idle;
      this.heroSprite.textures = frames;
      this.heroSprite.animationSpeed =
        hero.anim_state === "attack" ? 0.38 : hero.anim_state === "run" ? 0.24 : 0.14;
      this.heroSprite.gotoAndPlay(0);
    }

    const hpRatio = Math.max(
      0,
      Math.min(1, hero.current_hp / Math.max(1, snapshot.derived_stats.max_hp))
    );
    this.heroHpFill.clear();
    this.heroHpFill
      .rect(-14, -43, Math.round(28 * hpRatio), 2)
      .fill({ color: hpRatio > 0.35 ? 0x22c55e : 0xef4444 });

    // Glowing gold aura when Rage is 100%
    this.heroRageAura.clear();
    if (hero.rage >= 99.5) {
      const pulse = 0.28 + 0.22 * Math.sin(this.elapsedSec * 9);
      this.heroRageAura.ellipse(0, -18, 17, 20).fill({ color: 0xfacc15, alpha: pulse });
    }

    // 2. Sync Summoner Minions
    this.syncSummons(snapshot.summons);

    // 3. Sync Monsters
    this.syncMonsters(snapshot.monsters);

    // 4. Sync Dropped Loots
    this.syncLoots(snapshot.loots);

    // 5. Spawn Pooled Combat & Skill VFX Events
    for (const ev of snapshot.events) {
      this.handleCombatEvent(ev);
    }
  }

  private syncSummons(summons: SummonInstance[]): void {
    const alive = new Set<number>();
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

      const scale = s.kind === "golem" ? 0.85 : 0.72;
      visual.container.x = Math.round(s.x);
      visual.container.y = this.stageHeight - 1;
      visual.sprite.scale.set(s.facing === "right" ? scale : -scale, scale);

      const lifeRatio = Math.max(0, Math.min(1, s.remaining_life_ms / Math.max(1, s.max_life_ms)));
      const barY = s.kind === "golem" ? -39 : -33;
      visual.lifeBg.clear().rect(-10, barY, 20, 3).fill({ color: 0x0f172a, alpha: 0.75 });
      visual.lifeFill
        .clear()
        .rect(-9, barY + 1, Math.round(18 * lifeRatio), 1)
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

    for (const m of monsters) {
      aliveUids.add(m.uid);
      let visual = this.monsterVisuals.get(m.uid);
      if (!visual) {
        visual = this.createMonsterVisual(m);
        this.monsterVisuals.set(m.uid, visual);
        this.monsterLayer.addChild(visual.container);
      }

      const drawScale = 0.82 * m.scale;
      visual.container.x = Math.round(m.x);
      visual.container.y = this.stageHeight - 1;
      visual.sprite.scale.x = (m.facing === "right" ? 1 : -1) * drawScale;
      visual.sprite.scale.y = drawScale;
      visual.sprite.tint = m.hit_flash_ms > 0 ? 0xffffff : visual.baseTint;
      visual.sprite.alpha = m.hit_flash_ms > 0 ? 0.85 : 1;

      const hpRatio = Math.max(0, Math.min(1, m.hp / Math.max(1, m.max_hp)));
      const barY = Math.round(-38 * m.scale);
      visual.hpBg.clear().rect(-13, barY, 26, 4).fill({ color: 0x0f172a, alpha: 0.85 });
      visual.hpFill
        .clear()
        .rect(-12, barY + 1, Math.round(24 * hpRatio), 2)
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
      const cy = Math.round(-43 * m.scale);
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
    const yBase = this.stageHeight - 26;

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
    } else if (ev.type === "skill_cast") {
      this.spawnSkillVfx(ev.vfx_type, ev.caster_x, ev.target_x, ev.is_ultimate);
      if (ev.label) {
        this.spawnFloatingText(
          ev.caster_x,
          yBase - (ev.is_ultimate ? 10 : 4),
          ev.is_ultimate ? `★ ${ev.label.toUpperCase()} ★` : ev.label,
          ev.is_ultimate ? 0xfacc15 : 0x7dd3fc,
          ev.is_ultimate ? 12 : 9
        );
      }
    } else if (ev.type === "loot_picked_up") {
      const color = RARITY_HEX[ev.rarity] ?? 0xfacc15;
      this.spawnFloatingText(ev.x, yBase - 4, ev.label, color, 10);
    } else if (ev.type === "level_up") {
      this.spawnFloatingText(ev.x, yBase - 8, `LEVEL UP! LV.${ev.new_level}`, 0x38bdf8, 13);
    } else if (ev.type === "hero_respawned") {
      this.spawnFloatingText(ev.x, yBase - 6, "HỒI SINH!", 0x4ade80, 12);
    }
  }

  private spawnSkillVfx(
    vfxType: string,
    casterX: number,
    targetX: number,
    isUltimate: boolean
  ): void {
    const node = this.skillVfxPool.acquire();
    node.vfxType = vfxType;
    node.startX = casterX;
    node.endX = targetX;
    node.baseY = this.stageHeight - 20;
    node.life = 0;
    node.isUltimate = isUltimate;
    node.maxLife = isUltimate ? 0.65 : 0.36;
    node.gfx.visible = true;
    node.gfx.alpha = 1;
  }

  private renderSkillVfx(node: SkillVfxNode): void {
    const t = Math.min(1, node.life / node.maxLife);
    const g = node.gfx;
    g.clear();

    const dir = node.endX >= node.startX ? 1 : -1;
    const curX = node.startX + (node.endX - node.startX) * Math.min(1, t * 1.45);
    const y = node.baseY;

    switch (node.vfxType) {
      case "arrow_pierce":
      case "arrow_multi":
      case "ice_arrow":
      case "wind_arrow": {
        const color =
          node.vfxType === "ice_arrow"
            ? 0x7dd3fc
            : node.vfxType === "wind_arrow"
              ? 0x86efac
              : 0xfef08a;
        const count = node.vfxType === "arrow_multi" ? 3 : 1;
        for (let i = 0; i < count; i++) {
          const ox = curX - dir * i * 12;
          const oy = y + (i - Math.floor(count / 2)) * 5;
          g.moveTo(ox - dir * 16, oy)
            .lineTo(ox + dir * 4, oy)
            .stroke({ color, width: 2 });
          g.rect(ox + dir * 3, oy - 2, 4, 4).fill({ color: 0xffffff });
        }
        g.alpha = 1 - t * 0.6;
        break;
      }

      case "ult_arrow_rain": {
        // Diagonal volley of glowing arrows across the taskbar
        const baseSpan = 160;
        for (let i = -4; i <= 4; i++) {
          const ax = node.endX + i * 24 + (1 - t) * -18;
          const ay = -6 + t * (this.stageHeight + 10) - ((i * 7) % 12);
          g.moveTo(ax - 8, ay - 12)
            .lineTo(ax + 4, ay + 4)
            .stroke({ color: 0x4ade80, width: 2 });
          g.rect(ax + 2, ay + 2, 3, 3).fill({ color: 0xfef08a });
        }
        g.circle(node.startX, y + 6, 10 + t * 24).stroke({ color: 0x4ade80, width: 2, alpha: 1 - t });
        g.rect(node.endX - baseSpan / 2, this.stageHeight - 4, baseSpan, 3).fill({
          color: 0x86efac,
          alpha: (1 - t) * 0.5,
        });
        break;
      }

      case "fireball":
      case "ult_meteor": {
        const isMeteor = node.vfxType === "ult_meteor";
        if (t < 0.52) {
          const p = t / 0.52;
          const fx = isMeteor ? node.endX - 48 * (1 - p) : node.startX + (node.endX - node.startX) * p;
          const fy = isMeteor ? -8 + (y + 12) * p : y - Math.sin(p * Math.PI) * 8;
          const r = isMeteor ? 13 : 7;
          g.circle(fx, fy, r + 4).fill({ color: 0xf97316, alpha: 0.45 });
          g.circle(fx, fy, r).fill({ color: 0xfacc15 });
          g.circle(fx, fy, r * 0.5).fill({ color: 0xffffff });
        } else {
          // Fiery explosion burst at impact
          const e = (t - 0.52) / 0.48;
          const maxR = isMeteor ? 56 : 26;
          g.circle(node.endX, y + 2, maxR * e).fill({ color: 0xea580c, alpha: (1 - e) * 0.55 });
          g.circle(node.endX, y + 2, maxR * 0.65 * e).stroke({
            color: 0xfef08a,
            width: isMeteor ? 4 : 2,
            alpha: 1 - e,
          });
        }
        break;
      }

      case "lightning": {
        // Jagged electric lightning bolt from top of Taskbar straight down onto target
        const lx = node.endX;
        g.moveTo(lx - 4, 0)
          .lineTo(lx + 6, 12)
          .lineTo(lx - 5, 24)
          .lineTo(lx + 4, 34)
          .lineTo(lx, this.stageHeight - 2)
          .stroke({ color: 0x38bdf8, width: 5, alpha: 1 - t });
        g.moveTo(lx - 4, 0)
          .lineTo(lx + 6, 12)
          .lineTo(lx - 5, 24)
          .lineTo(lx + 4, 34)
          .lineTo(lx, this.stageHeight - 2)
          .stroke({ color: 0xffffff, width: 2, alpha: 1 - t });
        g.circle(lx, this.stageHeight - 6, 8 + t * 18).stroke({
          color: 0x7dd3fc,
          width: 2,
          alpha: 1 - t,
        });
        break;
      }

      case "frost_nova":
      case "holy_aura":
      case "whirlwind":
      case "shield_bash": {
        const color =
          node.vfxType === "frost_nova"
            ? 0x7dd3fc
            : node.vfxType === "holy_aura"
              ? 0xfef08a
              : node.vfxType === "whirlwind"
                ? 0xfb923c
                : 0x60a5fa;
        const cx =
          node.vfxType === "whirlwind" || node.vfxType === "holy_aura"
            ? node.startX
            : node.endX;
        const r = 10 + t * 38;
        g.ellipse(cx, y + 6, r, r * 0.45).stroke({ color, width: 3, alpha: 1 - t });
        g.ellipse(cx, y + 6, r * 0.65, r * 0.3).fill({ color, alpha: (1 - t) * 0.25 });
        break;
      }

      case "shadow_clone":
      case "ult_phantom":
      case "dagger_fan":
      case "venom_slash": {
        const isUlt = node.vfxType === "ult_phantom";
        const color = node.vfxType === "venom_slash" ? 0x4ade80 : 0xc084fc;
        // Translucent shadow clones + crimson/violet X-slashes
        const clones = isUlt ? 3 : 2;
        for (let i = 0; i < clones; i++) {
          const sx = node.endX + (i - 1) * 22 * dir;
          g.rect(sx - 6, y - 10, 12, 24).fill({ color: 0x581c87, alpha: (1 - t) * 0.55 });
          g.moveTo(sx - 14, y - 10)
            .lineTo(sx + 14, y + 12)
            .moveTo(sx + 14, y - 10)
            .lineTo(sx - 14, y + 12)
            .stroke({ color, width: isUlt ? 3 : 2, alpha: 1 - t });
        }
        break;
      }

      case "summon_circle":
      case "ult_summon": {
        const isUlt = node.vfxType === "ult_summon";
        const r = (isUlt ? 36 : 20) * (0.6 + t * 0.6);
        g.ellipse(node.startX, this.stageHeight - 5, r, 6).stroke({
          color: 0x2dd4bf,
          width: isUlt ? 3 : 2,
          alpha: 1 - t,
        });
        g.rect(node.startX - r * 0.4, 2, r * 0.8, this.stageHeight - 6).fill({
          color: 0x5eead4,
          alpha: (1 - t) * 0.28,
        });
        break;
      }

      case "ult_judgment": {
        // Giant golden holy sword beam descending from sky
        const gx = node.endX;
        const w = 16 + t * 24;
        g.rect(gx - w / 2, 0, w, this.stageHeight).fill({ color: 0xfacc15, alpha: (1 - t) * 0.55 });
        g.rect(gx - 5, 0, 10, this.stageHeight).fill({ color: 0xffffff, alpha: 1 - t });
        g.ellipse(gx, this.stageHeight - 5, 18 + t * 54, 7).stroke({
          color: 0xfef08a,
          width: 3,
          alpha: 1 - t,
        });
        break;
      }

      default: {
        // Slash wave / Arcane bolt / Soul bolt
        const color =
          node.vfxType === "soul_bolt"
            ? 0x2dd4bf
            : node.vfxType === "arcane_bolt"
              ? 0x60a5fa
              : 0xfacc15;
        g.arc(curX, y, 12, -Math.PI * 0.6, Math.PI * 0.6).stroke({
          color,
          width: 3,
          alpha: 1 - t * 0.7,
        });
        g.circle(curX, y, 5).fill({ color: 0xffffff, alpha: 1 - t * 0.7 });
        break;
      }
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
    node.maxLife = 0.74;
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
    let idx = 0;
    for (const lv of this.lootVisuals.values()) {
      lv.container.y = Math.round(lv.baseY + Math.sin(this.elapsedSec * 5 + idx) * 2.5);
      idx += 1;
    }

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

    this.slashPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = node.life / node.maxLife;
      const s = 0.8 + t * (node.isCrit ? 0.65 : 0.35);
      node.gfx.scale.set(s);
      node.gfx.alpha = 1 - t;
      return true;
    });

    this.skillVfxPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      this.renderSkillVfx(node);
      return true;
    });
  }
}
