import { Assets, Spritesheet, Texture, TextureStyle } from "pixi.js";
import type { ClassId } from "../types";
import {
  buildPlaceholderSpriteBank,
  renderClassAvatarDataUrl,
  type ClassAnimSet,
  type SpriteBank,
} from "./placeholderSprites";

export type { ClassAnimSet, SpriteBank };
export { renderClassAvatarDataUrl };

function ensureNearest(textures: Texture[]): Texture[] {
  for (const t of textures) {
    t.source.scaleMode = "nearest";
  }
  return textures;
}

/**
 * Builds the detailed 48x48 SpriteBank for all 5 classes, 3 summons, monsters, and items.
 * Also supports loading custom AI Texture Atlases from `/sprites/<classId>.json` or `/sprites/items.json`
 * when dropped in via `tools/slice_sprites.py`.
 */
export async function loadSpriteBank(): Promise<SpriteBank> {
  TextureStyle.defaultOptions.scaleMode = "nearest";

  const bank = buildPlaceholderSpriteBank();

  // Optionally override with custom AI-sliced item sheets if present
  try {
    const itemSheet = await Assets.load<Spritesheet>("/sprites/items.json");
    if (itemSheet?.textures) {
      for (const [frameKey, tex] of Object.entries(itemSheet.textures)) {
        if (!tex) continue;
        tex.source.scaleMode = "nearest";
        const normalized = frameKey.replace(/^item_/, "");
        bank.items[normalized] = tex;
        bank.items[frameKey] = tex;
      }
    }
  } catch {
    // Keep procedural 48x48/32x32 sprites
  }

  // Optionally override per-class custom AI sheets if `/sprites/hero_<class>.json` exists
  const classIds: ClassId[] = ["knight", "archer", "mage", "assassin", "summoner"];
  for (const cid of classIds) {
    try {
      const sheet = await Assets.load<Spritesheet>(`/sprites/hero_${cid}.json`);
      if (sheet?.animations?.idle && sheet?.animations?.run && sheet?.animations?.attack) {
        bank.heroes[cid] = {
          idle: ensureNearest(sheet.animations.idle),
          run: ensureNearest(sheet.animations.run),
          attack: ensureNearest(sheet.animations.attack),
        };
      }
    } catch {
      // Use detailed 48x48 procedural sprites for this class
    }
  }

  return bank;
}
