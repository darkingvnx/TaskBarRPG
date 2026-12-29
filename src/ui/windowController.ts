import type { HitRect } from "../types";
import {
  POPUP_HEIGHT,
  POPUP_MAX_HEIGHT,
  POPUP_MAX_WIDTH,
  POPUP_MIN_HEIGHT,
  POPUP_MIN_WIDTH,
  POPUP_WIDTH,
} from "./popupConstants";

export interface PersistedWindowState {
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  isOpen: boolean;
  activeTab: string;
  toggleHotkey: string;
}

const STORAGE_KEY = "taskbar_rpg_detail_window_v1";
const INTERACTIVE_SELECTOR =
  "button, a, input, select, textarea, label, [data-no-drag], [data-action]";

export function isTypingInInput(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : (document.activeElement as HTMLElement | null);
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return el.isContentEditable;
}

export function formatKeyboardEventToHotkey(e: KeyboardEvent): string | null {
  const key = e.key;
  if (key === "Control" || key === "Alt" || key === "Shift" || key === "Meta") return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");

  const upper = key.length === 1 ? key.toUpperCase() : key.toUpperCase();
  const isFnKey = /^F([1-9]|1[0-2])$/.test(upper);
  const isAlnum = /^[A-Z0-9]$/.test(upper);
  if (!isFnKey && !isAlnum) return null;
  // Require at least one modifier for alphanumeric keys so normal typing is never hijacked
  if (isAlnum && parts.length === 0) return null;

  parts.push(upper);
  return parts.join("+");
}

export function matchesHotkeyEvent(e: KeyboardEvent, spec: string): boolean {
  const trimmed = spec.trim();
  if (!trimmed) return false;
  let needCtrl = false;
  let needAlt = false;
  let needShift = false;
  let needKey = "";

  for (const raw of trimmed.split("+")) {
    const t = raw.trim().toUpperCase();
    if (t === "CTRL" || t === "CONTROL") needCtrl = true;
    else if (t === "ALT") needAlt = true;
    else if (t === "SHIFT") needShift = true;
    else needKey = t;
  }
  if (!needKey) return false;
  if (e.ctrlKey !== needCtrl || e.altKey !== needAlt || e.shiftKey !== needShift) return false;
  const pressed = e.key.length === 1 ? e.key.toUpperCase() : e.key.toUpperCase();
  return pressed === needKey;
}

export function loadPersistedWindowState(): PersistedWindowState {
  const defaults: PersistedWindowState = {
    x: null,
    y: null,
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
    isOpen: false,
    activeTab: "inventory",
    toggleHotkey: "Alt+Shift+R",
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedWindowState>;
    return {
      x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : null,
      y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : null,
      width:
        typeof parsed.width === "number" && Number.isFinite(parsed.width)
          ? Math.max(POPUP_MIN_WIDTH, Math.min(POPUP_MAX_WIDTH, Math.round(parsed.width)))
          : defaults.width,
      height:
        typeof parsed.height === "number" && Number.isFinite(parsed.height)
          ? Math.max(POPUP_MIN_HEIGHT, Math.min(POPUP_MAX_HEIGHT, Math.round(parsed.height)))
          : defaults.height,
      isOpen: Boolean(parsed.isOpen),
      activeTab: typeof parsed.activeTab === "string" ? parsed.activeTab : defaults.activeTab,
      toggleHotkey:
        typeof parsed.toggleHotkey === "string" && parsed.toggleHotkey.trim()
          ? parsed.toggleHotkey.trim()
          : defaults.toggleHotkey,
    };
  } catch {
    return defaults;
  }
}

export function savePersistedWindowState(state: PersistedWindowState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota / private mode
  }
}

export interface WindowControllerOptions {
  panelEl: HTMLDivElement;
  onRectChange: (rect: HitRect) => void;
  onPersist: (rect: HitRect) => void;
}

/**
 * Handles smooth title-bar drag & corner/edge resize with strict viewport bounds clamping
 * (`clampBounds`), interactive-element drag blocking, and rAF-throttled Win32 hitbox sync.
 */
export class WindowController {
  private panelEl: HTMLDivElement;
  private onRectChange: (rect: HitRect) => void;
  private onPersist: (rect: HitRect) => void;

  private viewportW = window.innerWidth || 1920;
  private viewportH = window.innerHeight || 1080;
  private taskbarH = 44;

  private rect: HitRect = {
    x: 200,
    y: 120,
    width: POPUP_WIDTH,
    height: POPUP_HEIGHT,
  };
  private hasCustomPosition = false;

  private mode: "none" | "drag" | "resize-se" | "resize-e" | "resize-s" = "none";
  private startClientX = 0;
  private startClientY = 0;
  private startRect: HitRect = { ...this.rect };
  private rafPending = false;

