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
  EliteTrait,
  EnvironmentTheme,
  GameCatalog,
  GameSnapshot,
  GroundTrap,
  HeroAnimState,
  HitRect,
  ItemDef,
  ItemRarity,
  MonsterInstance,
  PetDef,
  SummonInstance,
} from "../types";
import { ArticulatedHeroRig } from "./articulatedHero";
import { EnvironmentLayer } from "./environmentLayer";
import { ObjectPool } from "./objectPool";
import { PetVisual } from "./petVisual";
import { safeArc, safeLine, safePolyline } from "./safeGraphics";
import { loadSpriteBank, type SpriteBank } from "./spriteLoader";
import { petLevelToStage, spriteManager, UI_ICON_INDEX } from "./spriteManager";
import type { Animated4x3Set } from "./assetManifest";
import { VfxSystem } from "./vfxSystem";
import { formatCompactNumber } from "../ui/popupConstants";

interface CoopPeerVisual {
  container: Container;
  rig: ArticulatedHeroRig;
  hpBg: Graphics;
  hpFill: Graphics;
  nameText: Text;
  titleText: Text;
  prevX: number;
}

interface FloatingTextNode {
  text: Text;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  popScale: number;
  isCrit: boolean;
}

interface SlashVfxNode {
  gfx: Graphics;
  life: number;
  maxLife: number;
  isCrit: boolean;
}

interface MonsterVisual {
  container: Container;
  eliteAura: Graphics;
  elementAura: Graphics;
  sprite: AnimatedSprite;
  flashOverlay: Graphics;
  hpBg: Graphics;
  hpFill: Graphics;
  shieldFill: Graphics;
  bossCrown: Graphics;
  subLabel: Text;
  baseTint: number;
  scale: number;
  usesPixelSheet: boolean;
  animSet: Animated4x3Set | null;
  animRow: "idle" | "run" | "attack";
  defId: string;
  spriteKey: string;
  isBoss: boolean;
  targetHeightPx: number;
  yOffset: number;
  recoilX: number;
  squash: number;
  prevHp: number;
  prevX: number;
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
  beam: Graphics;
  aura: Graphics;
  sprite: Sprite;
  rarity: ItemRarity;
  baseY: number;
  seed: number;
}

export interface RendererCallbacks {
  onHeroClick: (heroX: number) => void;
  onMonsterClick: (monsterUid: number) => void;
  onLootClick: (lootUid: number) => void;
  onPortalClick?: () => void;
  onTogglePanel?: () => void;
}

const RARITY_HEX: Record<ItemRarity, number> = {
  common: 0xd4d4d8,
  uncommon: 0x4ade80,
  rare: 0x38bdf8,
  epic: 0xc084fc,
  legendary: 0xfacc15,
  mythic: 0xdc2626,
};

const ADV_CLASS_VISUALS: Record<string, { name: string; aura: string }> = {
  paladin: { name: "Thánh Kỵ Sĩ", aura: "#facc15" },
  berserker: { name: "Huyết Chiến Sĩ", aura: "#ef4444" },
  sniper: { name: "Thần Tiễn Thủ", aura: "#38bdf8" },
  shadow_hunter: { name: "Thợ Săn Bóng Đêm", aura: "#10b981" },
  archmage: { name: "Đại Pháp Sư", aura: "#60a5fa" },
  necromancer: { name: "Hắc Pháp Sư", aura: "#a855f7" },
  phantom_blade: { name: "Ảnh Đế", aura: "#e879f9" },
  venom_lord: { name: "Độc Sát Vương", aura: "#4ade80" },
  ancient_overlord: { name: "Chúa Tể Cổ Thần", aura: "#f97316" },
  spirit_master: { name: "Linh Hồn Sư", aura: "#2dd4bf" },
};

