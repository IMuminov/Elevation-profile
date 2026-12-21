// The live tags of the elevation chart: the current elevation (amber) in the elevation gutter and, on the dashboard
// chart, the current distance (blue) in the distance-label row. Both follow the truck's position.
import type uPlot from 'uplot';
import { cssVar } from '../util/theme';
import { clampedTagLeft } from './chartMath';

const tagFont = (fontPx: number, dpr: number) => `700 ${fontPx * dpr}px system-ui, sans-serif`;
const tagPad = (fontPx: number) => Math.round(fontPx / 4);
const tagHeight = (fontPx: number) => Math.round(fontPx * 1.45);

/** Width (CSS px) of a live tag showing `text`, as drawn by the functions below. */
export function liveTagWidth(text: string, fontPx: number, measure: (text: string, font: string) => number): number {
  return measure(text, tagFont(fontPx, 1)) + 2 * tagPad(fontPx);
}

interface TagColors { fill: string; ink: string }
const elevColors = (): TagColors => ({ fill: cssVar('--chart-live-elev') || '#f2a900', ink: cssVar('--chart-on-live-elev') || '#1b1300' });
const distColors = (): TagColors => ({ fill: cssVar('--chart-live-dist') || '#0b4f9e', ink: cssVar('--chart-on-live-dist') || '#ffffff' });

function fillTag(ctx: CanvasRenderingContext2D, text: string, left: number, cy: number, fontPx: number, dpr: number, c: TagColors): void {
  const padX = tagPad(fontPx) * dpr;
  const hgt = tagHeight(fontPx) * dpr;
  const w = ctx.measureText(text).width + padX * 2;
  ctx.fillStyle = c.fill;
  ctx.fillRect(left, cy - hgt / 2, w, hgt);
  ctx.fillStyle = c.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, cy);
}

/**
 * Amber live elevation tag at the current elevation. By default it ends just left of the plot; `rightPx` (CSS px from
 * the chart's left edge) places its right edge elsewhere.
 */
export function drawElevationTick(u: uPlot, y: number, text: string, fontPx = 14, rightPx?: number): void {
  const { ctx, bbox } = u;
  const dpr = devicePixelRatio || 1;
  const py = u.valToPos(y, 'y', true);
  if (py < bbox.top || py > bbox.top + bbox.height) return;
  ctx.save();
  ctx.font = tagFont(fontPx, dpr);
  const w = ctx.measureText(text).width + tagPad(fontPx) * 2 * dpr;
  const right = rightPx != null ? rightPx * dpr : bbox.left - 2 * dpr;
  const c = elevColors();
  ctx.strokeStyle = c.fill;
  ctx.lineWidth = 1.5 * dpr;
  ctx.beginPath();
  ctx.moveTo(bbox.left - 4 * dpr, py);
  ctx.lineTo(Math.max(bbox.left, right) + 8 * dpr, py);
  ctx.stroke();
  fillTag(ctx, text, right - w, py, fontPx, dpr, c);
  ctx.restore();
}

/**
 * Left and right edges (CSS px) of the running distance tag for display distance `x`, or null when `x` is outside the
 * visible range. Kept inside the chart's width.
 */
export function distanceTagSpan(u: uPlot, x: number, width: number): [number, number] | null {
  const px = u.valToPos(x, 'x');
  const plotW = u.bbox.width / (devicePixelRatio || 1);
  if (!(px >= 0 && px <= plotW)) return null;
  const left0 = u.bbox.left / (devicePixelRatio || 1);
  const left = clampedTagLeft(left0 + px, width, 0, u.width);
  return [left, left + width];
}

/** Blue running distance tag in the distance-label row, under the truck's position. */
export function drawDistanceTick(u: uPlot, x: number, text: string, fontPx: number, axisRowPx: number): void {
  const { ctx, bbox } = u;
  const dpr = devicePixelRatio || 1;
  ctx.save();
  ctx.font = tagFont(fontPx, dpr);
  const width = ctx.measureText(text).width / dpr + tagPad(fontPx) * 2;
  const span = distanceTagSpan(u, x, width);
  if (!span) {
    ctx.restore();
    return;
  }
  const bottom = bbox.top + bbox.height;
  const cy = bottom + (axisRowPx / 2) * dpr;
  const px = u.valToPos(x, 'x', true);
  const c = distColors();
  ctx.strokeStyle = c.fill;
  ctx.lineWidth = 1.5 * dpr;
  ctx.beginPath();
  ctx.moveTo(px, bottom - 8 * dpr);
  ctx.lineTo(px, cy);
  ctx.stroke();
  fillTag(ctx, text, span[0] * dpr, cy, fontPx, dpr, c);
  ctx.restore();
}
