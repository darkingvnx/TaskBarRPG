import { CanvasSource, Texture, TextureStyle } from "pixi.js";

export interface AssetSheetSpec {
  path: string;
  cols: number;
  rows: number;
  anchorX: number;
  anchorY: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  fps?: number;
}

export interface PetManifestEntry {
  eggIndex: number;
  baby: AssetSheetSpec;
  adult: AssetSheetSpec;
}

export interface BiomeBgManifestEntry {
  far: AssetSheetSpec;
  ground: AssetSheetSpec;
  full: AssetSheetSpec;
}

export interface AssetManifestData {
  version: string;
  scaleMode: "nearest" | "linear";
  classes: Record<string, AssetSheetSpec>;
  monsters: Record<string, AssetSheetSpec>;
  pets: Record<string, PetManifestEntry>;
  wings: Record<string, AssetSheetSpec>;
  vfx: Record<string, AssetSheetSpec>;
  chests: Record<string, AssetSheetSpec>;
  sheets: Record<string, AssetSheetSpec>;
  backgrounds: Record<string, BiomeBgManifestEntry>;
}

export interface Animated4x3Set {
  idle: Texture[];
  run: Texture[];
  attack: Texture[];
  allFrames: Texture[];
  frameWidth: number;
  frameHeight: number;
  spec: AssetSheetSpec;
  previewCanvas: HTMLCanvasElement;
}

export interface GridSheetSet {
  cells: Texture[];
  canvases: HTMLCanvasElement[];
  spec: AssetSheetSpec;
}

export interface BiomeTextureSet {
  far: Texture | null;
  ground: Texture | null;
  full: Texture | null;
}

/**
 * Generates a visible high-contrast 32x32 pixel-art placeholder texture so missing assets
 * NEVER crash PixiJS and are immediately diagnosable during development.
 */
function createFallbackPlaceholderTexture(): Texture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#ec4899" : "#18181b";
        ctx.fillRect(x * 8, y * 8, 8, 8);
      }
    }
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 30, 30);
  }
  const src = new CanvasSource({
    resource: c,
    scaleMode: "nearest",
    antialias: false,
    autoGenerateMipmaps: false,
  });
  return new Texture({ source: src });
}

function loadHtmlImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function makeNearestTexture(canvas: HTMLCanvasElement): Texture {
  const src = new CanvasSource({
    resource: canvas,
    scaleMode: "nearest",
    antialias: false,
    autoGenerateMipmaps: false,
  });
  return new Texture({ source: src });
}

/**
 * Slices a 4x3 animation sheet while preserving a UNIFIED SHARED BASELINE across all 12 frames.
 * - Computes a single tight union bounding box across all cells so feet NEVER bounce or jitter
 *   between Idle / Run / Attack frames when anchored at (anchorX=0.5, anchorY=1.0).
 * - Preserves exact nearest-neighbor crispness.
 */
function slice4x3WithSharedBaseline(
  img: HTMLImageElement,
  spec: AssetSheetSpec
): Animated4x3Set {
  const cols = Math.max(1, spec.cols || 4);
  const rows = Math.max(1, spec.rows || 3);
  const cellW = Math.floor(img.naturalWidth / cols);
  const cellH = Math.floor(img.naturalHeight / rows);

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = img.naturalWidth;
  srcCanvas.height = img.naturalHeight;
  const sctx = srcCanvas.getContext("2d", { willReadFrequently: true })!;
  sctx.imageSmoothingEnabled = false;
  sctx.drawImage(img, 0, 0);

  // Compute union bounding box across all non-empty cells to lock shared baseline
  let minX = cellW;
  let minY = cellH;
  let maxX = 0;
  let maxY = 0;
  let foundAny = false;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const data = sctx.getImageData(c * cellW, r * cellH, cellW, cellH).data;
      for (let y = 0; y < cellH; y++) {
        const rowOff = y * cellW;
        for (let x = 0; x < cellW; x++) {
          if (data[(rowOff + x) * 4 + 3] > 18) {
            foundAny = true;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    }
  }

  const cropX = foundAny ? Math.max(0, minX - 1) : 0;
  const cropY = foundAny ? Math.max(0, minY - 1) : 0;
  const cropW = foundAny ? Math.min(cellW - cropX, maxX - cropX + 2) : cellW;
  const cropH = foundAny ? Math.min(cellH - cropY, maxY - cropY + 2) : cellH;

  const rowFrames: Texture[][] = [[], [], []];
  const allFrames: Texture[] = [];
  let previewCanvas: HTMLCanvasElement | null = null;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const fc = document.createElement("canvas");
      fc.width = cropW;
      fc.height = cropH;
      const fctx = fc.getContext("2d")!;
      fctx.imageSmoothingEnabled = false;
      fctx.drawImage(
        srcCanvas,
        c * cellW + cropX,
        r * cellH + cropY,
        cropW,
        cropH,
        0,
        0,
        cropW,
        cropH
      );
      if (!previewCanvas) previewCanvas = fc;
      const tex = makeNearestTexture(fc);
      allFrames.push(tex);
      if (r < 3) rowFrames[r].push(tex);
    }
  }

  // Release temporary full-sheet canvas
  srcCanvas.width = 1;
  srcCanvas.height = 1;

  const idle = rowFrames[0].length > 0 ? rowFrames[0] : allFrames;
  const run = rowFrames[1].length > 0 ? rowFrames[1] : idle;
  const attack = rowFrames[2].length > 0 ? rowFrames[2] : idle;

  return {
    idle,
    run,
    attack,
    allFrames,
    frameWidth: cropW,
    frameHeight: cropH,
    spec,
    previewCanvas: previewCanvas ?? document.createElement("canvas"),
  };
}

