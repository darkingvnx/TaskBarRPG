import type { Graphics, StrokeInput } from "pixi.js";

export const MAX_DRAW_SPAN_PX = 450;

/**
 * Validates a world-space coordinate so no Graphics draw call can ever anchor at `(0, 0)`
 * or propagate `NaN`/`Infinity`.
 */
export function isSafeWorldPoint(x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (x <= 0 && y <= 0) return false;
  if (x <= 1) return false;
  return true;
}

/**
 * Validates a local-space coordinate (relative to a positioned Container).
 */
export function isSafeLocalPoint(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

/**
 * PixiJS v8 safe line segment:
 * - Rejects NaN, `(<=0, <=0)` world endpoints, or segments exceeding `maxDist` (default 450px).
 * - Always starts with `beginPath()` + explicit `moveTo(x1, y1)` before `lineTo(x2, y2)` so
 *   PixiJS v8 `_initNextPathLocation()` can NEVER connect a stray line from `(0, 0)`.
 */
export function safeLine(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  style: StrokeInput,
  options?: { local?: boolean; maxDist?: number }
): void {
  const local = options?.local ?? false;
  const maxDist = options?.maxDist ?? MAX_DRAW_SPAN_PX;
  if (local) {
    if (!isSafeLocalPoint(x1, y1) || !isSafeLocalPoint(x2, y2)) return;
  } else {
    if (!isSafeWorldPoint(x1, y1) || !isSafeWorldPoint(x2, y2)) return;
  }
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (!Number.isFinite(dist) || dist <= 0.1 || dist > maxDist) return;

  g.beginPath().moveTo(x1, y1).lineTo(x2, y2).stroke(style);
}

/**
 * PixiJS v8 safe arc:
 * In PixiJS v8, calling `g.arc(...)` after `circle()`/`ellipse()`/`rect()` connects a straight
 * line from `(0, 0)` to the arc's start angle because `_initNextPathLocation()` resets cursor to
 * `(0, 0)`. Calling `beginPath()` + explicit `moveTo(startX, startY)` eliminates that bug 100%.
 */
export function safeArc(
  g: Graphics,
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  style: StrokeInput,
  options?: { local?: boolean; maxRadius?: number }
): void {
  const local = options?.local ?? false;
  const maxR = options?.maxRadius ?? MAX_DRAW_SPAN_PX * 0.5;
  if (local) {
    if (!isSafeLocalPoint(cx, cy)) return;
  } else {
    if (!isSafeWorldPoint(cx, cy)) return;
  }
  if (!Number.isFinite(radius) || radius <= 0.5 || radius > maxR) return;
  if (!Number.isFinite(startAngle) || !Number.isFinite(endAngle)) return;

  const sx = cx + Math.cos(startAngle) * radius;
  const sy = cy + Math.sin(startAngle) * radius;
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;
  if (!local && sx <= 0 && sy <= 0) return;

  g.beginPath().moveTo(sx, sy).arc(cx, cy, radius, startAngle, endAngle).stroke(style);
}

/**
 * PixiJS v8 safe quadratic curve with endpoint/span validation and `beginPath()`.
 */
export function safeQuadratic(
  g: Graphics,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  style: StrokeInput,
  options?: { local?: boolean; maxDist?: number }
): void {
  const local = options?.local ?? false;
  const maxDist = options?.maxDist ?? MAX_DRAW_SPAN_PX;
  if (local) {
    if (!isSafeLocalPoint(x1, y1) || !isSafeLocalPoint(cx, cy) || !isSafeLocalPoint(x2, y2)) return;
  } else {
    if (!isSafeWorldPoint(x1, y1) || !isSafeWorldPoint(x2, y2) || !Number.isFinite(cx) || !Number.isFinite(cy)) return;
  }
  if (Math.hypot(x2 - x1, y2 - y1) > maxDist) return;

  g.beginPath().moveTo(x1, y1).quadraticCurveTo(cx, cy, x2, y2).stroke(style);
}

/**
 * PixiJS v8 safe polyline with per-segment distance guard and `beginPath()`.
 */
export function safePolyline(
  g: Graphics,
  pts: [number, number][],
  style: StrokeInput,
  options?: { local?: boolean; maxStepDist?: number }
): void {
  if (pts.length < 2) return;
  const local = options?.local ?? false;
  const maxStep = options?.maxStepDist ?? MAX_DRAW_SPAN_PX;

  const [x0, y0] = pts[0];
  if (local ? !isSafeLocalPoint(x0, y0) : !isSafeWorldPoint(x0, y0)) return;

  g.beginPath().moveTo(x0, y0);
  let prevX = x0;
  let prevY = y0;
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i];
    if (local ? !isSafeLocalPoint(px, py) : !isSafeWorldPoint(px, py)) return;
    if (Math.hypot(px - prevX, py - prevY) > maxStep) return;
    g.lineTo(px, py);
    prevX = px;
    prevY = py;
  }
  g.stroke(style);
}
