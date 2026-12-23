import { Texture } from "pixi.js";

export type PixelFinalizeFn = (
  spriteCanvas: HTMLCanvasElement,
  shadowRx: number,
  shadowY?: number
) => Texture;

function makeCanvas64(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function ell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(Math.round(cx), Math.round(cy), rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][], color: string): void {
  if (pts.length < 3) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(Math.round(pts[0][0]), Math.round(pts[0][1]));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(Math.round(pts[i][0]), Math.round(pts[i][1]));
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * High-detail 64x64 biome-themed Pixel Art monster & boss painter.
 * Covers all 6 biomes: Forest, Crystal Cave, Mystic River, Sakura Meadow, Golden Desert, Frosty Peak.
 */
export function buildBiomeMonsterSprites(finalize: PixelFinalizeFn): Record<string, Texture[]> {
  const frames4 = (fn: (f: number) => Texture): Texture[] => [0, 1, 2, 3].map(fn);

  // ==========================================================================
  // 1. RỪNG CỔ THỤ (FOREST): Mushroom, Forest Wolf, Forest Bow Goblin, Slime, Slime King
  // ==========================================================================
  const mushroom = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const hop = f === 2 ? -3 : f === 1 ? 1 : 0;
    const step = [-2, 1, 2, -1][f];
    const y = 16 + hop;
    // Stubby shaded legs
    px(ctx, 23 + step, 47, 6, 11, "#d6c3a5");
    px(ctx, 24 + step, 47, 3, 9, "#fef3c7");
    px(ctx, 35 - step, 47, 6, 11, "#bfa582");
    px(ctx, 36 - step, 47, 3, 9, "#f5e6cc");
    // Rounded cream stalk body
    ell(ctx, 32, y + 26, 12, 12, "#e8d5b7");
    ell(ctx, 29, y + 24, 7, 9, "#fffbeb");
    // Cute forest eyes
    px(ctx, 26, y + 24, 3, 4, "#0f172a");
    px(ctx, 35, y + 24, 3, 4, "#0f172a");
    px(ctx, 26, y + 24, 1, 2, "#86efac");
    px(ctx, 35, y + 24, 1, 2, "#86efac");
    // Domed crimson/amber mushroom cap with 3-tone shading & glowing spots
    ell(ctx, 32, y + 12, 22, 12, "#dc2626");
    ell(ctx, 30, y + 9, 17, 8, "#ef4444");
    ell(ctx, 27, y + 6, 10, 4, "#fca5a5");
    // Glowing cream/green bioluminescent cap spots
    ell(ctx, 21, y + 10, 4, 3, "#fef9c3");
    ell(ctx, 34, y + 6, 4.5, 3, "#ffffff");
    ell(ctx, 44, y + 12, 3.5, 2.5, "#fef08a");
    ell(ctx, 28, y + 14, 3, 2, "#fde047");
    return finalize(c, 15, 60);
  });

  const forest_wolf = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f === 1 || f === 3 ? -2 : 0;
    const stride = [-4, 2, 4, -2][f];
    const tailWag = [-3, 0, 3, 1][f];
    const y = 24 + bob;
    // Flowing bushy wolf tail
    poly(ctx, [[12, y + 12], [5, y + 5 + tailWag], [9, y + 18 + tailWag], [18, y + 17]], "#4b5563");
    poly(ctx, [[8, y + 7 + tailWag], [13, y + 10], [11, y + 14]], "#cbd5e1");
    // Striding legs
    px(ctx, 18 + stride, 46, 5, 12, "#374151");
    px(ctx, 26 - stride, 47, 5, 11, "#64748b");
    px(ctx, 37 - stride, 46, 5, 12, "#374151");
    px(ctx, 43 + stride, 47, 5, 11, "#64748b");
    // Muscular torso (3-tone slate fur)
    ell(ctx, 31, y + 16, 16, 9, "#475569");
    ell(ctx, 29, y + 13, 13, 6, "#64748b");
    ell(ctx, 30, y + 21, 11, 4, "#cbd5e1");
    // Shaggy spiked mane around neck
    poly(ctx, [[32, y + 4], [43, y + 5], [46, y + 17], [34, y + 22], [28, y + 14]], "#334155");
    poly(ctx, [[34, y + 6], [42, y + 8], [41, y + 16], [33, y + 15]], "#94a3b8");
    // Wolf head, pointed ears & snout with fang
    ell(ctx, 46, y + 8, 9, 7, "#64748b");
    ell(ctx, 44, y + 6, 6, 4, "#94a3b8");
    poly(ctx, [[40, y + 2], [43, y - 6], [46, y + 2]], "#475569");
    poly(ctx, [[47, y + 2], [51, y - 5], [52, y + 3]], "#64748b");
    px(ctx, 51, y + 8, 8, 5, "#475569");
    px(ctx, 57, y + 8, 2, 2, "#0f172a"); // nose
    px(ctx, 53, y + 12, 2, 3, "#ffffff"); // fang
    // Glowing amber forest eyes
    px(ctx, 47, y + 6, 3, 3, "#facc15");
    px(ctx, 48, y + 6, 1, 1, "#ffffff");
    return finalize(c, 18, 60);
  });

  const goblin = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f === 1 || f === 3 ? -2 : 0;
    const step = [-3, 1, 3, -1][f];
    const y = 17 + bob;
    // Legs
    px(ctx, 23 + step, 46, 5, 12, "#3f6212");
    px(ctx, 33 - step, 46, 5, 12, "#65a30d");
    // Leaf quiver on back
    px(ctx, 15, y + 15, 6, 14, "#78350f");
    px(ctx, 16, y + 11, 2, 5, "#f8fafc");
    px(ctx, 19, y + 12, 2, 4, "#ef4444");
    // Forest tunic (3-tone)
    ell(ctx, 30, y + 24, 10, 10, "#92400e");
    ell(ctx, 28, y + 22, 6, 7, "#d97706");
    px(ctx, 21, y + 27, 18, 3, "#451a03");
    // Sharp elf/goblin ears
    poly(ctx, [[20, y + 7], [8, y + 4], [19, y + 12]], "#65a30d");
    poly(ctx, [[40, y + 7], [51, y + 4], [41, y + 12]], "#4d7c0f");
    // Rounded head + leafy hood
    ell(ctx, 30, y + 10, 11, 9, "#65a30d");
    ell(ctx, 28, y + 7, 7, 5, "#a3e635");
    ell(ctx, 30, y + 3, 11, 5, "#15803d");
    // Fierce red eyes
    px(ctx, 25, y + 9, 3, 3, "#ef4444");
    px(ctx, 33, y + 9, 3, 3, "#ef4444");
    px(ctx, 26, y + 9, 1, 1, "#fef08a");
    px(ctx, 34, y + 9, 1, 1, "#fef08a");
    // Curved wooden bow + knocked arrow
    const draw = f === 2 ? -2 : 0;
    poly(ctx, [[43, y + 8], [50, y + 16], [51, y + 26], [43, y + 34], [46, y + 24], [46, y + 16]], "#92400e");
    px(ctx, 43, y + 10, 1, 22, "#e2e8f0"); // string
    px(ctx, 40 + draw, y + 20, 16, 2, "#fde68a"); // arrow
    poly(ctx, [[55 + draw, y + 18], [59 + draw, y + 21], [55 + draw, y + 24]], "#cbd5e1");
    return finalize(c, 13, 60);
  });

  const slime = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const rx = [18, 21, 15, 19][f];
    const ry = [14, 11, 17, 13][f];
    const cy = 58 - ry;
    ell(ctx, 32, cy, rx, ry, "#16a34a");
    ell(ctx, 30, cy - 3, rx - 4, ry - 4, "#4ade80");
    ell(ctx, 25, cy - ry * 0.45, 5, 3, "#dcfce7");
    px(ctx, 24, cy, 3, 5, "#0f172a");
    px(ctx, 37, cy, 3, 5, "#0f172a");
    px(ctx, 24, cy, 1, 2, "#ffffff");
    px(ctx, 37, cy, 1, 2, "#ffffff");
    return finalize(c, 16, 60);
  });

  const slime_king = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const rx = [22, 24, 19, 22][f];
    const ry = [17, 14, 20, 16][f];
    const cy = 58 - ry;
    // Royal emerald translucent body
    ell(ctx, 32, cy, rx, ry, "#15803d");
    ell(ctx, 30, cy - 3, rx - 4, ry - 4, "#22c55e");
    ell(ctx, 25, cy - ry * 0.45, 7, 4, "#bbf7d0");
    // Royal fierce eyes + grin
    px(ctx, 23, cy - 1, 4, 5, "#0f172a");
    px(ctx, 37, cy - 1, 4, 5, "#0f172a");
    px(ctx, 24, cy, 2, 2, "#fde047");
    px(ctx, 38, cy, 2, 2, "#fde047");
    // Gleaming Golden Crown with ruby & sapphire gems
    const crownY = cy - ry - 8;
    poly(
      ctx,
      [
        [20, crownY + 11],
        [18, crownY + 1],
        [25, crownY + 6],
        [32, crownY - 2],
        [39, crownY + 6],
        [46, crownY + 1],
        [44, crownY + 11],
      ],
      "#f59e0b"
    );
    px(ctx, 21, crownY + 8, 22, 3, "#fef08a");
    px(ctx, 31, crownY + 4, 3, 3, "#ef4444"); // ruby
    px(ctx, 23, crownY + 6, 2, 2, "#38bdf8"); // sapphire
    px(ctx, 39, crownY + 6, 2, 2, "#38bdf8");
    return finalize(c, 20, 60);
  });

  // ==========================================================================
  // 2. HANG ĐỘNG PHA LÊ (CAVE): Crystal Golem, Crystal Bat, Winged Spiked Crystal Dragon
  // ==========================================================================
  const crystal_golem = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const stomp = f === 2 ? 2 : 0;
    const y = 14 + stomp;
    // Glowing purple/cyan crystal spikes jutting from back & shoulders
    poly(ctx, [[13, y + 14], [7, y + 2], [20, y + 10]], "#a855f7");
    poly(ctx, [[12, y + 12], [9, y + 4], [17, y + 10]], "#e9d5ff");
    poly(ctx, [[44, y + 10], [56, y + 1], [50, y + 16]], "#0284c7");
    poly(ctx, [[46, y + 10], [54, y + 3], [49, y + 13]], "#bae6fd");
    poly(ctx, [[27, y + 4], [32, y - 6], [37, y + 4]], "#c084fc");
    // Angular faceted rock legs
    poly(ctx, [[20, 44], [28, 44], [26, 58], [18, 58]], "#334155");
    poly(ctx, [[36, 44], [44, 44], [46, 58], [38, 58]], "#475569");
    // Faceted stone torso (3-tone slate)
    poly(ctx, [[16, y + 12], [48, y + 12], [44, y + 34], [20, y + 34]], "#334155");
    poly(ctx, [[18, y + 12], [36, y + 12], [32, y + 28], [20, y + 26]], "#64748b");
    // Glowing crystal chest core
    poly(ctx, [[32, y + 16], [38, y + 23], [32, y + 30], [26, y + 23]], "#38bdf8");
    poly(ctx, [[32, y + 19], [35, y + 23], [32, y + 27], [29, y + 23]], "#ffffff");
    // Faceted head + glowing eyes
    poly(ctx, [[23, y + 2], [41, y + 2], [39, y + 12], [25, y + 12]], "#475569");
    px(ctx, 27, y + 6, 3, 3, "#38bdf8");
    px(ctx, 35, y + 6, 3, 3, "#c084fc");
    // Boulder crystal fists
    poly(ctx, [[8, y + 18 + stomp], [17, y + 16], [16, y + 32], [7, y + 30 + stomp]], "#475569");
    poly(ctx, [[47, y + 16], [56, y + 18 - stomp], [57, y + 30 - stomp], [48, y + 32]], "#334155");
    return finalize(c, 17, 60);
  });

  const crystal_bat = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const flap = [-7, -2, 5, 1][f];
    const y = 20 + (f % 2 === 0 ? -2 : 2);
    // Faceted crystal wings
    poly(ctx, [[24, y + 10], [4, y + flap], [9, y + 16 + flap], [18, y + 14], [24, y + 18]], "#0284c7");
    poly(ctx, [[23, y + 11], [9, y + 3 + flap], [13, y + 12 + flap]], "#7dd3fc");
    poly(ctx, [[40, y + 10], [60, y + flap], [55, y + 16 + flap], [46, y + 14], [40, y + 18]], "#7e22ce");
    poly(ctx, [[41, y + 11], [55, y + 3 + flap], [51, y + 12 + flap]], "#d8b4fe");
    // Body & crystal horn ears
    ell(ctx, 32, y + 12, 9, 9, "#1e293b");
    ell(ctx, 30, y + 10, 6, 6, "#475569");
    poly(ctx, [[25, y + 5], [23, y - 4], [29, y + 4]], "#38bdf8");
    poly(ctx, [[39, y + 5], [41, y - 4], [35, y + 4]], "#c084fc");
    px(ctx, 28, y + 11, 3, 3, "#f43f5e");
    px(ctx, 34, y + 11, 3, 3, "#f43f5e");
    return finalize(c, 11, 60);
  });

  const dragon = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const flap = [-7, -1, 6, 0][f];
    const y = 13 + (f % 2 === 0 ? -2 : 2);
    // Wide spread crystalline wings
    poly(ctx, [[24, y + 18], [2, y + 2 + flap], [6, y + 24 + flap], [16, y + 20], [22, y + 28]], "#0369a1");
    poly(ctx, [[22, y + 18], [8, y + 6 + flap], [11, y + 18 + flap]], "#38bdf8");
    poly(ctx, [[40, y + 18], [62, y + 2 + flap], [58, y + 24 + flap], [48, y + 20], [42, y + 28]], "#6d28d9");
    poly(ctx, [[42, y + 18], [56, y + 6 + flap], [53, y + 18 + flap]], "#c084fc");
    // Spiked crystal tail curving behind
    poly(ctx, [[22, y + 36], [10, y + 42], [4, y + 35], [12, y + 46], [26, y + 42]], "#0284c7");
    poly(ctx, [[4, y + 35], [2, y + 30], [9, y + 36]], "#bae6fd");
    // Armored dragon torso + glowing crystal heart
    ell(ctx, 32, y + 28, 12, 13, "#0369a1");
    ell(ctx, 30, y + 26, 8, 10, "#38bdf8");
    poly(ctx, [[32, y + 21], [37, y + 27], [32, y + 33], [27, y + 27]], "#e0f2fe");
    // Horned dragon head
    poly(ctx, [[23, y + 4], [41, y + 4], [44, y + 14], [32, y + 19], [20, y + 14]], "#0284c7");
    poly(ctx, [[24, y + 6], [37, y + 6], [36, y + 14], [25, y + 13]], "#7dd3fc");
    poly(ctx, [[23, y + 5], [17, y - 5], [27, y + 3]], "#facc15");
    poly(ctx, [[41, y + 5], [47, y - 5], [37, y + 3]], "#facc15");
    px(ctx, 26, y + 10, 3, 3, "#fef08a");
    px(ctx, 35, y + 10, 3, 3, "#fef08a");
    return finalize(c, 20, 60);
  });

  // ==========================================================================
  // 3. SÔNG NƯỚC HUYỀN BÍ (RIVER): River Crab (Claws + Fin), Merfolk, Sinuous Leviathan
  // ==========================================================================
  const river_crab = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f % 2 === 0 ? 0 : -2;
    const snap = f === 2 ? -3 : 0;
    const y = 26 + bob;
    // Skittering aqua crab legs
    for (let i = 0; i < 3; i++) {
      const legWave = ((f + i) % 2) * 2;
      px(ctx, 13 + i * 5, 48 + legWave, 3, 10, "#0e7490");
      px(ctx, 48 - i * 5, 48 - legWave, 3, 10, "#0e7490");
    }
    // Sharp dorsal fin on top of shell
    poly(ctx, [[24, y + 6], [32, y - 7], [40, y + 6]], "#22d3ee");
    poly(ctx, [[27, y + 5], [32, y - 4], [35, y + 5]], "#cffafe");
    // Armored aqua-scaled shell
    ell(ctx, 32, y + 15, 17, 11, "#0e7490");
    ell(ctx, 30, y + 12, 13, 7, "#06b6d4");
    ell(ctx, 27, y + 10, 7, 3, "#67e8f9");
    // Sharp snapping crescent pincers (left & right)
    poly(ctx, [[15, y + 14], [4, y + 6 + snap], [11, y + 2 + snap], [14, y + 9], [7, y + 13], [16, y + 20]], "#0891b2");
    poly(ctx, [[49, y + 14], [60, y + 6 + snap], [53, y + 2 + snap], [50, y + 9], [57, y + 13], [48, y + 20]], "#0891b2");
    px(ctx, 6, y + 6 + snap, 4, 2, "#a5f3fc");
    px(ctx, 54, y + 6 + snap, 4, 2, "#a5f3fc");
    // Stalk eyes
    px(ctx, 25, y + 12, 3, 4, "#fef08a");
    px(ctx, 36, y + 12, 3, 4, "#fef08a");
    px(ctx, 26, y + 13, 1, 2, "#0f172a");
    px(ctx, 37, y + 13, 1, 2, "#0f172a");
    return finalize(c, 18, 60);
  });

  const river_merfolk = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const floatY = 14 + Math.round(Math.sin((f / 4) * Math.PI * 2) * 3);
    // Flowing aqua dorsal fin & serpent lower tail
    poly(ctx, [[24, floatY + 26], [38, floatY + 26], [35, floatY + 42], [22, floatY + 44], [28, floatY + 34]], "#0e7490");
    poly(ctx, [[27, floatY + 28], [34, floatY + 28], [32, floatY + 38]], "#22d3ee");
    // Scaled torso & fin ears
    ell(ctx, 31, floatY + 20, 9, 10, "#0891b2");
    ell(ctx, 29, floatY + 18, 6, 7, "#67e8f9");
    poly(ctx, [[21, floatY + 8], [13, floatY + 4], [20, floatY + 14]], "#22d3ee");
    poly(ctx, [[41, floatY + 8], [49, floatY + 4], [42, floatY + 14]], "#22d3ee");
    // Head + fin crest
    ell(ctx, 31, floatY + 9, 9, 8, "#06b6d4");
    poly(ctx, [[28, floatY + 2], [31, floatY - 6], [35, floatY + 2]], "#a5f3fc");
    px(ctx, 27, floatY + 8, 3, 3, "#fef08a");
    px(ctx, 34, floatY + 8, 3, 3, "#fef08a");
    // Glowing water trident
    px(ctx, 48, floatY + 4, 3, 32, "#67e8f9");
    px(ctx, 44, floatY + 2, 11, 3, "#e0f2fe");
    px(ctx, 44, floatY - 3, 2, 6, "#ffffff");
    px(ctx, 48, floatY - 5, 3, 8, "#ffffff");
    px(ctx, 53, floatY - 3, 2, 6, "#ffffff");
    return finalize(c, 13, 60);
  });

  const leviathan = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const wave = [-3, 0, 3, 0][f];
    const fin = [-4, 0, 4, 0][f];
    // Sinuous S-curved serpent body
    ell(ctx, 18, 42 + wave, 12, 8, "#0e7490");
    ell(ctx, 32, 36 - wave, 14, 9, "#0891b2");
    ell(ctx, 46, 44 + wave, 11, 7, "#0e7490");
    ell(ctx, 31, 34 - wave, 10, 5, "#22d3ee");
    // Tall sea-serpent neck & dorsal fin frills
    ell(ctx, 32, 22, 10, 12, "#155e75");
    ell(ctx, 30, 20, 6, 9, "#06b6d4");
    poly(ctx, [[21, 14], [9, 10 + fin], [13, 25 + fin], [22, 24]], "#67e8f9");
    poly(ctx, [[43, 14], [55, 10 - fin], [51, 25 - fin], [42, 24]], "#67e8f9");
    // Crowned abyssal serpent head + fangs
    poly(ctx, [[22, 7], [42, 7], [44, 18], [32, 22], [20, 18]], "#0e7490");
    poly(ctx, [[24, 9], [38, 9], [36, 16], [26, 16]], "#22d3ee");
    px(ctx, 25, 12, 4, 3, "#facc15");
    px(ctx, 35, 12, 4, 3, "#facc15");
    px(ctx, 25, 18, 2, 4, "#ffffff");
    px(ctx, 37, 18, 2, 4, "#ffffff");
    // Swirling foamy water wave ring at base
    ell(ctx, 32, 54, 24, 5, "#38bdf8");
    ell(ctx, 26 + wave, 52, 10, 3, "#e0f2fe");
    ell(ctx, 42 - wave, 53, 8, 2.5, "#ffffff");
    return finalize(c, 24, 60);
  });

  // ==========================================================================
  // 4. THẢO NGUYÊN ANH ĐÀO (SAKURA): Fox-Masked Spirit, Blossom Wood Spirit, 9-Tailed Kitsune
  // ==========================================================================
  const kitsune_mask = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f === 1 || f === 3 ? -2 : 0;
    const step = [-3, 1, 3, -1][f];
    const y = 16 + bob;
    // Fluffy pink-white fox tail behind
    poly(ctx, [[19, y + 26], [7, y + 18 + step], [11, y + 32], [22, y + 32]], "#f9a8d4");
    poly(ctx, [[9, y + 20 + step], [14, y + 24], [11, y + 27]], "#ffffff");
    // Layered shrine kimono robe
    poly(ctx, [[21, y + 18], [43, y + 18], [46, 56], [18, 56]], "#be185d");
    poly(ctx, [[24, y + 19], [39, y + 19], [40, 54], [23, 54]], "#f472b6");
    px(ctx, 22, y + 29, 20, 4, "#fef08a"); // gold obi sash
    // Crisp White & Crimson Kitsune Fox Mask
    poly(ctx, [[21, y + 4], [43, y + 4], [41, y + 16], [32, y + 20], [23, y + 16]], "#f8fafc");
    poly(ctx, [[22, y + 5], [20, y - 5], [29, y + 4]], "#ffffff");
    poly(ctx, [[42, y + 5], [44, y - 5], [35, y + 4]], "#ffffff");
    poly(ctx, [[23, y + 4], [22, y - 2], [27, y + 4]], "#f43f5e");
    poly(ctx, [[41, y + 4], [42, y - 2], [37, y + 4]], "#f43f5e");
    // Crimson mask markings & glowing eyes
    px(ctx, 25, y + 10, 4, 2, "#e11d48");
    px(ctx, 35, y + 10, 4, 2, "#e11d48");
    px(ctx, 26, y + 11, 2, 2, "#0f172a");
    px(ctx, 36, y + 11, 2, 2, "#0f172a");
    // Floating pink sakura petals
    px(ctx, 10 + f * 2, y + 8, 3, 2, "#fbcfe8");
    px(ctx, 51 - f * 2, y + 22, 3, 2, "#f9a8d4");
    return finalize(c, 14, 60);
  });

  const sakura_spirit = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const floatY = 16 + Math.round(Math.sin((f / 4) * Math.PI * 2) * 3);
    // Wooden spirit body + carved spirit mask
    ell(ctx, 32, floatY + 18, 12, 13, "#7c4d3b");
    ell(ctx, 30, floatY + 16, 8, 9, "#a16850");
    // Branching blossom antlers
    poly(ctx, [[24, floatY + 8], [14, floatY - 3], [19, floatY + 8]], "#7c4d3b");
    poly(ctx, [[40, floatY + 8], [50, floatY - 3], [45, floatY + 8]], "#7c4d3b");
    ell(ctx, 15, floatY - 2, 5, 4, "#f9a8d4");
    ell(ctx, 49, floatY - 2, 5, 4, "#fbcfe8");
    ell(ctx, 32, floatY + 4, 6, 4, "#f472b6");
    // Glowing spirit eyes
    px(ctx, 27, floatY + 15, 3, 4, "#fef08a");
    px(ctx, 35, floatY + 15, 3, 4, "#fef08a");
    // Orbiting pink petals
    const ox = Math.round(Math.cos(f * 1.5) * 16);
    px(ctx, 32 + ox, floatY + 26, 4, 3, "#fbcfe8");
    px(ctx, 32 - ox, floatY + 10, 4, 3, "#f9a8d4");
    return finalize(c, 12, 60);
  });

  const sakura_boss = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const sway = [-3, 0, 3, 0][f];
    const y = 14 + (f % 2 === 0 ? -1 : 1);
    // Radiant fanned Nine Tails behind body
    for (let t = -2; t <= 2; t++) {
      const ang = t * 0.42 + sway * 0.04;
      const tx = 32 + Math.sin(ang) * 26;
      const ty = y + 26 - Math.cos(ang) * 22;
      poly(
        ctx,
        [[32, y + 32], [tx - 4, ty], [tx + 4, ty], [32, y + 38]],
        t % 2 === 0 ? "#f472b6" : "#fbcfe8"
      );
      ell(ctx, tx, ty, 4, 4, "#ffffff");
    }
    // Regal fox-spirit body
    ell(ctx, 32, y + 32, 13, 12, "#fdf2f8");
    ell(ctx, 32, y + 34, 9, 9, "#f9a8d4");
    // Ornate Kitsune head & golden crest
    poly(ctx, [[21, y + 10], [43, y + 10], [40, y + 23], [32, y + 27], [24, y + 23]], "#ffffff");
    poly(ctx, [[22, y + 11], [18, y - 2], [29, y + 9]], "#f472b6");
    poly(ctx, [[42, y + 11], [46, y - 2], [35, y + 9]], "#f472b6");
    px(ctx, 25, y + 16, 4, 3, "#e11d48");
    px(ctx, 35, y + 16, 4, 3, "#e11d48");
    px(ctx, 30, y + 9, 4, 4, "#facc15"); // golden forehead seal
    return finalize(c, 22, 60);
  });

  // ==========================================================================
  // 5. SA MẠC HOÀNG KIM (DESERT): Bandaged Mummy, Venom Scorpion, Golden Pharaoh Sphinx
  // ==========================================================================
  const mummy = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f === 1 || f === 3 ? -1 : 1;
    const step = [-3, 1, 3, -1][f];
    const y = 14 + bob;
    // Bandaged legs
    px(ctx, 23 + step, 45, 6, 13, "#d6c29f");
    px(ctx, 35 - step, 45, 6, 13, "#e7d8be");
    // Fluttering loose linen bandage strips
    px(ctx, 13 - step, y + 20, 10, 3, "#fef3c7");
    px(ctx, 11 + step, y + 27, 11, 2, "#d6c29f");
    // Bandaged torso with criss-cross wrappings
    px(ctx, 21, y + 17, 22, 18, "#d6c29f");
    for (let r = 0; r < 5; r++) {
      px(ctx, 21, y + 18 + r * 3, 22, 2, r % 2 === 0 ? "#fef3c7" : "#bfa37a");
    }
    // Golden desert collar
    px(ctx, 22, y + 16, 20, 3, "#f59e0b");
    px(ctx, 27, y + 16, 10, 2, "#38bdf8");
    // Wrapped head + glowing golden eyes
    ell(ctx, 32, y + 9, 10, 9, "#e7d8be");
    px(ctx, 22, y + 6, 20, 2, "#fef3c7");
    px(ctx, 22, y + 12, 20, 2, "#bfa37a");
    px(ctx, 24, y + 8, 16, 4, "#1e1b18");
    px(ctx, 26, y + 9, 3, 2, "#facc15");
    px(ctx, 35, y + 9, 3, 2, "#facc15");
    // Outstretched wrapped arms
    px(ctx, 42, y + 19, 12, 5, "#e7d8be");
    px(ctx, 43, y + 20, 10, 2, "#fef3c7");
    return finalize(c, 14, 60);
  });

  const scorpion = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f % 2 === 0 ? 0 : -2;
    const sting = f === 2 ? 4 : 0;
    const y = 26 + bob;
    // Scuttling legs
    for (let i = 0; i < 3; i++) {
      const s = ((f + i) % 2) * 2;
      px(ctx, 18 + i * 7, 48 + s, 3, 10, "#92400e");
    }
    // Curved segmented scorpion tail arcing over back with venomous stinger!
    ell(ctx, 14, y + 14, 6, 5, "#b45309");
    ell(ctx, 11, y + 5, 5, 5, "#d97706");
    ell(ctx, 17, y - 3, 5, 4, "#f59e0b");
    ell(ctx, 26 + sting, y - 5, 5, 4, "#fbbf24");
    poly(ctx, [[29 + sting, y - 7], [38 + sting, y - 2], [29 + sting, y - 1]], "#a855f7"); // glowing venom stinger
    px(ctx, 35 + sting, y - 3, 2, 2, "#f0abfc");
    // Segmented golden-amber body
    ell(ctx, 31, y + 17, 15, 8, "#b45309");
    ell(ctx, 33, y + 14, 12, 6, "#f59e0b");
    ell(ctx, 36, y + 12, 7, 3, "#fde68a");
    // Snapping front claws
    poly(ctx, [[44, y + 14], [56, y + 8], [59, y + 14], [50, y + 16], [58, y + 20], [44, y + 21]], "#d97706");
    px(ctx, 41, y + 14, 3, 3, "#ef4444");
    return finalize(c, 18, 60);
  });

  const sphinx = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const wing = [-4, 0, 4, 0][f];
    const y = 13 + (f % 2 === 0 ? -1 : 1);
    // Golden feathered wings
    poly(ctx, [[20, y + 24], [3, y + 10 + wing], [8, y + 28 + wing], [22, y + 32]], "#f59e0b");
    poly(ctx, [[19, y + 24], [8, y + 15 + wing], [12, y + 25 + wing]], "#fef08a");
    poly(ctx, [[44, y + 24], [61, y + 10 + wing], [56, y + 28 + wing], [42, y + 32]], "#f59e0b");
    poly(ctx, [[45, y + 24], [56, y + 15 + wing], [52, y + 25 + wing]], "#fef08a");
    // Lion body & golden paws
    ell(ctx, 32, y + 36, 15, 10, "#d97706");
    ell(ctx, 30, y + 33, 11, 7, "#fbbf24");
    px(ctx, 19, 51, 9, 7, "#f59e0b");
    px(ctx, 36, 51, 9, 7, "#f59e0b");
    // Pharaoh Nemes headdress (blue & gold stripes)
    poly(ctx, [[18, y + 14], [46, y + 14], [49, y + 31], [15, y + 31]], "#1d4ed8");
    px(ctx, 18, y + 18, 28, 3, "#facc15");
    px(ctx, 17, y + 24, 30, 3, "#facc15");
    // Face & gleaming Golden Ancient Crown
    ell(ctx, 32, y + 17, 9, 8, "#fcd34d");
    px(ctx, 27, y + 16, 3, 2, "#06b6d4");
    px(ctx, 34, y + 16, 3, 2, "#06b6d4");
    poly(ctx, [[21, y + 12], [23, y + 1], [32, y - 3], [41, y + 1], [43, y + 12]], "#f59e0b");
    px(ctx, 24, y + 8, 16, 3, "#fef08a");
    px(ctx, 30, y + 2, 4, 5, "#ef4444"); // solar ruby
    return finalize(c, 22, 60);
  });

  // ==========================================================================
  // 6. ĐỈNH TUYẾT BĂNG GIÁ (FROST): Frost Brute (Ice Spikes + Cyan Eyes), Ice Wisp, Frost Wyrm
  // ==========================================================================
  const frost_brute = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const bob = f === 1 || f === 3 ? -2 : 0;
    const step = [-3, 1, 3, -1][f];
    const y = 14 + bob;
    // Jagged translucent ice spikes bursting from back & shoulders
    poly(ctx, [[16, y + 16], [7, y + 2], [22, y + 11]], "#7dd3fc");
    poly(ctx, [[14, y + 14], [10, y + 5], [19, y + 11]], "#ffffff");
    poly(ctx, [[42, y + 11], [56, y + 2], [48, y + 16]], "#7dd3fc");
    poly(ctx, [[45, y + 11], [53, y + 5], [47, y + 14]], "#ffffff");
    poly(ctx, [[27, y + 3], [32, y - 7], [37, y + 3]], "#bae6fd");
    // Armored ice legs & torso
    px(ctx, 22 + step, 45, 7, 13, "#0369a1");
    px(ctx, 35 - step, 45, 7, 13, "#0284c7");
    poly(ctx, [[18, y + 14], [46, y + 14], [43, y + 34], [21, y + 34]], "#0284c7");
    poly(ctx, [[20, y + 14], [36, y + 14], [33, y + 29], [21, y + 28]], "#38bdf8");
    px(ctx, 24, y + 16, 16, 4, "#e0f2fe");
    // Horned glacial helm + glowing electric cyan eyes
    ell(ctx, 32, y + 8, 10, 8, "#0369a1");
    ell(ctx, 30, y + 6, 7, 5, "#7dd3fc");
    px(ctx, 25, y + 7, 14, 4, "#082f49");
    px(ctx, 27, y + 8, 3, 2, "#38bdf8");
    px(ctx, 34, y + 8, 3, 2, "#38bdf8");
    px(ctx, 28, y + 8, 1, 1, "#ffffff");
    px(ctx, 35, y + 8, 1, 1, "#ffffff");
    // Frost halberd/blade
    px(ctx, 47, y + 8, 4, 28, "#bae6fd");
    poly(ctx, [[47, y + 6], [57, y + 12], [49, y + 20]], "#ffffff");
    return finalize(c, 16, 60);
  });

  const ice_wisp = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const floatY = 18 + Math.round(Math.sin((f / 4) * Math.PI * 2) * 3);
    // 6-point snowflake ice core
    poly(ctx, [[32, floatY], [44, floatY + 12], [32, floatY + 24], [20, floatY + 12]], "#38bdf8");
    poly(ctx, [[32, floatY + 4], [40, floatY + 12], [32, floatY + 20], [24, floatY + 12]], "#e0f2fe");
    poly(ctx, [[32, floatY + 7], [36, floatY + 12], [32, floatY + 17], [28, floatY + 12]], "#ffffff");
    // Glowing cyan eyes
    px(ctx, 28, floatY + 11, 3, 3, "#0284c7");
    px(ctx, 34, floatY + 11, 3, 3, "#0284c7");
    // Orbiting translucent ice shards
    const ox = Math.round(Math.cos(f * 1.57) * 16);
    poly(ctx, [[32 + ox, floatY + 4], [35 + ox, floatY + 10], [32 + ox, floatY + 16], [29 + ox, floatY + 10]], "#bae6fd");
    poly(ctx, [[32 - ox, floatY + 14], [35 - ox, floatY + 20], [32 - ox, floatY + 26], [29 - ox, floatY + 20]], "#7dd3fc");
    return finalize(c, 11, 60);
  });

  const frost_wyrm = frames4((f) => {
    const [c, ctx] = makeCanvas64();
    const flap = [-7, -1, 6, 0][f];
    const y = 12 + (f % 2 === 0 ? -2 : 2);
    // Jagged frost wings
    poly(ctx, [[24, y + 18], [2, y + 2 + flap], [6, y + 25 + flap], [17, y + 20], [22, y + 28]], "#0284c7");
    poly(ctx, [[22, y + 18], [7, y + 6 + flap], [12, y + 20 + flap]], "#bae6fd");
    poly(ctx, [[40, y + 18], [62, y + 2 + flap], [58, y + 25 + flap], [47, y + 20], [42, y + 28]], "#0284c7");
    poly(ctx, [[42, y + 18], [57, y + 6 + flap], [52, y + 20 + flap]], "#e0f2fe");
    // Spiked glacial tail
    poly(ctx, [[22, y + 36], [9, y + 43], [4, y + 36], [12, y + 48], [27, y + 43]], "#38bdf8");
    // Frost-armored body + bright cyan core
    ell(ctx, 32, y + 29, 12, 13, "#0369a1");
    ell(ctx, 30, y + 27, 8, 10, "#7dd3fc");
    poly(ctx, [[32, y + 20], [37, y + 27], [32, y + 34], [27, y + 27]], "#ffffff");
    // Crowned ice horns & glowing azure eyes
    poly(ctx, [[22, y + 5], [42, y + 5], [44, y + 15], [32, y + 20], [20, y + 15]], "#0284c7");
    poly(ctx, [[24, y + 7], [38, y + 7], [36, y + 15], [26, y + 14]], "#bae6fd");
    poly(ctx, [[22, y + 5], [16, y - 6], [27, y + 3]], "#e0f2fe");
    poly(ctx, [[42, y + 5], [48, y - 6], [37, y + 3]], "#e0f2fe");
    px(ctx, 26, y + 11, 3, 3, "#38bdf8");
    px(ctx, 35, y + 11, 3, 3, "#38bdf8");
    px(ctx, 27, y + 11, 1, 1, "#ffffff");
    px(ctx, 36, y + 11, 1, 1, "#ffffff");
    return finalize(c, 22, 60);
  });

  // Legacy aliases kept for backwards compatibility
  const skeleton = mummy;
  const wisp = sakura_spirit;
  const bat = crystal_bat;

  return {
    mushroom,
    forest_wolf,
    goblin,
    slime,
    slime_king,
    crystal_golem,
    crystal_bat,
    dragon,
    river_crab,
    river_merfolk,
    leviathan,
    kitsune_mask,
    sakura_spirit,
    sakura_boss,
    mummy,
    scorpion,
    sphinx,
    frost_brute,
    ice_wisp,
    frost_wyrm,
    skeleton,
    wisp,
    bat,
  };
}