function sliceGridSheetCentered(img: HTMLImageElement, spec: AssetSheetSpec): GridSheetSet {
  const cols = Math.max(1, spec.cols || 4);
  const rows = Math.max(1, spec.rows || 4);
  const cellW = Math.floor(img.naturalWidth / cols);
  const cellH = Math.floor(img.naturalHeight / rows);

  const cells: Texture[] = [];
  const canvases: HTMLCanvasElement[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cc = document.createElement("canvas");
      cc.width = cellW;
      cc.height = cellH;
      const ctx = cc.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, c * cellW, r * cellH, cellW, cellH, 0, 0, cellW, cellH);
      canvases.push(cc);
      cells.push(makeNearestTexture(cc));
    }
  }

  return { cells, canvases, spec };
}

class AssetManifestManager {
  private manifest: AssetManifestData | null = null;
  private initPromise: Promise<void> | null = null;
  private fallbackTexture: Texture | null = null;

  private anim4x3Cache = new Map<string, Animated4x3Set>();
  private pending4x3 = new Map<string, Promise<Animated4x3Set | null>>();
  private gridCache = new Map<string, GridSheetSet>();
  private bgTextureCache = new Map<string, Texture>();
  private missingPaths = new Set<string>();
  private dataUrlCache = new Map<string, string>();
  private onAssetLoadedListeners: Array<() => void> = [];

  get data(): AssetManifestData | null {
    return this.manifest;
  }

  get missingAssets(): string[] {
    return [...this.missingPaths];
  }

  onAssetLoaded(cb: () => void): void {
    this.onAssetLoadedListeners.push(cb);
  }

  private notifyLoaded(): void {
    for (const cb of this.onAssetLoadedListeners) {
      try {
        cb();
      } catch {
        // ignore listener failure
      }
    }
  }

  getFallbackTexture(): Texture {
    if (!this.fallbackTexture) {
      this.fallbackTexture = createFallbackPlaceholderTexture();
    }
    return this.fallbackTexture;
  }

  private warnMissing(path: string, reason: string): void {
    if (!this.missingPaths.has(path)) {
      this.missingPaths.add(path);
      console.warn(`[AssetManifest] Missing texture (${reason}): ${path}`);
    }
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    TextureStyle.defaultOptions.scaleMode = "nearest";

    this.initPromise = (async () => {
      try {
        const res = await fetch("/data/asset_manifest.json");
        if (!res.ok) {
          console.warn(`[AssetManifest] Failed to load /data/asset_manifest.json (${res.status})`);
          return;
        }
        this.manifest = (await res.json()) as AssetManifestData;
      } catch (err) {
        console.warn("[AssetManifest] Error loading asset_manifest.json:", err);
        return;
      }

      if (!this.manifest) return;

      // Eagerly preload core sheets (starter classes, UI/portrait/pet-egg sheets, wings)
      // while monsters, VFX & backgrounds stream in asynchronously on demand to keep RAM tiny!
      const eagerTasks: Promise<unknown>[] = [];
      for (const spec of Object.values(this.manifest.classes)) {
        eagerTasks.push(this.load4x3(spec));
      }
      for (const spec of Object.values(this.manifest.wings)) {
        eagerTasks.push(this.load4x3(spec));
      }
      for (const key of [
        "portraits_classes",
        "portraits_bosses",
        "icons_pet_eggs",
        "icons_weapons_melee_ranged",
        "icons_weapons_magic",
        "icons_armor_sets",
        "icons_rings_relics",
        "icons_items_loot",
        "hud_icons",
      ]) {
        const spec = this.manifest.sheets[key];
        if (spec) eagerTasks.push(this.loadGrid(key, spec));
      }
      await Promise.all(eagerTasks);
    })();

    return this.initPromise;
  }

  async load4x3(spec: AssetSheetSpec): Promise<Animated4x3Set | null> {
    const cached = this.anim4x3Cache.get(spec.path);
    if (cached) return cached;
    if (this.missingPaths.has(spec.path)) return null;

    const inflight = this.pending4x3.get(spec.path);
    if (inflight) return inflight;

    const p = (async () => {
      const img = await loadHtmlImage(spec.path);
      if (!img) {
        this.warnMissing(spec.path, "4x3 sheet failed to load");
        return null;
      }
      const sliced = slice4x3WithSharedBaseline(img, spec);
      this.anim4x3Cache.set(spec.path, sliced);
      this.notifyLoaded();
      return sliced;
    })();

    this.pending4x3.set(spec.path, p);
    const result = await p;
    this.pending4x3.delete(spec.path);
    return result;
  }

