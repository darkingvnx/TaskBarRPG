import { Assets, Spritesheet, Texture, TextureStyle } from "pixi.js";
import { buildPlaceholderSpriteBank, type SpriteBank } from "./placeholderSprites";

export type { SpriteBank };

function ensureNearest(textures: Texture[]): Texture[] {
  for (const t of textures) {
    t.source.scaleMode = "nearest";
  }
  return textures;
}

/**
 * Loads standard PixiJS v8 Texture Atlases (`.json` + `.png`) from `assets/sprites/`
 * (served at `/sprites/` by Vite). Any missing animation or frame gracefully falls back
 * to the built-in procedural 32x32 Pixel Art generator so the app always boots cleanly.
 */
export async function loadSpriteBank(): Promise<SpriteBank> {
  // Enforce pixel-art NEAREST filtering globally in PixiJS v8
  TextureStyle.defaultOptions.scaleMode = "nearest";

  const fallback = buildPlaceholderSpriteBank();

  let heroSheet: Spritesheet | null = null;
  let monsterSheet: Spritesheet | null = null;
  let itemSheet: Spritesheet | null = null;

  try {
    heroSheet = await Assets.load<Spritesheet>("/sprites/hero.json");
  } catch {
    heroSheet = null;
  }
  try {
    monsterSheet = await Assets.load<Spritesheet>("/sprites/monsters.json");
  } catch {
    monsterSheet = null;
  }
  try {
    itemSheet = await Assets.load<Spritesheet>("/sprites/items.json");
  } catch {
    itemSheet = null;
  }

  const hero = {
    idle: heroSheet?.animations?.idle
      ? ensureNearest(heroSheet.animations.idle)
      : fallback.hero.idle,
    run: heroSheet?.animations?.run
      ? ensureNearest(heroSheet.animations.run)
      : fallback.hero.run,
    attack: heroSheet?.animations?.attack
      ? ensureNearest(heroSheet.animations.attack)
      : fallback.hero.attack,
  };

  const monsters: Record<string, Texture[]> = { ...fallback.monsters };
  if (monsterSheet?.animations) {
    for (const [key, frames] of Object.entries(monsterSheet.animations)) {
      if (frames && frames.length > 0) {
        monsters[key] = ensureNearest(frames);
      }
    }
  }

  const items: Record<string, Texture> = { ...fallback.items };
  if (itemSheet?.textures) {
    for (const [frameKey, tex] of Object.entries(itemSheet.textures)) {
      if (!tex) continue;
      tex.source.scaleMode = "nearest";
      const normalized = frameKey.replace(/^item_/, "");
      items[normalized] = tex;
      items[frameKey] = tex;
    }
  }

  return { hero, monsters, items };
}
