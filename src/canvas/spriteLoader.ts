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

async function tryLoadAtlas(url: string): Promise<Spritesheet | null> {
  try {
    const res = await fetch(url, { method: "HEAD" });
    if (!res.ok) return null;
    const sheet = await Assets.load<Spritesheet>(url);
    return sheet ?? null;
  } catch {
    return null;
  }
}

/**
 * Auto-loads custom Texture Atlases (`.png` + `.json`) dropped by the user into `assets/sprites/`
 * (served at `/sprites/`), automatically prioritizing custom art over the built-in 64x64 procedural sprites:
 * - Heroes: `hero_<class>.json` (knight/archer/mage/assassin/summoner) or shared `hero.json`
 * - Monsters: `monsters.json` (animations: slime/goblin/skeleton) or individual `slime.json`, `goblin.json`, `skeleton.json`
 * - Summons: `summon_wolf.json`, `summon_spirit.json`, `summon_golem.json`
 * - Items: `items.json`
 */
export async function loadSpriteBank(): Promise<SpriteBank> {
  TextureStyle.defaultOptions.scaleMode = "nearest";

  const bank = buildPlaceholderSpriteBank();

  // 1. Custom Items Atlas
  const itemSheet = await tryLoadAtlas("/sprites/items.json");
  if (itemSheet?.textures) {
    for (const [frameKey, tex] of Object.entries(itemSheet.textures)) {
      if (!tex) continue;
      tex.source.scaleMode = "nearest";
      const normalized = frameKey.replace(/^item_/, "");
      bank.items[normalized] = tex;
      bank.items[frameKey] = tex;
    }
  }

  // 2. Shared custom hero.json fallback (if user drops a single custom hero atlas)
  const sharedHero = await tryLoadAtlas("/sprites/hero.json");
  const classIds: ClassId[] = ["knight", "archer", "mage", "assassin", "summoner"];
  for (const cid of classIds) {
    const perClass = await tryLoadAtlas(`/sprites/hero_${cid}.json`);
    const chosen = perClass ?? sharedHero;
    if (chosen?.animations?.idle && chosen?.animations?.run && chosen?.animations?.attack) {
      bank.heroes[cid] = {
        idle: ensureNearest(chosen.animations.idle),
        run: ensureNearest(chosen.animations.run),
        attack: ensureNearest(chosen.animations.attack),
      };
      bank.customHeroes[cid] = true;
    }
  }

  // 3. Custom Monsters Atlases (`monsters.json` or per-monster `<key>.json`)
  const monstersSheet = await tryLoadAtlas("/sprites/monsters.json");
  if (monstersSheet?.animations) {
    for (const [key, frames] of Object.entries(monstersSheet.animations)) {
      if (frames && frames.length > 0) {
        bank.monsters[key] = ensureNearest(frames);
      }
    }
  }
  for (const mKey of ["slime", "goblin", "skeleton"]) {
    const single = await tryLoadAtlas(`/sprites/${mKey}.json`);
    if (single) {
      const animFrames =
        single.animations?.[mKey] ??
        single.animations?.idle ??
        Object.values(single.animations ?? {})[0] ??
        Object.values(single.textures ?? {});
      if (animFrames && animFrames.length > 0) {
        bank.monsters[mKey] = ensureNearest(animFrames);
      }
    }
  }

  // 4. Custom Summon Atlases
  for (const sKey of ["wolf", "spirit", "golem"]) {
    const single = await tryLoadAtlas(`/sprites/summon_${sKey}.json`);
    if (single) {
      const animFrames =
        single.animations?.[sKey] ??
        Object.values(single.animations ?? {})[0] ??
        Object.values(single.textures ?? {});
      if (animFrames && animFrames.length > 0) {
        bank.summons[sKey] = ensureNearest(animFrames);
      }
    }
  }

  return bank;
}