  constructor(opts: WindowControllerOptions) {
    this.panelEl = opts.panelEl;
    this.onRectChange = opts.onRectChange;
    this.onPersist = opts.onPersist;

    this.panelEl.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerUp);
  }

  get currentRect(): HitRect {
    return { ...this.rect };
  }

  setViewport(vw: number, vh: number, taskbarH: number): HitRect {
    this.viewportW = Math.max(480, Math.round(vw));
    this.viewportH = Math.max(360, Math.round(vh));
    this.taskbarH = Math.max(36, Math.round(taskbarH));
    this.rect = this.clampBounds(this.rect);
    this.applyDomRect();
    return this.currentRect;
  }

  applySavedState(saved: PersistedWindowState, fallbackAnchorX: number): HitRect {
    this.rect.width = saved.width;
    this.rect.height = saved.height;
    if (saved.x !== null && saved.y !== null) {
      this.rect.x = saved.x;
      this.rect.y = saved.y;
      this.hasCustomPosition = true;
    } else {
      this.positionDefault(fallbackAnchorX);
      this.hasCustomPosition = false;
    }
    this.rect = this.clampBounds(this.rect);
    this.applyDomRect();
    return this.currentRect;
  }

  openNear(anchorX: number): HitRect {
    if (!this.hasCustomPosition) {
      this.positionDefault(anchorX);
    }
    this.rect = this.clampBounds(this.rect);
    this.applyDomRect();
    return this.currentRect;
  }

  resetToDefault(anchorX?: number): HitRect {
    this.hasCustomPosition = false;
    this.rect.width = POPUP_WIDTH;
    this.rect.height = POPUP_HEIGHT;
    this.positionDefault(anchorX ?? this.viewportW / 2);
    this.rect = this.clampBounds(this.rect);
    this.applyDomRect();
    this.onRectChange(this.currentRect);
    this.onPersist(this.currentRect);
    return this.currentRect;
  }

  private positionDefault(anchorX: number): void {
    const effW = Math.min(this.rect.width, Math.max(POPUP_MIN_WIDTH, this.viewportW - 24));
    const effH = Math.min(this.rect.height, Math.max(POPUP_MIN_HEIGHT, this.viewportH - this.taskbarH - 28));
    this.rect.width = effW;
    this.rect.height = effH;
    this.rect.x = Math.round(anchorX - effW / 2);
    this.rect.y = Math.round(this.viewportH - this.taskbarH - effH - 14);
  }

  clampBounds(r: HitRect): HitRect {
    const margin = 8;
    const maxW = Math.max(360, Math.min(POPUP_MAX_WIDTH, this.viewportW - margin * 2));
    const maxH = Math.max(240, Math.min(POPUP_MAX_HEIGHT, this.viewportH - this.taskbarH - margin * 2));
    const minW = Math.min(POPUP_MIN_WIDTH, maxW);
    const minH = Math.min(POPUP_MIN_HEIGHT, maxH);

    const width = Math.round(Math.max(minW, Math.min(maxW, r.width)));
    const height = Math.round(Math.max(minH, Math.min(maxH, r.height)));
    const maxX = Math.max(margin, this.viewportW - width - margin);
    const maxY = Math.max(margin, this.viewportH - this.taskbarH - height - margin);
    const x = Math.round(Math.max(margin, Math.min(maxX, r.x)));
    const y = Math.round(Math.max(margin, Math.min(maxY, r.y)));

    return { x, y, width, height };
  }

  private applyDomRect(): void {
    this.panelEl.style.left = `${this.rect.x}px`;
    this.panelEl.style.top = `${this.rect.y}px`;
    this.panelEl.style.width = `${this.rect.width}px`;
    this.panelEl.style.height = `${this.rect.height}px`;
    this.panelEl.style.maxWidth = "calc(100vw - 16px)";
    this.panelEl.style.bottom = "";
  }

  private scheduleRectSync(): void {
    if (this.rafPending) return;
    this.rafPending = true;
    window.requestAnimationFrame(() => {
      this.rafPending = false;
      this.onRectChange(this.currentRect);
    });
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // 1. Check resize handles first
    const resizeEl = target.closest<HTMLElement>("[data-window-resize]");
    if (resizeEl) {
      const dir = resizeEl.dataset.windowResize;
      if (dir === "se" || dir === "e" || dir === "s") {
        e.preventDefault();
        this.mode = dir === "se" ? "resize-se" : dir === "e" ? "resize-e" : "resize-s";
        this.startClientX = e.clientX;
        this.startClientY = e.clientY;
        this.startRect = { ...this.rect };
        this.hasCustomPosition = true;
        document.body.style.cursor =
          dir === "se" ? "nwse-resize" : dir === "e" ? "ew-resize" : "ns-resize";
        return;
      }
    }

    // 2. Check drag handle (title bar), strictly ignoring buttons/inputs/tabs
    const dragHandle = target.closest<HTMLElement>("[data-window-drag-handle]");
    if (!dragHandle) return;
    if (target.closest(INTERACTIVE_SELECTOR)) return;

    e.preventDefault();
    this.mode = "drag";
    this.startClientX = e.clientX;
    this.startClientY = e.clientY;
    this.startRect = { ...this.rect };
    this.hasCustomPosition = true;
    document.body.style.cursor = "grabbing";
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.mode === "none") return;
    const dx = e.clientX - this.startClientX;
    const dy = e.clientY - this.startClientY;

    if (this.mode === "drag") {
      this.rect = this.clampBounds({
        x: this.startRect.x + dx,
        y: this.startRect.y + dy,
        width: this.startRect.width,
        height: this.startRect.height,
      });
    } else if (this.mode === "resize-se") {
      this.rect = this.clampBounds({
        x: this.startRect.x,
        y: this.startRect.y,
        width: this.startRect.width + dx,
        height: this.startRect.height + dy,
      });
    } else if (this.mode === "resize-e") {
      this.rect = this.clampBounds({
        x: this.startRect.x,
        y: this.startRect.y,
        width: this.startRect.width + dx,
        height: this.startRect.height,
      });
    } else if (this.mode === "resize-s") {
      this.rect = this.clampBounds({
        x: this.startRect.x,
        y: this.startRect.y,
        width: this.startRect.width,
        height: this.startRect.height + dy,
      });
    }

    this.applyDomRect();
    this.scheduleRectSync();
  };

  private handlePointerUp = (): void => {
    if (this.mode === "none") return;
    this.mode = "none";
    document.body.style.cursor = "";
    this.onRectChange(this.currentRect);
    this.onPersist(this.currentRect);
  };
}