const ELITE_TRAIT_HEX: Record<EliteTrait, number> = {
  armored: 0x60a5fa,
  enraged: 0xf97316,
  vampiric: 0xf43f5e,
  swift: 0x22d3ee,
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
  private trapGfx = new Graphics();
  private telegraphGfx = new Graphics();
  private portalContainer = new Container();
  private portalGfx = new Graphics();
  private portalLabel!: Text;
  private lootLayer = new Container();
  private summonLayer = new Container();
  private monsterLayer = new Container();
  private heroLayer = new Container();
  private textLayer = new Container();

  private heroContainer = new Container();
  private heroRig = new ArticulatedHeroRig();
  private heroWeaponAura = new Graphics();
  private heroRageAura = new Graphics();
  private heroSprite!: AnimatedSprite;
  private heroHpBg = new Graphics();
  private heroHpFill = new Graphics();
  private heroStatusText!: Text;
  private heroTitleText!: Text;
  private petVisual = new PetVisual();
  private heroClassId: ClassId = "knight";
  private heroAnim: HeroAnimState = "idle";
  private heroSquash = 0;
  private prevHeroX = 180;
  private heroVelocityX = 0;
  private heroCastFlashSec = 0;
  private hitStopSec = 0;

  // v5.0/v7.0 LAN PvP & Ghost Remote Opponent Rig + Co-op Party Teammates
  private opponentContainer = new Container();
  private opponentRig = new ArticulatedHeroRig();
  private opponentHpBg = new Graphics();
  private opponentHpFill = new Graphics();
  private opponentNameText!: Text;
  private opponentTitleText!: Text;
  private prevOppX = 700;
  private coopPeerVisuals: CoopPeerVisual[] = [];

  // Dedicated World Boss HP Bar Banner & Compact Dungeon / LAN PvP Mode HUD
  private bossBarContainer = new Container();
  private bossBarBg = new Graphics();
  private bossBarFill = new Graphics();
  private bossBarTitle!: Text;

  private modeHudContainer = new Container();
  private modeHudBg = new Graphics();
  private modeHudText!: Text;

  // Compact Quick-Status Pill on the 110px docked Taskbar strip (hidden while detail panel is open)
  private quickHudContainer = new Container();
  private quickHudBg = new Graphics();
  private quickHudHpFill = new Graphics();
  private quickHudExpFill = new Graphics();
  private quickHudText!: Text;
  private quickHudRect: HitRect | null = null;
  private popupOpenFlag = false;

  private lastSceneKey = "";

  private monsterVisuals = new Map<number, MonsterVisual>();
  private monstersByUidMap = new Map<number, MonsterInstance>();
  private summonVisuals = new Map<number, SummonVisual>();
  private lootVisuals = new Map<number, LootVisual>();
  private lootBeamAccum = 0;

  private textPool!: ObjectPool<FloatingTextNode>;
  private slashPool!: ObjectPool<SlashVfxNode>;

  private zoneEnvironmentMap = new Map<string, EnvironmentTheme>();
  private itemRarityMap = new Map<string, ItemRarity>();
  private itemDefMap = new Map<string, ItemDef>();
  private petDefMap = new Map<string, PetDef>();
  private stageWidth = 1920;
  private stageHeight = 1080;
  private taskbarHeight = 40;
  private elapsedSec = 0;
  private lastSnapshot: GameSnapshot | null = null;
  private isRenderingEnabled = true;

  constructor(hostEl: HTMLElement, callbacks: RendererCallbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;
  }

  setCatalog(catalog: GameCatalog): void {
    this.setZoneEnvironments(
      catalog.zones.map((z) => ({ id: z.id, environment: z.environment }))
    );
    this.setItemRarities(catalog.items.map((i) => ({ id: i.id, rarity: i.rarity })));
    this.itemDefMap.clear();
    for (const item of catalog.items) {
      this.itemDefMap.set(item.id, item);
    }
    this.petDefMap.clear();
    for (const pet of catalog.pets ?? []) {
      this.petDefMap.set(pet.id, pet);
    }
  }

  setZoneEnvironments(entries: { id: string; environment: EnvironmentTheme }[]): void {
    this.zoneEnvironmentMap.clear();
    for (const e of entries) {
      this.zoneEnvironmentMap.set(e.id, e.environment);
    }
  }

  setItemRarities(entries: { id: string; rarity: ItemRarity }[]): void {
    this.itemRarityMap.clear();
    for (const e of entries) {
      this.itemRarityMap.set(e.id, e.rarity);
    }
  }

  async init(width: number, height: number, taskbarHeight: number): Promise<void> {
    TextureStyle.defaultOptions.scaleMode = "nearest";

    this.stageWidth = Math.max(320, Math.round(width));
    this.stageHeight = Math.max(80, Math.round(height));
    this.taskbarHeight = Math.max(36, Math.round(taskbarHeight));

    this.app = new Application();
    await this.app.init({
      width: this.stageWidth,
      height: this.stageHeight,
      backgroundAlpha: 0,
      antialias: false,
      preference: "webgl",
      resolution: 1,
      autoDensity: true,
      roundPixels: true,
      powerPreference: "low-power",
    });

    this.app.ticker.maxFPS = 30;
    this.app.canvas.style.display = "block";
    this.hostEl.innerHTML = "";
    this.hostEl.appendChild(this.app.canvas);

    this.stageWidth = Math.round(this.app.screen.width);
    this.stageHeight = Math.round(this.app.screen.height);

    const [bank] = await Promise.all([loadSpriteBank(), spriteManager.init()]);
    this.sprites = bank;
    this.environmentLayer = new EnvironmentLayer(
      this.stageWidth,
      this.stageHeight,
      this.taskbarHeight
    );
    this.vfxSystem = new VfxSystem(this.stageWidth, this.stageHeight, this.taskbarHeight);

    this.trapGfx.blendMode = "normal";
    this.telegraphGfx.blendMode = "normal";
    this.heroWeaponAura.blendMode = "normal";

    this.worldLayer.addChild(
      this.environmentLayer.container,
      this.trapGfx,
      this.telegraphGfx,
      this.portalContainer,
      this.lootLayer,
      this.summonLayer,
      this.monsterLayer,
      this.heroLayer,
      this.vfxSystem.container,
      this.textLayer,
      this.bossBarContainer,
      this.modeHudContainer,
      this.quickHudContainer
    );
    this.app.stage.addChild(this.worldLayer);

    this.setupHero();
    this.setupPortalAndModeHud();
    this.setupBossBar();
    this.setupPools();

    this.app.ticker.add((ticker) => {
      const rawDt = Math.min(ticker.deltaMS / 1000, 0.1);
      // Micro Hit-Stop (~45ms freeze-frame) on heavy CRIT impacts for punchy combat feel
      let dt = rawDt;
      if (this.hitStopSec > 0) {
        this.hitStopSec = Math.max(0, this.hitStopSec - rawDt);
        dt = rawDt * 0.15;
      }
      this.elapsedSec += dt;
      this.heroCastFlashSec = Math.max(0, this.heroCastFlashSec - rawDt);
      const hx = this.lastSnapshot?.player.x ?? this.heroContainer.x;
      this.environmentLayer.update(dt, hx);
      this.vfxSystem.update(dt);
      this.updateVisualAnimations(dt);
    });
  }

  /** Ground line locked strictly to the bottom of the PixiJS logical screen (inside the Taskbar). */
  private get groundY(): number {
    return Math.round((this.app?.screen.height ?? this.stageHeight) - 4);
  }

  private get heroBaseScale(): number {
    return 0.64;
  }

  private monsterDisplayScale(m: { is_boss: boolean; is_elite: boolean; scale: number }): number {
    const clamped = m.is_boss ? 1.55 : m.is_elite ? 1.22 : Math.min(m.scale, 1.15);
    return 0.56 * clamped;
  }

  private setupHero(): void {
    this.heroSprite = new AnimatedSprite(this.sprites.heroes.knight.idle);
    this.heroSprite.anchor.set(0.5, 1);
    this.heroSprite.scale.set(this.heroBaseScale);
    this.heroSprite.animationSpeed = 0.18;
    // v3.5: Use Articulated 6-layer Hero Rig by default (keep heroSprite ready for custom sprite overrides)
    this.heroSprite.visible = false;

    this.heroStatusText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 9.5,
        fontWeight: "bold",
        fill: 0xf87171,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.heroStatusText.anchor.set(0.5, 1);
    this.heroStatusText.y = -44;
    this.heroStatusText.visible = false;

    this.heroTitleText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 8.5,
        fontWeight: "bold",
        fill: 0xfacc15,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.heroTitleText.anchor.set(0.5, 1);
    this.heroTitleText.y = -55;
    this.heroTitleText.visible = false;

    this.heroContainer.eventMode = "static";
    this.heroContainer.cursor = "pointer";
    this.heroContainer.on("pointerdown", () => {
      const hx = this.lastSnapshot?.player.x ?? this.heroContainer.x;
      this.callbacks.onHeroClick(hx);
    });

    this.heroHpBg.rect(-15, -42, 30, 4).fill({ color: 0x090b12, alpha: 0.9 });
    this.heroContainer.addChild(
      this.heroWeaponAura,
      this.heroRageAura,
      this.heroRig.container,
      this.heroSprite,
      this.heroHpBg,
      this.heroHpFill,
      this.heroStatusText,
      this.heroTitleText
    );
    this.heroContainer.y = this.groundY;
    this.heroLayer.addChild(this.petVisual.container, this.heroContainer);

    // Setup LAN PvP / Ghost Remote Opponent Rig on heroLayer
    this.opponentHpBg.rect(-15, -42, 30, 4).fill({ color: 0x090b12, alpha: 0.9 });
    this.opponentNameText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 9,
        fontWeight: "bold",
        fill: 0xfb7185,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.opponentNameText.anchor.set(0.5, 1);
    this.opponentNameText.y = -45;
    this.opponentTitleText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 8.5,
        fontWeight: "bold",
        fill: 0xfacc15,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.opponentTitleText.anchor.set(0.5, 1);
    this.opponentTitleText.y = -56;
    this.opponentTitleText.visible = false;

    this.opponentContainer.addChild(
      this.opponentRig.container,
      this.opponentHpBg,
      this.opponentHpFill,
      this.opponentNameText,
      this.opponentTitleText
    );
    this.opponentContainer.y = this.groundY;
    this.opponentContainer.visible = false;
    this.heroLayer.addChild(this.opponentContainer);

    // Pre-allocate up to 3 Co-op Party Teammate Rigs (zero per-frame GC!)
    for (let i = 0; i < 3; i++) {
      const container = new Container();
      const rig = new ArticulatedHeroRig();
      const hpBg = new Graphics();
      hpBg.rect(-14, -42, 28, 3).fill({ color: 0x090b12, alpha: 0.85 });
      const hpFill = new Graphics();
      const nameText = new Text({
        text: "",
        style: new TextStyle({
          fontFamily: "Consolas, monospace",
          fontSize: 8.5,
          fontWeight: "bold",
          fill: 0x38bdf8,
          stroke: { color: 0x07090f, width: 3 },
        }),
      });
      nameText.anchor.set(0.5, 1);
      nameText.y = -44;
      const titleText = new Text({
        text: "",
        style: new TextStyle({
          fontFamily: "Consolas, monospace",
          fontSize: 8,
          fontWeight: "bold",
          fill: 0xfacc15,
          stroke: { color: 0x07090f, width: 3 },
        }),
      });
      titleText.anchor.set(0.5, 1);
      titleText.y = -54;
      titleText.visible = false;
      container.addChild(rig.container, hpBg, hpFill, nameText, titleText);
      container.visible = false;
      this.heroLayer.addChild(container);
      this.coopPeerVisuals.push({
        container,
        rig,
        hpBg,
        hpFill,
        nameText,
        titleText,
        prevX: 240 + i * 40,
      });
    }
  }

  private setupPortalAndModeHud(): void {
    this.portalLabel = new Text({
      text: "🌀 Cổng",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 9,
        fontWeight: "bold",
        fill: 0x67e8f9,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.portalLabel.anchor.set(0.5, 1);
    this.portalLabel.y = -36;
    this.portalContainer.eventMode = "static";
    this.portalContainer.cursor = "pointer";
    this.portalContainer.on("pointerdown", () => {
      this.callbacks.onPortalClick?.();
    });
    this.portalContainer.addChild(this.portalGfx, this.portalLabel);
    this.portalContainer.visible = false;

    this.modeHudText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 10,
        fontWeight: "bold",
        fill: 0xe0f2fe,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.modeHudText.anchor.set(0.5, 0.5);
    this.modeHudContainer.addChild(this.modeHudBg, this.modeHudText);
    this.modeHudContainer.visible = false;

    this.quickHudText = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 9.5,
        fontWeight: "bold",
        fill: 0xf1f5f9,
        stroke: { color: 0x07090f, width: 2.5 },
      }),
    });
    this.quickHudText.anchor.set(0, 0.5);
    this.quickHudContainer.eventMode = "static";
    this.quickHudContainer.cursor = "pointer";
    this.quickHudContainer.on("pointerdown", () => {
      if (this.callbacks.onTogglePanel) {
        this.callbacks.onTogglePanel();
      } else {
        this.callbacks.onHeroClick(this.heroContainer.x);
      }
    });
    this.quickHudContainer.addChild(
      this.quickHudBg,
      this.quickHudHpFill,
      this.quickHudExpFill,
      this.quickHudText
    );
    this.quickHudContainer.visible = false;
  }

  setPopupOpen(open: boolean): void {
    this.popupOpenFlag = open;
    if (open) {
      this.quickHudContainer.visible = false;
      this.quickHudRect = null;
    } else if (this.lastSnapshot) {
      this.syncQuickStatusHud(this.lastSnapshot);
    }
  }

  private syncQuickStatusHud(snapshot: GameSnapshot): void {
    if (this.popupOpenFlag) {
      this.quickHudContainer.visible = false;
      this.quickHudRect = null;
      return;
    }
    const p = snapshot.player;
    const st = snapshot.derived_stats;
    const hpPct = Math.max(0, Math.min(1, p.current_hp / Math.max(1, st.max_hp)));
    const expPct = Math.max(0, Math.min(1, p.exp / Math.max(1, p.exp_to_next)));
    const label = `LV.${p.level} • ♥${formatCompactNumber(p.current_hp)}/${formatCompactNumber(st.max_hp)} • ⚡${Math.round(p.rage)}% • 🪙${formatCompactNumber(p.gold)} • [📊 Bảng]`;

    const pillW = Math.max(240, Math.min(390, Math.round(label.length * 6.0 + 18)));
    const pillH = 22;
    const px = 10;
    const py = Math.max(4, Math.round(this.groundY - Math.max(40, this.taskbarHeight) - 24));

    this.quickHudContainer.visible = true;
    this.quickHudContainer.x = px;
    this.quickHudContainer.y = py;

    this.quickHudBg
      .clear()
      .roundRect(0, 0, pillW, pillH, 5)
      .fill({ color: 0x0b0f1a, alpha: 0.84 })
      .stroke({ color: p.rage >= 99.5 ? 0xfacc15 : 0x38bdf8, width: 1.2, alpha: 0.85 });

    // Slim HP + EXP progress strips along bottom border of quick-status pill
    const barW = pillW - 10;
    this.quickHudHpFill
      .clear()
      .rect(5, pillH - 5, Math.max(2, Math.round(barW * hpPct)), 2)
      .fill({ color: hpPct > 0.35 ? 0x22c55e : 0xef4444, alpha: 0.92 });
    this.quickHudExpFill
      .clear()
      .rect(5, pillH - 2.5, Math.max(1, Math.round(barW * expPct)), 1.5)
      .fill({ color: 0x38bdf8, alpha: 0.9 });

    this.quickHudText.text = label;
    this.quickHudText.x = 7;
    this.quickHudText.y = 8.5;

    this.quickHudRect = { x: px, y: py, width: pillW, height: pillH };
  }

  private setupBossBar(): void {
    this.bossBarTitle = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 11,
        fontWeight: "bold",
        fill: 0xfde047,
        stroke: { color: 0x07090f, width: 3 },
      }),
    });
    this.bossBarTitle.anchor.set(0.5, 1);
    this.bossBarContainer.addChild(this.bossBarBg, this.bossBarFill, this.bossBarTitle);
    this.bossBarContainer.visible = false;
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
        return { text, vx: 0, vy: 0, life: 0, maxLife: 0.85, popScale: 1, isCrit: false };
      },
      (node) => {
        node.text.visible = false;
        node.text.alpha = 1;
        node.text.scale.set(1);
        node.life = 0;
        node.isCrit = false;
      }
    );

    this.slashPool = new ObjectPool<SlashVfxNode>(
      8,
      16,
      () => {
        const gfx = new Graphics();
        gfx.blendMode = "normal";
        gfx.visible = false;
        this.textLayer.addChild(gfx);
        return { gfx, life: 0, maxLife: 0.2, isCrit: false };
      },
      (node) => {
        node.gfx.clear();
        node.gfx.visible = false;
        node.gfx.alpha = 1;
        node.gfx.scale.set(1);
        node.life = 0;
      }
    );
  }

  /**
   * Computes exact logical screen-space HitRects for interactive entities on the Taskbar
   * (Hero, Monsters, Dropped Loots, Campaign Portal) for Rust's global GetCursorPos hit-tester.
   */
  getEntityHitboxes(): HitRect[] {
    const rects: HitRect[] = [];
    const gy = this.groundY;

    // 0. Quick-Status HUD pill on the 110px docked strip
    if (this.quickHudRect && this.quickHudContainer.visible) {
      rects.push(this.quickHudRect);
    }

    // 1. Hero hitbox inside Taskbar
    const heroX = this.lastSnapshot?.player.x ?? this.heroContainer.x;
    const heroH = Math.max(38, Math.min(48, this.taskbarHeight));
    rects.push({
      x: Math.max(0, heroX - 20),
      y: Math.max(0, gy - heroH),
      width: 40,
      height: heroH + 4,
    });

    const inPvp =
      this.lastSnapshot?.lan_pvp?.phase === "in_match" ||
      this.lastSnapshot?.lan_pvp?.phase === "finished";

    // 2. Monster & Loot hitboxes (PvE only)
    if (this.lastSnapshot && !inPvp) {
      for (const m of this.lastSnapshot.monsters) {
        const disp = this.monsterDisplayScale(m);
        const rel = disp / 0.56;
        const halfW = 20 * rel;
        const monH = Math.max(30, Math.min(56, 36 * rel));
        rects.push({
          x: Math.max(0, m.x - halfW),
          y: Math.max(0, gy - monH - m.y_offset),
          width: halfW * 2,
          height: monH + 4,
        });
      }

      for (const l of this.lastSnapshot.loots) {
        rects.push({
          x: Math.max(0, l.x - 14),
          y: Math.max(0, gy - 28),
          width: 28,
          height: 30,
        });
      }

      // 3. Campaign Portal hitbox on right edge when unlocked
      if (this.lastSnapshot.portal_active && !this.lastSnapshot.active_dungeon) {
        const px = Math.max(120, this.stageWidth - 44);
        rects.push({
          x: Math.max(0, px - 22),
          y: Math.max(0, gy - 44),
          width: 44,
          height: 46,
        });
      }
    }

    return rects;
  }

  resize(width: number, height: number, taskbarHeight: number): void {
    const nextW = Math.max(320, Math.round(width));
    const nextH = Math.max(80, Math.round(height));
    const nextTb = Math.max(36, Math.round(taskbarHeight));
    if (nextW === this.stageWidth && nextH === this.stageHeight && nextTb === this.taskbarHeight) {
      return;
    }
    this.app.renderer.resize(nextW, nextH);
    this.stageWidth = Math.round(this.app.screen.width);
    this.stageHeight = Math.round(this.app.screen.height);
    this.taskbarHeight = nextTb;
    this.environmentLayer.resize(this.stageWidth, this.stageHeight, nextTb);
    this.vfxSystem.resize(this.stageWidth, this.stageHeight, nextTb);

    const gy = this.groundY;
    this.heroContainer.y = gy;
    this.opponentContainer.y = gy;
    for (const mv of this.monsterVisuals.values()) mv.container.y = gy - mv.yOffset;
    for (const sv of this.summonVisuals.values()) sv.container.y = gy;
    for (const lv of this.lootVisuals.values()) {
      lv.baseY = gy - 2;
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

    const lanMode = snapshot.lan_pvp?.mode ?? "pvp";
    const lanPhase = snapshot.lan_pvp?.phase ?? "idle";
    const inPvp = lanMode === "pvp" && (lanPhase === "in_match" || lanPhase === "finished");
    const inCoop = lanMode === "coop" && lanPhase === "in_match";
    const sceneKey = `${snapshot.active_zone_id}|${snapshot.active_dungeon?.kind ?? "none"}|${inPvp}`;
    if (this.lastSceneKey && this.lastSceneKey !== sceneKey) {
      // Clear pooled VFX & slash artifacts immediately on map/dungeon/PvP transitions
      this.vfxSystem.clearAll();
      this.slashPool.clear();
    }
    this.lastSceneKey = sceneKey;

    // 0. Sync Parallax Environment (Theme, Opacity, Brightness) & VFX Settings (including Focus Mode)
    const theme: EnvironmentTheme = inPvp
      ? "void"
      : snapshot.active_dungeon
        ? "dungeon"
        : (this.zoneEnvironmentMap.get(snapshot.active_zone_id) ?? "forest");
    this.environmentLayer.setTheme(theme);
    this.environmentLayer.setSettings(
      snapshot.environment.visible,
      snapshot.environment.opacity,
      snapshot.environment.brightness ?? 1.0
    );
    this.vfxSystem.setSettings(
      snapshot.vfx_settings.fullscreen_enabled,
      snapshot.vfx_settings.vfx_opacity,
      snapshot.vfx_settings.focus_mode ?? false
    );

    // 1. Update Hero (Articulated 8-layer Hero Rig + 5s death/respawn feedback)
    const hero = snapshot.player;
    this.heroVelocityX = (hero.x - this.prevHeroX) * 30;
    this.prevHeroX = hero.x;
    this.heroContainer.x = Math.round(hero.x);
    this.heroContainer.y = this.groundY;

    const isDead = !inPvp && hero.respawn_remaining_ms > 0;
    if (snapshot.hero_hit_flash_ms > 60) {
      this.heroRig.triggerHurt();
    }
    const useCustomHero = Boolean(this.sprites.customHeroes?.[hero.class_id]);
    this.heroSprite.visible = useCustomHero;
    this.heroRig.container.visible = !useCustomHero;

    if (useCustomHero) {
      this.heroSprite.alpha = isDead ? 0.35 : 1.0;
      this.heroSprite.tint = isDead
        ? 0x94a3b8
        : snapshot.hero_hit_flash_ms > 0
          ? 0xff9494
          : 0xffffff;
    } else if (this.heroSprite.playing) {
      this.heroSprite.stop();
    }

    if (isDead) {
      this.heroStatusText.text = `☠ Hồi sinh ${(hero.respawn_remaining_ms / 1000).toFixed(1)}s`;
      this.heroStatusText.style.fill = 0xf87171;
      this.heroStatusText.visible = true;
    } else if (inPvp || inCoop) {
      const rTag = (hero.rebirth_count ?? 0) > 0 ? `[R${hero.rebirth_count}] ` : "";
      const advTag = hero.advanced_class ? `${ADV_CLASS_VISUALS[hero.advanced_class]?.name ?? hero.advanced_class} ` : "";
      const gearTag = snapshot.derived_stats.has_mythic_gear
        ? "🔴"
        : snapshot.derived_stats.has_legendary_gear
          ? "🟠"
          : "";
      this.heroStatusText.text = `${gearTag}${rTag}${advTag}${hero.name}`;
      this.heroStatusText.style.fill = 0x4ade80;
      this.heroStatusText.visible = true;
    } else {
      this.heroStatusText.visible = false;
    }

    // V7.0 Floating Colored Achievement Title above Hero
    const titleName = snapshot.derived_stats.equipped_title_name;
    if (!isDead && titleName) {
      this.heroTitleText.text = `«${titleName}»`;
      this.heroTitleText.style.fill = parseTint(
        snapshot.derived_stats.equipped_title_color ?? "#facc15"
      );
      this.heroTitleText.y = this.heroStatusText.visible ? -55 : -45;
      this.heroTitleText.visible = true;
    } else {
      this.heroTitleText.visible = false;
    }

    if (this.heroClassId !== hero.class_id || this.heroAnim !== hero.anim_state) {
      if (hero.anim_state === "attack") {
        this.heroSquash = 1;
        this.heroRig.triggerAttack(false);
      }
      this.heroClassId = hero.class_id;
      this.heroAnim = hero.anim_state;
      if (useCustomHero) {
        const classSet = this.sprites.heroes[hero.class_id] ?? this.sprites.heroes.knight;
        const frames = classSet[hero.anim_state] ?? classSet.idle;
        this.heroSprite.textures = frames;
        this.heroSprite.animationSpeed =
          hero.anim_state === "attack" ? 0.4 : hero.anim_state === "run" ? 0.25 : 0.14;
        this.heroSprite.gotoAndPlay(0);
      }
    }

    const lf = inPvp ? snapshot.lan_pvp?.local_fighter : null;
    const hpRatio = lf
      ? Math.max(0, Math.min(1, lf.hp / Math.max(1, lf.max_hp)))
      : Math.max(0, Math.min(1, hero.current_hp / Math.max(1, snapshot.derived_stats.max_hp)));
    this.heroHpFill.clear();
    this.heroHpFill
      .rect(-14, -41, Math.round(28 * hpRatio), 2)
      .fill({ color: hpRatio > 0.35 ? 0x22c55e : 0xef4444 });

    this.heroRageAura.clear();
    if (!isDead && hero.rage >= 99.5 && hero.ultimate_cooldown_ms === 0) {
      const pulse = 0.2 + 0.1 * Math.sin(this.elapsedSec * 7);
      this.heroRageAura.blendMode = "normal";
      this.heroRageAura.ellipse(0, -16, 13, 15).stroke({ color: 0xfacc15, width: 1.5, alpha: pulse });
    }

    // ArticulatedHeroRig renders Layer 6 & 7 directly; keep heroWeaponAura cleared.
    this.heroWeaponAura.clear();

    // 2. Toggle PvE vs LAN PvP Arena Visibility & Sync Entities
    this.monsterLayer.visible = !inPvp;
    this.summonLayer.visible = !inPvp;
    this.lootLayer.visible = !inPvp;
    this.trapGfx.visible = !inPvp;
    this.telegraphGfx.visible = !inPvp;

    if (inPvp) {
      this.bossBarContainer.visible = false;
      this.portalContainer.visible = false;
      this.syncLanOpponent(snapshot);
    } else {
      this.opponentContainer.visible = false;
      this.syncSummons(snapshot.summons);
      this.syncMonsters(snapshot.monsters);
      this.syncWorldBossBar(snapshot.monsters);
      this.syncLoots(snapshot.loots);
      this.drawGroundTraps(snapshot.ground_traps ?? []);
      this.drawMonsterTelegraphs(snapshot.monsters);
      this.syncPortal(snapshot);
    }
    this.syncModeHud(snapshot, inPvp, inCoop);
    this.syncQuickStatusHud(snapshot);

    // 3. Process Combat & VFX Events
    for (const ev of snapshot.events) {
      this.handleCombatEvent(ev);
    }
  }

  private syncLanOpponent(snapshot: GameSnapshot): void {
    const opp = snapshot.lan_pvp?.opponent;
    if (!opp) {
      this.opponentContainer.visible = false;
      return;
    }
    this.opponentContainer.visible = true;
    this.opponentContainer.x = Math.round(opp.x);
    this.opponentContainer.y = this.groundY;

    const oppRatio = Math.max(0, Math.min(1, opp.hp / Math.max(1, opp.max_hp)));
    this.opponentHpFill.clear();
    this.opponentHpFill
      .rect(-14, -41, Math.round(28 * oppRatio), 2)
      .fill({ color: snapshot.lan_pvp?.is_ghost_match ? 0xe879f9 : 0xf43f5e });
    const rTag = (opp.rebirth_count ?? 0) > 0 ? `[R${opp.rebirth_count}] ` : "";
    const advTag = opp.advanced_class
      ? `${ADV_CLASS_VISUALS[opp.advanced_class]?.name ?? opp.advanced_class} `
      : "";
    const gearTag = snapshot.lan_pvp?.is_ghost_match
      ? "👻"
      : opp.has_mythic
        ? "🔴"
        : opp.has_legendary
          ? "🟠"
          : "⚔";
    this.opponentNameText.text = `${gearTag} ${rTag}${advTag}${opp.name} Lv.${opp.level}`;
    if (opp.equipped_title) {
      this.opponentTitleText.text = `«${opp.equipped_title}»`;
      this.opponentTitleText.style.fill = parseTint(opp.equipped_title_color ?? "#facc15");
      this.opponentTitleText.visible = true;
    } else {
      this.opponentTitleText.visible = false;
    }
  }

  private syncPortal(snapshot: GameSnapshot): void {
    if (!snapshot.portal_active || snapshot.active_dungeon) {
      this.portalContainer.visible = false;
      return;
    }
    const px = Math.max(120, this.stageWidth - 44);
    this.portalContainer.visible = true;
    this.portalContainer.x = Math.round(px);
    this.portalContainer.y = this.groundY;
    this.portalLabel.text = snapshot.portal_target_zone_name
      ? `🌀 ${snapshot.portal_target_zone_name}`
      : "🌀 Cổng Qua Màn";
  }

  private syncModeHud(snapshot: GameSnapshot, inPvp: boolean, inCoop: boolean): void {
    const cx = Math.round(this.stageWidth / 2);
    const hasBoss = !inPvp && snapshot.monsters.some((m) => m.is_boss);
    const hudY = Math.max(11, Math.round(this.groundY - Math.max(40, this.taskbarHeight) - (hasBoss ? 34 : 14)));
    const pom = snapshot.player.pomodoro;
    const pomStr =
      pom && pom.active && pom.remaining_ms > 0
        ? ` • ⏱${Math.floor(pom.remaining_ms / 60000)}:${String(Math.floor((pom.remaining_ms % 60000) / 1000)).padStart(2, "0")} ×2`
        : "";

    if (inPvp && snapshot.lan_pvp) {
      const lp = snapshot.lan_pvp;
      const lf = lp.local_fighter;
      const opp = lp.opponent;
      const modeTag = lp.is_ghost_match ? "👻 GHOST PVP" : "⚔ PVP LAN";
      let label = `${modeTag}: ${lf?.name ?? "Bạn"} (${lf?.hp ?? 0}) VS ${opp?.name ?? "Đối thủ"} (${opp?.hp ?? 0})`;
      let borderCol = lp.is_ghost_match ? 0xe879f9 : 0xc084fc;
      if (lp.phase === "finished") {
        const secs = (lp.return_countdown_ms / 1000).toFixed(1);
        label = lp.winner_is_local
          ? `🏆 CHIẾN THẮNG ${modeTag}! Quay về PvE (${secs}s)`
          : `💀 THẤT BẠI ${modeTag}! Quay về PvE (${secs}s)`;
        borderCol = lp.winner_is_local ? 0xfacc15 : 0xf43f5e;
      }
      this.modeHudContainer.visible = true;
      this.modeHudText.text = label;
      const padW = Math.max(210, Math.min(460, label.length * 6.5 + 24));
      this.modeHudBg
        .clear()
        .roundRect(cx - padW / 2, hudY - 9, padW, 18, 4)
        .fill({ color: 0x090b14, alpha: 0.86 })
        .stroke({ color: borderCol, width: 1.4, alpha: 0.9 });
      this.modeHudText.x = cx;
      this.modeHudText.y = hudY;
      return;
    }

    if (snapshot.active_dungeon) {
      const d = snapshot.active_dungeon;
      const timeStr =
        d.time_remaining_ms != null ? ` • ⏱ ${(d.time_remaining_ms / 1000).toFixed(1)}s` : "";
      const floorStr = d.kind === "endless_tower" ? ` Tầng ${d.floor}` : "";
      const coopStr = inCoop
        ? ` [🤝CO-OP ${(snapshot.lan_pvp?.coop_peers?.length ?? 0) + 1}P]`
        : "";
      const label = `🏰 ${d.name}${coopStr}${floorStr} • Đợt ${d.wave}/${d.total_waves}${timeStr} • 💀 ${d.enemies_killed}${pomStr}`;
      this.modeHudContainer.visible = true;
      this.modeHudText.text = label;
      const padW = Math.max(210, Math.min(480, label.length * 6.3 + 24));
      this.modeHudBg
        .clear()
        .roundRect(cx - padW / 2, hudY - 9, padW, 18, 4)
        .fill({ color: 0x090d16, alpha: 0.86 })
        .stroke({ color: inCoop ? 0x34d399 : 0x38bdf8, width: 1.4, alpha: 0.88 });
      this.modeHudText.x = cx;
      this.modeHudText.y = hudY;
      return;
    }

    if (pom && pom.active && pom.remaining_ms > 0) {
      const mm = Math.floor(pom.remaining_ms / 60000);
      const ss = String(Math.floor((pom.remaining_ms % 60000) / 1000)).padStart(2, "0");
      const label = `⏱ POMODORO RAID ${mm}:${ss} • ×2 EXP & Vàng`;
      this.modeHudContainer.visible = true;
      this.modeHudText.text = label;
      const padW = Math.max(200, label.length * 6.4 + 22);
      this.modeHudBg
        .clear()
        .roundRect(cx - padW / 2, hudY - 9, padW, 18, 4)
        .fill({ color: 0x06140f, alpha: 0.84 })
        .stroke({ color: 0x34d399, width: 1.3, alpha: 0.88 });
      this.modeHudText.x = cx;
      this.modeHudText.y = hudY;
      return;
    }

    this.modeHudContainer.visible = false;
  }

  private drawGroundTraps(traps: GroundTrap[]): void {
    this.trapGfx.clear();
    if (traps.length === 0) return;
    const gy = this.groundY;
    for (const trap of traps) {
      if (!Number.isFinite(trap.x) || trap.x <= 1) continue;
      const col = parseTint(trap.color);
      const lifeRatio = Math.max(0.15, trap.remaining_ms / Math.max(1, trap.max_ms));
      const pulse = 0.55 + 0.25 * Math.sin(this.elapsedSec * 8 + trap.uid);
      const r = Math.min(36, trap.radius * 0.72);
      this.trapGfx
        .ellipse(trap.x, gy - 2, r, 4.5)
        .fill({ color: col, alpha: 0.22 * pulse * lifeRatio });
      this.trapGfx
        .ellipse(trap.x, gy - 2, r, 4.5)
        .stroke({ color: col, width: 1.5, alpha: 0.52 * lifeRatio });
    }
  }

  private drawMonsterTelegraphs(monsters: MonsterInstance[]): void {
    this.telegraphGfx.clear();
    const gy = this.groundY;
    for (const m of monsters) {
      if (m.state !== "casting" || m.casting_remaining_ms <= 0 || m.casting_total_ms <= 0) {
        continue;
      }
      if (!Number.isFinite(m.x) || m.x <= 1) continue;
      const safeTargetX =
        Number.isFinite(m.casting_target_x) && m.casting_target_x > 1 ? m.casting_target_x : m.x;
      const prog = 1 - m.casting_remaining_ms / m.casting_total_ms;
      const col = m.casting_color ? parseTint(m.casting_color) : 0xf43f5e;
      const flash = 0.4 + 0.22 * Math.sin(this.elapsedSec * 24);

      if (m.casting_skill_kind === "beam") {
        const dir = safeTargetX >= m.x ? 1 : -1;
        const endX = Math.max(16, Math.min(this.stageWidth - 16, m.x + dir * 135));
        safeLine(this.telegraphGfx, m.x, gy - 16, endX, gy - 16, {
          color: col,
          width: 1.5 + prog * 2.5,
          alpha: flash,
        });
      } else if (m.casting_skill_kind === "boss_ultimate") {
        // Strictly localized pulsing danger zone on Taskbar (NO top-left (0,0) banner!)
        this.telegraphGfx
          .ellipse(safeTargetX, gy - 4, 24 + prog * 72, 5.5)
          .stroke({ color: 0xf43f5e, width: 2.0, alpha: flash });
      } else if (m.casting_skill_kind !== "shield" && m.casting_skill_kind !== "summon") {
        const warnR = 16 + prog * 15;
        this.telegraphGfx
          .ellipse(safeTargetX, gy - 3, warnR, 4.5)
          .fill({ color: col, alpha: 0.15 + prog * 0.14 });
        this.telegraphGfx
          .ellipse(safeTargetX, gy - 3, warnR, 4.5)
          .stroke({ color: 0xfacc15, width: 1.4, alpha: flash });
      }
    }
  }

  private syncWorldBossBar(monsters: MonsterInstance[]): void {
    const boss = monsters.find((m) => m.is_boss);
    if (!boss) {
      this.bossBarContainer.visible = false;
      return;
    }

    this.bossBarContainer.visible = true;
    const barW = Math.min(340, this.stageWidth - 80);
    const cx = Math.round(this.stageWidth / 2);
    const barY = Math.max(18, Math.round(this.groundY - Math.max(40, this.taskbarHeight) - 16));

    const rageTag = boss.boss_enraged
      ? " 🔥CUỒNG NỘ"
      : boss.boss_phase >= 1
        ? " 🛡PHASE 2"
        : "";
    const shieldStr = boss.shield_hp > 0 ? ` [+${boss.shield_hp}🛡]` : "";
    this.bossBarTitle.text = `👑 BOSS: ${boss.name}${rageTag} (${boss.hp}/${boss.max_hp})${shieldStr}`;
    this.bossBarTitle.style.fill = boss.boss_enraged ? 0xf87171 : 0xfde047;
    this.bossBarTitle.x = cx;
    this.bossBarTitle.y = barY - 4;

    const ratio = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.max_hp)));
    this.bossBarBg.clear();
    this.bossBarBg
      .roundRect(cx - barW / 2 - 2, barY, barW + 4, 10, 3)
      .fill({ color: 0x090b12, alpha: 0.85 })
      .stroke({ color: boss.boss_enraged ? 0xf43f5e : 0xfacc15, width: 1.5, alpha: 0.92 });

    this.bossBarFill.clear();
    this.bossBarFill
      .roundRect(cx - barW / 2, barY + 2, Math.max(2, Math.round(barW * ratio)), 6, 2)
      .fill({ color: boss.boss_enraged ? 0xdc2626 : 0xe11d48 });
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

      const scale = s.kind === "golem" ? 0.66 : 0.54;
      visual.container.x = Math.round(s.x);
      visual.container.y = gy;
      visual.sprite.scale.set(s.facing === "right" ? scale : -scale, scale);

      const lifeRatio = Math.max(0, Math.min(1, s.remaining_life_ms / Math.max(1, s.max_life_ms)));
      const barY = s.kind === "golem" ? -38 : -31;
      visual.lifeBg.clear().rect(-11, barY, 22, 3).fill({ color: 0x090b12, alpha: 0.8 });
      visual.lifeFill
        .clear()
        .rect(-10, barY + 1, Math.round(20 * lifeRatio), 1)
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

      if (m.hp < visual.prevHp) {
        visual.recoilX = m.is_boss ? 0 : m.x >= heroX ? 6 : -6;
        visual.squash = 1;
      }
      visual.prevHp = m.hp;
      visual.yOffset = m.y_offset;

      const dispScale = this.monsterDisplayScale(m);
      const relScale = visual.usesPixelSheet ? visual.targetHeightPx / 36 : dispScale / 0.56;

      visual.container.x = Math.round(m.x + visual.recoilX);
      const hoverWave = m.y_offset > 0 ? Math.sin(this.elapsedSec * 5 + m.uid) * 2.5 : 0;
      visual.container.y = Math.round(gy - m.y_offset + hoverWave);

      // Elite / Treasure Goblin / Boss ground aura ring + Casting red/gold telegraph border
      visual.eliteAura.clear();
      const isCasting = m.state === "casting" && m.casting_remaining_ms > 0;
      if (isCasting) {
        const flash = 0.5 + 0.45 * Math.sin(this.elapsedSec * 30);
        const warnCol = Math.floor(this.elapsedSec * 16) % 2 === 0 ? 0xf43f5e : 0xfacc15;
        visual.eliteAura
          .ellipse(0, -16 * relScale, 17 * relScale, 19 * relScale)
          .stroke({ color: warnCol, width: 2.5, alpha: flash });
      } else if (m.is_elite && m.elite_trait) {
        const col = ELITE_TRAIT_HEX[m.elite_trait] ?? 0xf97316;
        const pulse = 0.45 + 0.3 * Math.sin(this.elapsedSec * 7 + m.uid);
        visual.eliteAura
          .ellipse(0, -2, 15 * relScale, 4)
          .stroke({ color: col, width: 2, alpha: pulse });
      } else if (m.behavior === "treasure") {
        const pulse = 0.55 + 0.35 * Math.sin(this.elapsedSec * 10);
        visual.eliteAura
          .ellipse(0, -2, 14, 4)
          .stroke({ color: 0xfacc15, width: 2, alpha: pulse });
      } else if (m.is_boss) {
        const pulse = 0.4 + 0.25 * Math.sin(this.elapsedSec * 5);
        visual.eliteAura
          .ellipse(0, -3, 28, 6)
          .stroke({ color: 0xfacc15, width: 2.5, alpha: pulse });
      }

      // Element & Trait Visual Effects directly on Monster Model
      this.drawMonsterElementAura(visual, m, relScale);
      visual.prevX = m.x;

      // 80ms pure white hit flash (or red/gold tint pulse during casting telegraph)
      visual.flashOverlay.clear();
      if (m.hit_flash_ms > 0) {
        visual.sprite.tint = 0xffffff;
        visual.flashOverlay
          .ellipse(0, -16 * relScale, 12 * relScale, 14 * relScale)
          .fill({ color: 0xffffff, alpha: 0.65 });
      } else if (isCasting) {
        visual.sprite.tint = Math.floor(this.elapsedSec * 18) % 2 === 0 ? 0xfca5a5 : 0xfef08a;
      } else {
        visual.sprite.tint = visual.baseTint;
      }

      const hpRatio = Math.max(0, Math.min(1, m.hp / Math.max(1, m.max_hp)));
      const barY = visual.usesPixelSheet
        ? Math.round(-(visual.targetHeightPx + 5))
        : Math.round(-36 * relScale);
      const barW = m.is_boss ? 44 : m.is_elite ? 32 : 26;
      visual.hpBg
        .clear()
        .rect(-barW / 2, barY, barW, 4)
        .fill({ color: 0x090b12, alpha: 0.88 });
      visual.hpFill
        .clear()
        .rect(-barW / 2 + 1, barY + 1, Math.round((barW - 2) * hpRatio), 2)
        .fill({
          color: m.is_boss
            ? 0xfacc15
            : m.behavior === "treasure"
              ? 0xfde047
              : m.is_elite
                ? 0xf97316
                : 0xef4444,
        });

      // Shield HP overlay bar if monster has an active Energy Shield
      visual.shieldFill.clear();
      if (m.shield_hp > 0 && m.max_shield_hp > 0) {
        const sRatio = Math.max(0, Math.min(1, m.shield_hp / m.max_shield_hp));
        visual.shieldFill
          .rect(-barW / 2, barY - 3, Math.round(barW * sRatio), 2)
          .fill({ color: 0x60a5fa, alpha: 0.95 });
      }

      // Priority Sub-label: 1. Casting Skill Telegraph -> 2. Treasure Goblin Timer -> 3. Elite Trait
      if (isCasting && m.casting_skill_name) {
        visual.subLabel.text = `⚠ ${m.casting_skill_name}`;
        visual.subLabel.style.fill = m.casting_skill_kind === "boss_ultimate" ? 0xf43f5e : 0xfde047;
        visual.subLabel.y = barY - (m.shield_hp > 0 ? 5 : 2);
        visual.subLabel.visible = true;
      } else if (m.behavior === "treasure" && m.escape_remaining_ms !== null) {
        visual.subLabel.text = `💰 ${(m.escape_remaining_ms / 1000).toFixed(1)}s`;
        visual.subLabel.style.fill = 0xfde047;
        visual.subLabel.y = barY - 2;
        visual.subLabel.visible = true;
      } else if (m.is_elite && m.elite_trait) {
        const tagMap: Record<EliteTrait, string> = {
          armored: "★ Giáp Sắt",
          enraged: "★ Cuồng Nộ",
          vampiric: "★ Hút Máu",
          swift: "★ Thần Tốc",
        };
        visual.subLabel.text = tagMap[m.elite_trait];
        visual.subLabel.style.fill = ELITE_TRAIT_HEX[m.elite_trait];
        visual.subLabel.y = barY - (m.shield_hp > 0 ? 5 : 2);
        visual.subLabel.visible = true;
      } else {
        visual.subLabel.visible = false;
      }
    }

    for (const [uid, visual] of this.monsterVisuals.entries()) {
      if (!aliveUids.has(uid)) {
        this.monsterLayer.removeChild(visual.container);
        visual.container.destroy({ children: true });
        this.monsterVisuals.delete(uid);
      }
    }
  }

  /**
   * Draws intuitive visual element & trait effects directly onto each Monster model:
   * - Fire / Enraged: rising ember sparks
   * - Ice: orbiting translucent ice shards
   * - Poison / Vampiric: rising purple/toxic bubbles
   * - Armored / Active Shield: front energy shield barrier
   * - Swift: translucent motion afterimage trail while moving
   * - Sakura: drifting pink petals
   */
  private drawMonsterElementAura(mv: MonsterVisual, m: MonsterInstance, relScale: number): void {
    const g = mv.elementAura;
    g.clear();
    const t = this.elapsedSec;
    const faceDir = m.facing === "right" ? 1 : -1;

    // 1. Armored or active Shield -> glowing front energy shield barrier
    if (m.shield_hp > 0 || m.elite_trait === "armored") {
      const sx = faceDir * 13 * relScale;
      const pulse = 0.5 + 0.22 * Math.sin(t * 6 + m.uid);
      safeArc(
        g,
        sx,
        -15 * relScale,
        11 * relScale,
        -Math.PI * 0.42,
        Math.PI * 0.42,
        {
          color: m.shield_hp > 0 ? 0x38bdf8 : 0x60a5fa,
          width: m.shield_hp > 0 ? 2.6 : 1.8,
          alpha: pulse,
        },
        { local: true }
      );
    }

    // 2. Swift -> translucent speed afterimage streaks behind monster while moving
    if (m.elite_trait === "swift" && Math.abs(m.x - mv.prevX) > 0.25) {
      const trailX = -faceDir * 12 * relScale;
      g.beginPath().ellipse(trailX, -15 * relScale, 9 * relScale, 12 * relScale).fill({
        color: 0x22d3ee,
        alpha: 0.24,
      });
      g.beginPath().ellipse(trailX * 1.7, -15 * relScale, 6 * relScale, 9 * relScale).fill({
        color: 0x22d3ee,
        alpha: 0.14,
      });
    }

    // 3. Fire or Enraged -> rising ember sparks
    if (m.element === "fire" || m.elite_trait === "enraged") {
      for (let i = 0; i < 3; i++) {
        const phase = (t * 1.8 + i * 0.37 + m.uid * 0.13) % 1;
        const ex = Math.sin(t * 4 + i * 2.1 + m.uid) * 10 * relScale;
        const ey = -4 - phase * 26 * relScale;
        g.beginPath().rect(ex - 1, ey - 1, 2.5, 2.5).fill({
          color: i % 2 === 0 ? 0xf97316 : 0xfef08a,
          alpha: (1 - phase) * 0.65,
        });
      }
    }

    // 4. Ice -> orbiting translucent cyan ice shards
    if (m.element === "ice") {
      for (let i = 0; i < 3; i++) {
        const ang = t * 2.6 + (i * Math.PI * 2) / 3 + m.uid;
        const ix = Math.cos(ang) * 15 * relScale;
        const iy = -15 * relScale + Math.sin(ang) * 5 * relScale;
        g.beginPath().poly([ix, iy - 3, ix + 2.5, iy, ix, iy + 3, ix - 2.5, iy]).fill({
          color: 0xbae6fd,
          alpha: 0.62,
        });
      }
    }

    // 5. Poison or Vampiric -> rising purple/green venom bubbles
    if (m.element === "poison" || m.elite_trait === "vampiric") {
      const bubbleCol = m.elite_trait === "vampiric" ? 0xf43f5e : 0xa855f7;
      for (let i = 0; i < 2; i++) {
        const phase = (t * 1.4 + i * 0.5 + m.uid * 0.2) % 1;
        const bx = Math.cos(t * 3 + i * 3 + m.uid) * 9 * relScale;
        const by = -6 - phase * 24 * relScale;
        g.beginPath().circle(bx, by, 2.2).stroke({ color: bubbleCol, width: 1.2, alpha: (1 - phase) * 0.65 });
      }
    }

    // 6. Sakura -> drifting light-pink petals around monster
    if (m.element === "sakura") {
      for (let i = 0; i < 2; i++) {
        const ang = t * 2.0 + i * Math.PI + m.uid;
        const px = Math.cos(ang) * 14 * relScale;
        const py = -16 * relScale + Math.sin(ang * 1.3) * 7 * relScale;
        g.beginPath().rect(px, py, 3, 2).fill({ color: 0xfbcfe8, alpha: 0.65 });
      }
    }

    // 7. World Boss Enraged (<25% HP): fiery crimson pulsing outline & rising flames!
    if (m.is_boss && m.boss_enraged) {
      const ragePulse = 0.45 + 0.25 * Math.sin(t * 14);
      g.beginPath().ellipse(0, -18 * relScale, 20 * relScale, 22 * relScale).stroke({
        color: 0xef4444,
        width: 2.5,
        alpha: ragePulse,
      });
      for (let i = 0; i < 4; i++) {
        const phase = (t * 2.4 + i * 0.25) % 1;
        const fx = Math.sin(t * 7 + i * 1.7) * 15 * relScale;
        const fy = -4 - phase * 32 * relScale;
        g.beginPath().circle(fx, fy, (1 - phase) * 3.0 + 1).fill({
          color: i % 2 === 0 ? 0xef4444 : 0xf97316,
          alpha: (1 - phase) * 0.65,
        });
      }
    }

    // 8. Active Weapon Passive Debuffs on Monster (Frost, Poison, Bleed, Armor Break)
    if (m.slow_ms > 0) {
      g.beginPath().ellipse(0, -2, 13 * relScale, 3.5).stroke({ color: 0x38bdf8, width: 1.5, alpha: 0.65 });
    }
    if (m.poison_ms > 0) {
      const pPhase = (t * 2.2 + m.uid * 0.3) % 1;
      g.beginPath().circle(Math.sin(t * 5 + m.uid) * 7, -6 - pPhase * 20, 2.0).fill({
        color: 0x4ade80,
        alpha: (1 - pPhase) * 0.65,
      });
    }
    if (m.bleed_ms > 0) {
      const bPhase = (t * 2.6 + m.uid * 0.5) % 1;
      g.beginPath().rect(Math.cos(t * 6 + m.uid) * 6, -18 + bPhase * 16, 2, 3.2).fill({
        color: 0xe11d48,
        alpha: (1 - bPhase) * 0.7,
      });
    }
    if (m.armor_break_ms > 0) {
      safePolyline(
        g,
        [
          [-6, -24 * relScale],
          [0, -18 * relScale],
          [6, -24 * relScale],
        ],
        { color: 0xfb923c, width: 1.6, alpha: 0.7 },
        { local: true }
      );
    }
  }

  private createMonsterVisual(m: MonsterInstance): MonsterVisual {
    const container = new Container();
    const eliteAura = new Graphics();
    eliteAura.blendMode = "normal";
    const elementAura = new Graphics();
    elementAura.blendMode = "normal";

    const animSet = spriteManager.getMonsterAnim(m.def_id, m.sprite_key, m.is_boss);
    const pixelTex = animSet ? animSet.idle[0] : spriteManager.getMonsterTexture(m.def_id, m.sprite_key, m.is_boss);
    const usesPixelSheet = Boolean(animSet || pixelTex);
    const specScale = animSet?.spec.scale ?? 1.0;
    const targetHeightPx = Math.round(
      (m.is_boss
        ? m.is_tier5_boss || m.boss_enraged
          ? 72
          : 64
        : m.is_elite
          ? 49
          : m.is_mini_split
            ? 28
            : 37) * specScale
    );

    const frames = animSet
      ? animSet.idle
      : pixelTex
        ? [pixelTex]
        : (this.sprites.monsters[m.sprite_key] ?? this.sprites.monsters.slime ?? [spriteManager.getFallbackTexture()]);
    const sprite = new AnimatedSprite(frames);
    sprite.anchor.set(animSet?.spec.anchorX ?? 0.5, animSet?.spec.anchorY ?? 1);
    if (animSet) {
      sprite.animationSpeed = (animSet.spec.fps ?? 8) / 60;
      sprite.play();
    } else if (!usesPixelSheet) {
      sprite.animationSpeed = m.sprite_key === "slime" || m.sprite_key === "slime_king" ? 0.16 : 0.22;
      sprite.play();
    }

    const baseTint = usesPixelSheet ? (m.is_elite ? 0xfff7ed : 0xffffff) : parseTint(m.tint);
    sprite.tint = baseTint;

    const flashOverlay = new Graphics();
    flashOverlay.blendMode = "normal";

    const hpBg = new Graphics();
    const hpFill = new Graphics();
    const shieldFill = new Graphics();
    const bossCrown = new Graphics();
    if (m.is_boss) {
      const relScale = usesPixelSheet ? targetHeightPx / 36 : this.monsterDisplayScale(m) / 0.56;
      const cy = usesPixelSheet ? Math.round(-(targetHeightPx + 10)) : Math.round(-41 * relScale);
      bossCrown
        .rect(-6, cy, 12, 3)
        .rect(-6, cy - 3, 2.5, 3)
        .rect(-1.25, cy - 5, 2.5, 5)
        .rect(3.5, cy - 3, 2.5, 3)
        .fill({ color: 0xfacc15 });
    }

    const subLabel = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "Consolas, monospace",
        fontSize: 8.5,
        fontWeight: "bold",
        fill: 0xfde047,
        stroke: { color: 0x07090f, width: 2.5 },
      }),
    });
    subLabel.anchor.set(0.5, 1);
    subLabel.visible = false;

    container.eventMode = "static";
    container.cursor = "crosshair";
    container.on("pointerdown", () => {
      this.callbacks.onMonsterClick(m.uid);
    });

    container.addChild(
      eliteAura,
      sprite,
      elementAura,
      flashOverlay,
      hpBg,
      hpFill,
      shieldFill,
      bossCrown,
      subLabel
    );
    return {
      container,
      eliteAura,
      elementAura,
      sprite,
      flashOverlay,
      hpBg,
      hpFill,
      shieldFill,
      bossCrown,
      subLabel,
      baseTint,
      scale: m.scale,
      usesPixelSheet,
      animSet,
      animRow: "idle",
      defId: m.def_id,
      spriteKey: m.sprite_key,
      isBoss: m.is_boss,
      targetHeightPx,
      yOffset: m.y_offset,
      recoilX: 0,
      squash: 0,
      prevHp: m.hp,
      prevX: m.x,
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
      visual.baseY = gy - 2;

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
    const beam = new Graphics();
    // Gentle additive glow reserved strictly for Rare+ Loot Beams (alpha <= 0.35)
    beam.blendMode = "add";
    const aura = new Graphics();
    aura.blendMode = "normal";
    const rarityColor = RARITY_HEX[loot.rarity] ?? 0xfacc15;
    aura.circle(0, -9, 8).fill({ color: rarityColor, alpha: 0.25 });

    let pixelTex = null;
    let targetH = 22;
    if (loot.loot.kind === "item") {
      const def = this.itemDefMap.get(loot.loot.item.item_id);
      pixelTex = spriteManager.getItemIconTexture(def);
      targetH = 22;
    } else if (loot.loot.kind === "chest") {
      pixelTex = spriteManager.getIconTexture(UI_ICON_INDEX.gold_chest);
      targetH = 24;
    } else {
      pixelTex = spriteManager.getIconTexture(UI_ICON_INDEX.solar_crest);
      targetH = 18;
    }

    const tex = pixelTex ?? (this.sprites.items[loot.sprite_key] ?? this.sprites.items.coin);
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5, 1);
    if (pixelTex) {
      const s = targetH / Math.max(1, pixelTex.height);
      sprite.scale.set(s);
      sprite.tint = 0xffffff;
    } else {
      sprite.scale.set(0.66);
      sprite.tint = parseTint(loot.tint);
    }

    container.eventMode = "static";
    container.cursor = "pointer";
    container.on("pointerdown", () => {
      this.callbacks.onLootClick(loot.uid);
    });

    container.addChild(beam, aura, sprite);
    const baseY = this.groundY - 2;
    container.y = baseY;
    return {
      container,
      beam,
      aura,
      sprite,
      rarity: loot.rarity,
      baseY,
      seed: Math.random() * 100,
    };
  }

  private drawLootBeam(lv: LootVisual): void {
    lv.beam.clear();
    if (
      lv.rarity !== "rare" &&
      lv.rarity !== "epic" &&
      lv.rarity !== "legendary" &&
      lv.rarity !== "mythic"
    ) {
      return;
    }

    const col = RARITY_HEX[lv.rarity];
    const isMythic = lv.rarity === "mythic";
    const isLeg = lv.rarity === "legendary";
    const isEpic = lv.rarity === "epic";
    // Compact height fits cleanly inside the 110px bottom overlay strip
    const beamH = isMythic ? 90 : isLeg ? 78 : isEpic ? 64 : 50;
    const halfW = isMythic ? 8.0 : isLeg ? 6.5 : isEpic ? 5 : 4;
    const pulse = 0.72 + 0.24 * Math.sin(this.elapsedSec * (isMythic ? 6.0 : 4.5) + lv.seed);

    // Gentle Diablo-style vertical light beam (strictly alpha <= 0.35!)
    lv.beam
      .poly([-halfW, -2, -halfW * 0.28, -beamH, halfW * 0.28, -beamH, halfW, -2])
      .fill({ color: col, alpha: (isMythic ? 0.32 : isLeg ? 0.26 : isEpic ? 0.2 : 0.16) * pulse });
    lv.beam
      .rect(-1.0, -beamH * 0.9, 2.0, beamH * 0.88)
      .fill({ color: isMythic ? 0xfca5a5 : 0xffffff, alpha: (isMythic || isLeg ? 0.34 : 0.24) * pulse });
    lv.beam
      .ellipse(0, -1, halfW + 3, 2.5)
      .stroke({ color: col, width: isMythic ? 1.6 : 1.2, alpha: 0.34 * pulse });

    const glints = isMythic ? 4 : isLeg ? 3 : 2;
    for (let i = 0; i < glints; i++) {
      const p = (this.elapsedSec * 1.05 + i / glints + lv.seed) % 1;
      const gx = Math.sin(this.elapsedSec * 3.6 + i * 2.3 + lv.seed) * (halfW * 0.7);
      const gy = -5 - p * (beamH * 0.85);
      lv.beam.rect(gx - 0.9, gy - 0.9, 1.8, 1.8).fill({ color: 0xffffff, alpha: (1 - p) * 0.35 });
    }
  }

  private handleCombatEvent(ev: CombatEvent): void {
    const yBase = this.groundY - 38;

    if (ev.type === "damage") {
      if (!ev.is_player_hit) {
        const heavyCrit = ev.is_crit || ev.from_click;
        this.spawnSlashVfx(ev.x, this.groundY - 17, heavyCrit);
        this.vfxSystem.spawnHitSparks(ev.x, this.groundY - 17, heavyCrit);
        // Micro Hit-Stop (45ms) on heavy CRIT impacts for crisp combat feel
        if (heavyCrit) {
          this.hitStopSec = Math.max(this.hitStopSec, 0.045);
        }
      }
      const label = ev.is_player_hit
        ? `-${ev.amount}`
        : ev.is_crit
          ? `⚡${ev.amount}!`
          : `${ev.amount}`;
      const color = ev.is_player_hit
        ? 0xf87171
        : ev.from_click || ev.is_crit
          ? 0xfacc15
          : 0xffffff;
      this.spawnFloatingText(
        ev.x,
        yBase,
        label,
        color,
        ev.is_crit ? 15.5 : 11,
        ev.is_crit ? 1.48 : 1.0,
        ev.is_crit && !ev.is_player_hit
      );
    } else if (ev.type === "skill_cast") {
      this.heroRig.triggerAttack(true);
      this.heroCastFlashSec = 0.28;
      this.vfxSystem.spawnSkill(ev.vfx_type, ev.caster_x, ev.target_x, ev.is_ultimate);
      if (ev.label) {
        this.spawnFloatingText(
          ev.caster_x,
          yBase - (ev.is_ultimate ? 22 : 10),
          ev.is_ultimate ? `★ ${ev.label.toUpperCase()} ★` : ev.label,
          ev.is_ultimate ? 0xfde047 : 0x7dd3fc,
          ev.is_ultimate ? 13.5 : 9.5,
          ev.is_ultimate ? 1.32 : 1.0,
          ev.is_ultimate
        );
      }
    } else if (ev.type === "weapon_passive_proc") {
      const pColor: Record<string, number> = {
        frost_strike: 0x38bdf8,
        venom_edge: 0x4ade80,
        chain_lightning: 0xfde047,
        blood_crit: 0xf43f5e,
        armor_break: 0xfb923c,
        bleed_slash: 0xe11d48,
      };
      if (ev.passive === "chain_lightning") {
        this.vfxSystem.spawnSkill("lightning", ev.from_x, ev.target_x, false);
      }
      this.spawnFloatingText(
        ev.target_x,
        yBase - 8,
        ev.label,
        pColor[ev.passive] ?? 0x38bdf8,
        9.5,
        1.1,
        false
      );
    } else if (ev.type === "monster_attack_vfx") {
      this.vfxSystem.spawnSkill("arcane_bolt", ev.from_x, ev.to_x, false);
    } else if (ev.type === "monster_skill_cast") {
      this.vfxSystem.spawnMonsterSkill(
        ev.kind,
        ev.color,
        ev.from_x,
        ev.target_x,
        ev.aoe_radius,
        ev.is_boss_ult,
        ev.element
      );
      if (ev.is_boss_ult) {
        this.spawnFloatingText(
          ev.from_x,
          yBase - 24,
          `🔥 ${ev.skill_name} 🔥`,
          0xf43f5e,
          13.5,
          1.25,
          true
        );
      }
    } else if (ev.type === "loot_picked_up") {
      const color = RARITY_HEX[ev.rarity] ?? 0xfacc15;
      this.spawnFloatingText(ev.x, yBase - 4, ev.label, color, 10.5, 1.05, false);
    } else if (ev.type === "level_up") {
      this.vfxSystem.spawnLevelUpPillar(ev.x);
      this.spawnFloatingText(
        ev.x,
        yBase - 22,
        `★ LEVEL UP! LV.${ev.new_level} ★`,
        0xfde047,
        15,
        1.45,
        true
      );
    } else if (ev.type === "hero_died") {
      this.spawnFloatingText(
        ev.x,
        yBase - 14,
        `☠ TỬ VONG (-${ev.gold_lost}🪙, -2 Threat)`,
        0xf43f5e,
        12,
        1.2,
        false
      );
    } else if (ev.type === "hero_respawned") {
      this.vfxSystem.clearAll();
      this.slashPool.clear();
      this.spawnFloatingText(ev.x, yBase - 10, "HỒI SINH AN TOÀN!", 0x4ade80, 12, 1.15, false);
    } else if (ev.type === "boss_spawned") {
      this.spawnFloatingText(
        ev.x,
        yBase - 26,
        `👑 ${ev.name.toUpperCase()} XUẤT HIỆN!`,
        0xfacc15,
        14,
        1.3,
        true
      );
    } else if (ev.type === "boss_phase") {
      this.vfxSystem.spawnHitSparks(ev.x, this.groundY - 22, true, ev.phase >= 2 ? 0xef4444 : 0x38bdf8, 8);
      this.spawnFloatingText(
        ev.x,
        yBase - 28,
        ev.label,
        ev.phase >= 2 ? 0xf87171 : 0x38bdf8,
        13,
        1.35,
        true
      );
    } else if (ev.type === "auto_potion") {
      this.spawnFloatingText(ev.x, yBase - 12, ev.label, 0x4ade80, 11, 1.18, false);
    } else if (ev.type === "goblin_escaped") {
      this.spawnFloatingText(ev.x, yBase - 8, "Goblin Kho Báu đã trốn thoát!", 0xfbbf24, 10.5, 1.0, false);
    } else if (ev.type === "quest_banner") {
      this.spawnFloatingText(
        ev.x,
        yBase - 20,
        ev.label,
        parseTint(ev.color),
        12,
        1.25,
        true
      );
    } else if (ev.type === "portal_opened") {
      this.spawnFloatingText(
        ev.x,
        yBase - 26,
        `🌀 CỔNG MỞ: ${ev.target_zone_name.toUpperCase()}!`,
        0x67e8f9,
        13,
        1.32,
        true
      );
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    message: string,
    color: number,
    fontSize: number,
    popScale: number,
    isCrit = false
  ): void {
    const node = this.textPool.acquire();
    node.text.text = message;
    node.text.style.fill = color;
    node.text.style.fontSize = fontSize;
    node.text.x = Math.round(x + (Math.random() - 0.5) * 18);
    node.text.y = Math.round(y);
    node.text.alpha = 1;
    node.text.scale.set(isCrit ? 0.5 : popScale);
    node.text.visible = true;
    node.vx = (Math.random() - 0.5) * (isCrit ? 26 : 16);
    node.vy = isCrit ? -64 - Math.random() * 14 : -44 - Math.random() * 12;
    node.life = 0;
    node.maxLife = isCrit ? 0.96 : 0.82;
    node.popScale = popScale;
    node.isCrit = isCrit;
  }

  private spawnSlashVfx(x: number, y: number, isCrit: boolean): void {
    if (!Number.isFinite(x) || x <= 1 || !Number.isFinite(y)) return;
    const node = this.slashPool.acquire();
    node.gfx.clear();
    const enh = this.lastSnapshot?.derived_stats.equipped_weapon_enhance ?? 0;
    const glow = enh >= 15 ? 0xfde047 : isCrit ? 0xf59e0b : 0x7dd3fc;
    const radius = (isCrit ? 11 : 7.5) + (enh >= 15 ? 2.5 : 0);
    safeArc(
      node.gfx,
      0,
      0,
      radius,
      -Math.PI * 0.72,
      Math.PI * 0.38,
      { color: glow, width: isCrit ? 3.2 : 2.2, alpha: 0.58 },
      { local: true }
    );
    safeArc(
      node.gfx,
      0,
      0,
      radius - 0.8,
      -Math.PI * 0.68,
      Math.PI * 0.34,
      { color: 0xf8fafc, width: 1.1, alpha: 0.62 },
      { local: true }
    );
    if (isCrit) {
      safeLine(node.gfx, -7, -7, 7, 7, { color: 0xfef08a, width: 1.4, alpha: 0.6 }, { local: true });
      safeLine(node.gfx, 7, -7, -7, 7, { color: 0xfef08a, width: 1.4, alpha: 0.6 }, { local: true });
    }
    node.gfx.x = Math.round(x);
    node.gfx.y = Math.round(y);
    node.gfx.rotation = (Math.random() - 0.5) * 0.5;
    node.gfx.visible = true;
    node.isCrit = isCrit;
    node.life = 0;
    node.maxLife = isCrit ? 0.2 : 0.14;
  }

  private drawPortalVortex(): void {
    const g = this.portalGfx;
    g.clear();
    if (!this.portalContainer.visible) return;
    const t = this.elapsedSec;
    const pulse = 0.7 + 0.25 * Math.sin(t * 4.5);
    g.beginPath().ellipse(0, -17, 13, 17).fill({ color: 0x3b0764, alpha: 0.45 * pulse });
    g.beginPath().ellipse(0, -17, 11, 15).stroke({ color: 0x38bdf8, width: 2.0, alpha: 0.75 * pulse });
    g.beginPath().ellipse(0, -17, 7, 10).fill({ color: 0x67e8f9, alpha: 0.32 * pulse });
    const a1 = t * 3.2;
    safeArc(
      g,
      0,
      -17,
      10,
      a1,
      a1 + Math.PI * 0.85,
      { color: 0xc084fc, width: 2.0, alpha: 0.85 },
      { local: true }
    );
    safeArc(
      g,
      0,
      -17,
      7,
      -a1 * 1.4,
      -a1 * 1.4 + Math.PI * 0.75,
      { color: 0xe0f2fe, width: 1.4, alpha: 0.8 },
      { local: true }
    );
    g.beginPath().ellipse(0, -1, 15, 3.2).stroke({ color: 0x38bdf8, width: 1.3, alpha: 0.55 * pulse });
  }

  private updateVisualAnimations(dt: number): void {
    this.drawPortalVortex();

    if (this.lastSnapshot) {
      const hero = this.lastSnapshot.player;
      const stats = this.lastSnapshot.derived_stats;
      const useCustomHero = Boolean(this.sprites.customHeroes?.[hero.class_id]);

      if (!useCustomHero) {
        const weapon = hero.equipment.weapon;
        const weaponRarity = weapon ? (this.itemRarityMap.get(weapon.item_id) ?? null) : null;
        const hasBuff =
          (hero.consumables?.atk_buff_remaining_ms ?? 0) > 0 ||
          (hero.consumables?.luck_buff_remaining_ms ?? 0) > 0 ||
          hero.buff_remaining_ms > 0;

        // Update Articulated 8-Layer Pixel-Art Hero & Wing Rig!
        this.heroRig.update(dt, {
          classId: hero.class_id,
          facing: hero.facing,
          anim: hero.anim_state,
          isCasting: this.heroCastFlashSec > 0,
          isHurt: this.lastSnapshot.hero_hit_flash_ms > 0,
          isDead: hero.respawn_remaining_ms > 0,
          level: hero.level,
          hasBuff,
          rageReady: hero.rage >= 99.5 && hero.ultimate_cooldown_ms === 0,
          weaponType: stats.equipped_weapon_type,
          weaponRarity,
          weaponEnhance: stats.equipped_weapon_enhance,
          weaponPassive: stats.equipped_weapon_passive,
          weaponCompatible: stats.weapon_compatible,
          velocityX: this.heroVelocityX,
          rebirthCount: hero.rebirth_count ?? 0,
          advancedClassId: hero.advanced_class ?? null,
          advancedClassAura:
            stats.advanced_class_aura ??
            (hero.advanced_class ? ADV_CLASS_VISUALS[hero.advanced_class]?.aura ?? null : null),
          hasLegendaryGear: stats.has_legendary_gear ?? false,
          hasMythicGear: stats.has_mythic_gear ?? false,
          hasRelic: stats.has_relic ?? false,
          hasSet4Bonus: stats.has_set4_bonus ?? false,
          set4Id: stats.set4_id ?? null,
          equippedWingId: hero.equipped_wing_id ?? null,
          showWingsAura: this.lastSnapshot.vfx_settings.show_wings_aura ?? true,
        });
      } else {
        this.heroSquash = Math.max(0, this.heroSquash - dt * 5.5);
        const breath = this.heroAnim === "idle" ? Math.sin(this.elapsedSec * 4.2) * 0.028 : 0;
        const base = this.heroBaseScale;
        const sx = base * (1 + this.heroSquash * 0.14);
        const sy = base * (1 - this.heroSquash * 0.11 + breath);
        const facing = hero.facing === "right" ? 1 : -1;
        this.heroSprite.scale.set(facing * sx, sy);
      }

      // V7.2 Animate Companion Pet (16 species x 8 evolution stages = 128 pixel-art forms)
      const activePetId = hero.active_pet_id;
      const inPvpArena =
        (this.lastSnapshot.lan_pvp?.mode ?? "pvp") === "pvp" &&
        (this.lastSnapshot.lan_pvp?.phase === "in_match" ||
          this.lastSnapshot.lan_pvp?.phase === "finished");
      if (activePetId && !inPvpArena && hero.respawn_remaining_ms === 0) {
        const petProg = hero.pets?.find((p) => p.id === activePetId && p.unlocked);
        if (petProg) {
          const petDef = this.petDefMap.get(activePetId);
          const stage = petLevelToStage(petProg.level);
          this.petVisual.update(dt, {
            petId: activePetId,
            sheet: petDef?.sheet,
            row: petDef?.row ?? 0,
            stage,
            color: petDef?.color,
            facing: this.lastSnapshot.pet_facing ?? hero.facing,
            x: this.lastSnapshot.pet_x ?? hero.x - 34,
            groundY: this.groundY,
          });
        } else {
          this.petVisual.hide();
        }
      } else {
        this.petVisual.hide();
      }

      // Animate remote LAN PvP / Ghost Opponent rig when visible
      const opp = this.lastSnapshot.lan_pvp?.opponent;
      if (this.opponentContainer.visible && opp) {
        const oppVel = (opp.x - this.prevOppX) * 30;
        this.prevOppX = opp.x;
        const oppClass = (["knight", "archer", "mage", "assassin", "summoner"].includes(opp.class_id)
          ? opp.class_id
          : "knight") as ClassId;
        this.opponentRig.update(dt, {
          classId: oppClass,
          facing: opp.facing,
          anim: opp.anim_state,
          isCasting: false,
          isHurt: false,
          isDead: opp.hp <= 0,
          level: opp.level,
          rebirthCount: opp.rebirth_count ?? 0,
          advancedClassId: opp.advanced_class ?? null,
          hasBuff: false,
          rageReady: opp.rage >= 99.5,
          weaponType: opp.weapon_type,
          weaponRarity: opp.weapon_rarity,
          weaponEnhance: opp.weapon_enhance,
          weaponPassive: null,
          weaponCompatible: true,
          velocityX: oppVel,
          advancedClassAura: opp.advanced_class
            ? ADV_CLASS_VISUALS[opp.advanced_class]?.aura ?? null
            : null,
          hasLegendaryGear: opp.has_legendary ?? false,
          hasMythicGear: opp.has_mythic ?? false,
          hasRelic: opp.has_relic ?? false,
          hasSet4Bonus: opp.has_set4 ?? false,
          equippedWingId: opp.equipped_wing_id ?? null,
          showWingsAura: this.lastSnapshot.vfx_settings.show_wings_aura ?? true,
        });
      }

      // V7.0 Animate up to 3 Co-op Party Teammates fighting alongside Hero in Co-op Dungeons
      const coopPeers =
        this.lastSnapshot.lan_pvp?.mode === "coop" &&
        this.lastSnapshot.lan_pvp?.phase === "in_match"
          ? (this.lastSnapshot.lan_pvp.coop_peers ?? [])
          : [];
      for (let i = 0; i < this.coopPeerVisuals.length; i++) {
        const pv = this.coopPeerVisuals[i];
        const peer = coopPeers[i];
        if (!peer) {
          pv.container.visible = false;
          continue;
        }
        pv.container.visible = true;
        pv.container.x = Math.round(peer.x);
        pv.container.y = this.groundY;
        const pVel = (peer.x - pv.prevX) * 30;
        pv.prevX = peer.x;
        const hpRatio = Math.max(0, Math.min(1, peer.hp / Math.max(1, peer.max_hp)));
        pv.hpFill.clear().rect(-13, -41, Math.round(26 * hpRatio), 2).fill({ color: 0x38bdf8 });
        const rTag = (peer.rebirth_count ?? 0) > 0 ? `[R${peer.rebirth_count}] ` : "";
        pv.nameText.text = `🤝 ${rTag}${peer.name}`;
        if (peer.equipped_title) {
          pv.titleText.text = `«${peer.equipped_title}»`;
          pv.titleText.style.fill = parseTint(peer.equipped_title_color ?? "#facc15");
          pv.titleText.visible = true;
        } else {
          pv.titleText.visible = false;
        }
        const pClass = (["knight", "archer", "mage", "assassin", "summoner"].includes(peer.class_id)
          ? peer.class_id
          : "knight") as ClassId;
        pv.rig.update(dt, {
          classId: pClass,
          facing: peer.facing,
          anim: peer.anim_state,
          isCasting: false,
          isHurt: false,
          isDead: peer.hp <= 0,
          level: peer.level,
          rebirthCount: peer.rebirth_count ?? 0,
          advancedClassId: peer.advanced_class ?? null,
          hasBuff: false,
          rageReady: false,
          weaponType: peer.weapon_type,
          weaponRarity: peer.weapon_rarity,
          weaponEnhance: peer.weapon_enhance,
          weaponPassive: null,
          weaponCompatible: true,
          velocityX: pVel,
          advancedClassAura: peer.advanced_class
            ? ADV_CLASS_VISUALS[peer.advanced_class]?.aura ?? null
            : null,
          hasLegendaryGear: peer.has_legendary ?? false,
          hasMythicGear: peer.has_mythic ?? false,
          hasRelic: peer.has_relic ?? false,
          hasSet4Bonus: peer.has_set4 ?? false,
          equippedWingId: peer.equipped_wing_id ?? null,
          showWingsAura: this.lastSnapshot.vfx_settings.show_wings_aura ?? true,
        });
      }
    }

    // Reuse pre-allocated Map (zero per-frame allocations)
    const monstersByUid = this.monstersByUidMap;
    monstersByUid.clear();
    if (this.lastSnapshot) {
      for (const m of this.lastSnapshot.monsters) monstersByUid.set(m.uid, m);
    }
    for (const [uid, mv] of this.monsterVisuals.entries()) {
      mv.recoilX *= Math.pow(0.001, dt);
      if (Math.abs(mv.recoilX) < 0.2) mv.recoilX = 0;
      mv.squash = Math.max(0, mv.squash - dt * 6.5);

      const m = monstersByUid.get(uid);
      if (m) {
        // Hot-upgrade monster sprite once its v8 4x3 animation sheet finishes background loading
        if (!mv.animSet) {
          const loadedAnim = spriteManager.getMonsterAnim(mv.defId, mv.spriteKey, mv.isBoss);
          if (loadedAnim) {
            mv.animSet = loadedAnim;
            mv.usesPixelSheet = true;
            mv.sprite.anchor.set(loadedAnim.spec.anchorX, loadedAnim.spec.anchorY);
            mv.sprite.textures = loadedAnim.idle;
            mv.sprite.animationSpeed = (loadedAnim.spec.fps ?? 8) / 60;
            mv.sprite.play();
          }
        }
        if (mv.animSet) {
          const desiredRow: "idle" | "run" | "attack" =
            m.state === "attack" || m.state === "casting"
              ? "attack"
              : m.state === "chase" || m.state === "flee"
                ? "run"
                : "idle";
          if (mv.animRow !== desiredRow) {
            mv.animRow = desiredRow;
            mv.sprite.textures = mv.animSet[desiredRow];
            mv.sprite.animationSpeed =
              desiredRow === "attack"
                ? ((mv.animSet.spec.fps ?? 8) * 1.4) / 60
                : (mv.animSet.spec.fps ?? 8) / 60;
            mv.sprite.gotoAndPlay(0);
          }
        }

        const base = mv.usesPixelSheet
          ? mv.targetHeightPx / Math.max(1, mv.sprite.texture.height)
          : this.monsterDisplayScale(m);
        const idleBreath = mv.animSet ? 0 : Math.sin(this.elapsedSec * 4.5 + uid) * 0.028;
        const moving = m.state === "chase" || m.state === "flee";
        const walkHop = !mv.animSet && mv.usesPixelSheet && moving ? Math.abs(Math.sin(this.elapsedSec * 9.5 + uid)) * -2.2 : 0;
        const sx = base * (1 + mv.squash * 0.16);
        const sy = base * (1 - mv.squash * 0.13 + idleBreath);
        mv.sprite.scale.set((m.facing === "right" ? 1 : -1) * sx, sy);
        mv.sprite.y = walkHop;
        mv.container.x = Math.round(m.x + mv.recoilX);
      }
    }

    this.lootBeamAccum += dt;
    const redrawBeams = this.lootBeamAccum >= 0.066;
    if (redrawBeams) {
      this.lootBeamAccum = 0;
    }
    let idx = 0;
    for (const lv of this.lootVisuals.values()) {
      lv.container.y = Math.round(lv.baseY + Math.sin(this.elapsedSec * 5 + idx) * 2.0);
      if (redrawBeams) {
        this.drawLootBeam(lv);
      }
      idx += 1;
    }

    this.textPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = node.life / node.maxLife;
      node.text.x += node.vx * dt;
      node.text.y += node.vy * dt;
      node.vy += (node.isCrit ? 62 : 44) * dt;
      // Elastic spring pop-in for CRIT damage numbers!
      let s: number;
      if (node.isCrit && t < 0.22) {
        const k = t / 0.22;
        s = 0.65 + (node.popScale - 0.65) * Math.sin(k * Math.PI * 0.72);
      } else {
        s = 1 + (node.popScale - 1) * Math.max(0, 1 - t * 3.0);
      }
      node.text.scale.set(s);
      node.text.alpha = t > 0.58 ? Math.max(0, 1 - (t - 0.58) / 0.42) : 1;
      return true;
    });

    this.slashPool.forEachActive((node) => {
      node.life += dt;
      if (node.life >= node.maxLife) return false;
      const t = node.life / node.maxLife;
      const s = 0.8 + t * (node.isCrit ? 0.6 : 0.32);
      node.gfx.scale.set(s);
      node.gfx.alpha = 1 - t;
      return true;
    });
  }
}
