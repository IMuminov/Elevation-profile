import type uPlot from 'uplot';
import { GRADE_CLASSES, GRADE_HATCH, GRADE_STRIP } from '../config';
import { gradeClass } from '../profile/grades';
import { gradeStripBins, type SignedGradeClass } from '../profile/gradeStrip';
import { gradeClassColors, inkOn, signedGradeColor } from '../ui/gradeTokens';
import type { Segment } from '../types';
import { cssVar } from '../util/theme';
import { smoothSlice, visibleRange } from './chartMath';

export interface FillOptions {
  /** Display-unit x before which the plot is dimmed ("already driven"). */
  dimBeforeX?: number | null;
  /** Profile outline width in CSS px (default 1.5; the dashboard chart uses a bolder line). */
  outlinePx?: number;
  /** Halo drawn under the outline so the line stays distinct from every grade colour. */
  halo?: boolean;
}

export function drawGradeFill(
  u: uPlot,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  grades: ArrayLike<number>,
  opts: FillOptions = {},
): void {
  const { ctx, bbox } = u;
  const xMin = u.scales.x?.min;
  const xMax = u.scales.x?.max;
  if (xMin == null || xMax == null || xs.length < 2) return;
  const [r0, r1] = visibleRange(xs, xMin, xMax);
  const sm = smoothSlice(xs, ys, grades, r0, r1);
  xs = sm.x;
  ys = sm.y;
  grades = sm.g;
  const i0 = 0;
  const i1 = xs.length - 1;
  const bottom = bbox.top + bbox.height;
  const dpr = devicePixelRatio || 1;
  const paths = GRADE_CLASSES.map(() => new Path2D());
  const line = new Path2D();

  let startPx = u.valToPos(xs[i0]!, 'x', true);
  let startPy = u.valToPos(ys[i0]!, 'y', true);
  let curCls = gradeClass((grades[i0]! + grades[Math.min(i0 + 1, i1)]!) / 2);
  line.moveTo(startPx, startPy);
  let lastLinePx = startPx;
  for (let i = i0 + 1; i <= i1; i++) {
    const px = u.valToPos(xs[i]!, 'x', true);
    const py = u.valToPos(ys[i]!, 'y', true);
    const nextCls = i < i1 ? gradeClass((grades[i]! + grades[i + 1]!) / 2) : curCls;
    const classChange = nextCls !== curCls;
    if (px - lastLinePx >= 0.5 || i === i1) {
      line.lineTo(px, py);
      lastLinePx = px;
    }
    // decimate: only emit a polygon when ≥1 px wide, at a class change, or at the end
    if (px - startPx >= 1 || classChange || i === i1) {
      const p = paths[curCls]!;
      p.moveTo(startPx, startPy);
      p.lineTo(px, py);
      p.lineTo(px, bottom);
      p.lineTo(startPx, bottom);
      p.closePath();
      startPx = px;
      startPy = py;
      curCls = nextCls;
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(bbox.left, bbox.top, bbox.width, bbox.height);
  ctx.clip();
  const colors = gradeClassColors();
  GRADE_CLASSES.forEach((_, k) => {
    ctx.fillStyle = colors[k]!;
    ctx.fill(paths[k]!);
  });
  // a scheme without hues (Ink) marks the steepest class with a hatch as well as its darkness
  if (cssVar('--grade-hatch') === '1') hatch(ctx, paths[GRADE_CLASSES.length - 1]!, bbox, dpr);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const outline = opts.outlinePx ?? 1.5;
  if (opts.halo) {
    ctx.strokeStyle = cssVar('--c-bg');
    ctx.lineWidth = (outline + 3) * dpr;
    ctx.stroke(line);
  }
  ctx.strokeStyle = cssVar('--c-fg');
  ctx.lineWidth = outline * dpr;
  ctx.stroke(line);
  if (opts.dimBeforeX != null) {
    const x = u.valToPos(opts.dimBeforeX, 'x', true);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = cssVar('--c-bg') || '#ffffff';
    ctx.fillRect(
      bbox.left,
      bbox.top,
      Math.max(0, Math.min(x, bbox.left + bbox.width) - bbox.left),
      bbox.height,
    );
  }
  ctx.restore();
}

/**
 * Design G8: the signed grade strip along the bottom of the plot (climb and descent in opposed hues, stronger when
 * steeper, flat neutral), with a gap in the page colour above it so it reads as its own band under the profile.
 */
export function drawGradeStrip(u: uPlot, xs: ArrayLike<number>, grades: ArrayLike<number>): void {
  const { ctx, bbox } = u;
  const xMin = u.scales.x?.min;
  const xMax = u.scales.x?.max;
  if (xMin == null || xMax == null || xs.length < 2 || !(xMax > xMin)) return;
  const dpr = devicePixelRatio || 1;
  const hPx = GRADE_STRIP.heightPx * dpr;
  const gap = GRADE_STRIP.gapPx * dpr;
  const bottom = bbox.top + bbox.height;
  const n = Math.max(1, Math.round(bbox.width / (GRADE_STRIP.binPx * dpr)));
  const bins = gradeStripBins(xs, grades, xMin, xMax, n);
  const colors = new Map<SignedGradeClass, string>();
  const color = (c: SignedGradeClass): string => {
    let v = colors.get(c);
    if (!v) { v = signedGradeColor(c); colors.set(c, v); }
    return v;
  };
  const bw = bbox.width / n;
  ctx.save();
  ctx.fillStyle = cssVar('--c-bg') || '#ffffff';
  ctx.fillRect(bbox.left, Math.round(bottom - hPx) - gap, bbox.width, Math.round(hPx) + gap);
  // neighbouring bins of one class are filled as one rectangle (no seams)
  for (let k = 0; k < n;) {
    const c = bins[k];
    let e = k + 1;
    while (e < n && bins[e] === c) e++;
    if (c !== null && c !== undefined) {
      // whole device pixels: every pixel belongs to one bin, so no two classes blend at an edge
      const x0 = Math.round(bbox.left + k * bw), x1 = Math.round(bbox.left + e * bw);
      ctx.fillStyle = color(c);
      ctx.fillRect(x0, Math.round(bottom - hPx), x1 - x0, Math.round(hPx));
    }
    k = e;
  }
  if (cssVar('--grade-marks') === '1') {
    // no hue for climb and descent (Ink): a ▲ / ▼ on each run wide enough to hold one
    ctx.font = `700 ${Math.round(hPx * 0.9)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of stripMarkRuns(bins, Math.ceil((GRADE_STRIP.markMinPx * dpr) / bw))) {
      const mid = Math.floor((r.from + r.to) / 2);
      ctx.fillStyle = inkOn(color(bins[mid] ?? (r.up ? 2 : -2)));
      ctx.fillText(r.up ? '▲' : '▼', bbox.left + ((r.from + r.to) / 2) * bw, Math.round(bottom - hPx / 2));
    }
  }
  ctx.restore();
}

export interface StripMarkRun {
  /** First bin of the run. */
  from: number;
  /** One past its last bin. */
  to: number;
  /** Climb (▲) or descent (▼). */
  up: boolean;
}

/** Runs of neighbouring strip bins that all climb or all descend (soft or strong), at least `minBins` long. */
export function stripMarkRuns(bins: ReadonlyArray<SignedGradeClass | null>, minBins: number): StripMarkRun[] {
  const runs: StripMarkRun[] = [];
  const sign = (c: SignedGradeClass | null | undefined): number => (c ? Math.sign(c) : 0);
  for (let k = 0; k < bins.length;) {
    const s = sign(bins[k]);
    let e = k + 1;
    while (e < bins.length && sign(bins[e]) === s) e++;
    if (s !== 0 && e - k >= Math.max(1, minBins)) runs.push({ from: k, to: e, up: s > 0 });
    k = e;
  }
  return runs;
}

/** Diagonal lines in the page colour over `path` (clipped to it). */
function hatch(ctx: CanvasRenderingContext2D, path: Path2D, bbox: { left: number; top: number; width: number; height: number }, dpr: number): void {
  ctx.save();
  ctx.clip(path);
  ctx.strokeStyle = cssVar('--c-bg') || '#ffffff';
  ctx.lineWidth = GRADE_HATCH.widthPx * dpr;
  ctx.beginPath();
  const step = GRADE_HATCH.spacingPx * dpr;
  for (let x = bbox.left - bbox.height; x < bbox.left + bbox.width; x += step) {
    ctx.moveTo(x, bbox.top + bbox.height);
    ctx.lineTo(x + bbox.height, bbox.top);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawSteepBands(
  u: uPlot,
  sections: Segment[],
  toDisplayDistance: (m: number) => number,
): void {
  const { ctx, bbox } = u;
  const dpr = devicePixelRatio || 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(bbox.left, bbox.top, bbox.width, bbox.height);
  ctx.clip();
  ctx.font = `${11 * dpr}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  for (const s of sections) {
    const x0 = u.valToPos(toDisplayDistance(s.startD), 'x', true);
    const x1 = u.valToPos(toDisplayDistance(s.endD), 'x', true);
    if (x1 < bbox.left || x0 > bbox.left + bbox.width) continue;
    ctx.fillStyle = cssVar('--grade-steep-band') || 'rgba(198,40,40,0.18)';
    // stops above the G8 strip, so the strip keeps its own colours
    ctx.fillRect(x0, bbox.top, Math.max(1, x1 - x0), bbox.height - (GRADE_STRIP.heightPx + GRADE_STRIP.gapPx) * dpr);
    if (x1 - x0 >= 30 * dpr) {
      ctx.fillStyle = cssVar('--grade-steep-ink') || '#873514';
      ctx.fillText(`${Math.abs(s.avgGrade).toFixed(1)} %`, x0 + 3 * dpr, bbox.top + 3 * dpr);
    }
  }
  ctx.restore();
}

export function drawPositionMarker(u: uPlot, x: number, y: number): void {
  const { ctx, bbox } = u;
  const dpr = devicePixelRatio || 1;
  const px = u.valToPos(x, 'x', true);
  const py = u.valToPos(y, 'y', true);
  if (px < bbox.left || px > bbox.left + bbox.width) return;
  ctx.save();
  ctx.strokeStyle = cssVar('--map-position') || '#205d83';
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  ctx.moveTo(px, bbox.top);
  ctx.lineTo(px, bbox.top + bbox.height);
  ctx.stroke();
  ctx.fillStyle = cssVar('--map-position') || '#205d83';
  ctx.strokeStyle = cssVar('--c-bg') || '#fff';
  ctx.lineWidth = 2.5 * dpr;
  ctx.beginPath();
  ctx.arc(px, py, 6 * dpr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Red live elevation tick drawn in the y-axis gutter at the current elevation. */
export function drawElevationTick(u: uPlot, y: number, text: string, fontPx = 14): void {
  const { ctx, bbox } = u;
  const dpr = devicePixelRatio || 1;
  const py = u.valToPos(y, 'y', true);
  if (py < bbox.top || py > bbox.top + bbox.height) return;
  ctx.save();
  ctx.font = `700 ${fontPx * dpr}px system-ui, sans-serif`;
  const padX = Math.round(fontPx / 4) * dpr;
  const h = Math.round(fontPx * 1.45) * dpr;
  const w = ctx.measureText(text).width + padX * 2;
  const right = bbox.left - 2 * dpr;
  ctx.strokeStyle = cssVar('--c-end') || '#d32f2f';
  ctx.lineWidth = 1.5 * dpr;
  ctx.beginPath();
  ctx.moveTo(bbox.left - 4 * dpr, py);
  ctx.lineTo(bbox.left + 8 * dpr, py);
  ctx.stroke();
  ctx.fillStyle = cssVar('--c-end') || '#d32f2f';
  ctx.fillRect(right - w, py - h / 2, w, h);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, right - padX, py);
  ctx.restore();
}

/** Dashboard chart: the elevation unit above the left labels and the distance unit under them, once each. */
export function drawAxisUnits(u: uPlot, yUnit: string, xUnit: string): void {
  const { ctx, bbox } = u;
  const dpr = devicePixelRatio || 1;
  const right = bbox.left - 16 * dpr;
  ctx.save();
  ctx.font = `600 ${14 * dpr}px system-ui, sans-serif`;
  ctx.fillStyle = cssVar('--c-muted');
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(yUnit, right, bbox.top - 12 * dpr);
  ctx.textBaseline = 'middle';
  ctx.fillText(xUnit, right, bbox.top + bbox.height + 24 * dpr);
  ctx.restore();
}