  /** Non-blocking lookup that triggers background load if not yet cached. */
  get4x3Sync(spec: AssetSheetSpec | undefined): Animated4x3Set | null {
    if (!spec) return null;
    const hit = this.anim4x3Cache.get(spec.path);
    if (hit) return hit;
    if (!this.missingPaths.has(spec.path) && !this.pending4x3.has(spec.path)) {
      void this.load4x3(spec);
    }
    return null;
  }

  async loadGrid(key: string, spec: AssetSheetSpec): Promise<GridSheetSet | null> {
    const hit = this.gridCache.get(key);
    if (hit) return hit;
    if (this.missingPaths.has(spec.path)) return null;

    const img = await loadHtmlImage(spec.path);
    if (!img) {
      this.warnMissing(spec.path, `grid sheet ${key} failed to load`);
      return null;
    }
    const set = sliceGridSheetCentered(img, spec);
    this.gridCache.set(key, set);
    this.notifyLoaded();
    return set;
  }

  getGridCellTexture(sheetKey: string, cellIndex: number): Texture | null {
    const set = this.gridCache.get(sheetKey);
    if (!set) {
      const spec = this.manifest?.sheets[sheetKey];
      if (spec && !this.missingPaths.has(spec.path)) {
        void this.loadGrid(sheetKey, spec);
      }
      return null;
    }
    const idx = Math.max(0, Math.min(set.cells.length - 1, Math.floor(cellIndex)));
    return set.cells[idx] ?? null;
  }

  getGridCellDataUrl(sheetKey: string, cellIndex: number, size = 44): string | null {
    const cacheKey = `grid_${sheetKey}_${cellIndex}_${size}`;
    const hit = this.dataUrlCache.get(cacheKey);
    if (hit) return hit;

    const set = this.gridCache.get(sheetKey);
    if (!set) {
      const spec = this.manifest?.sheets[sheetKey];
      if (spec && !this.missingPaths.has(spec.path)) {
        void this.loadGrid(sheetKey, spec);
      }
      return null;
    }
    const idx = Math.max(0, Math.min(set.canvases.length - 1, Math.floor(cellIndex)));
    const src = set.canvases[idx];
    if (!src) return null;

    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0, size, size);
    const url = c.toDataURL("image/png");
    this.dataUrlCache.set(cacheKey, url);
    return url;
  }

  get4x3PreviewDataUrl(spec: AssetSheetSpec | undefined, size = 44): string | null {
    if (!spec) return null;
    const cacheKey = `4x3_${spec.path}_${size}`;
    const hit = this.dataUrlCache.get(cacheKey);
    if (hit) return hit;
    const set = this.get4x3Sync(spec);
    if (!set) return null;

    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    const pad = 2;
    const avail = size - pad * 2;
    const scale = Math.min(avail / Math.max(1, set.frameWidth), avail / Math.max(1, set.frameHeight));
    const dw = Math.max(1, Math.round(set.frameWidth * scale));
    const dh = Math.max(1, Math.round(set.frameHeight * scale));
    const dx = Math.floor((size - dw) / 2);
    const dy = size - pad - dh;
    ctx.drawImage(set.previewCanvas, dx, dy, dw, dh);
    const url = c.toDataURL("image/png");
    this.dataUrlCache.set(cacheKey, url);
    return url;
  }

  private getBgTexSync(spec: AssetSheetSpec | undefined): Texture | null {
    if (!spec) return null;
    const hit = this.bgTextureCache.get(spec.path);
    if (hit) return hit;
    if (this.missingPaths.has(spec.path)) return null;

    // Trigger async load once
    if (!this.pending4x3.has(`bg:${spec.path}`)) {
      const p = (async () => {
        const img = await loadHtmlImage(spec.path);
        if (!img) {
          this.warnMissing(spec.path, "background failed to load");
          return null;
        }
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0);
        this.bgTextureCache.set(spec.path, makeNearestTexture(c));
        this.notifyLoaded();
        return null;
      })();
      this.pending4x3.set(`bg:${spec.path}`, p);
      void p.finally(() => this.pending4x3.delete(`bg:${spec.path}`));
    }
    return null;
  }

  getBiomeTextures(theme: string): BiomeTextureSet {
    const entry = this.manifest?.backgrounds[theme] ?? this.manifest?.backgrounds.forest;
    if (!entry) return { far: null, ground: null, full: null };
    return {
      far: this.getBgTexSync(entry.far),
      ground: this.getBgTexSync(entry.ground),
      full: this.getBgTexSync(entry.full),
    };
  }
}

export const assetManifest = new AssetManifestManager();
