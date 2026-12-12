// Pure layout for the money charts: waterfall running totals, column geometry, how many columns fit, and rounding that
// keeps printed parts adding up to their printed total. No DOM.

export interface WaterfallSpan {
  /** The running total before this step and after it; for a start or a total row `from` is 0. */
  from: number;
  to: number;
}

/**
 * A waterfall's spans: the first value starts from 0, each delta moves the running total (a cost is a negative delta),
 * and the last span (the total) runs from 0 to where the deltas ended. A null delta (not known yet) moves nothing and
 * gets a null span.
 */
export function waterfallSpans(start: number, deltas: readonly (number | null)[]): { steps: (WaterfallSpan | null)[]; start: WaterfallSpan; total: WaterfallSpan } {
  let run = start;
  const steps = deltas.map((d) => {
    if (d === null) return null;
    const s = { from: run, to: run + d };
    run += d;
    return s;
  });
  return { start: { from: 0, to: start }, steps, total: { from: 0, to: run } };
}

/** The [min, max] a set of spans needs, always holding 0. */
export function spanExtent(spans: readonly (WaterfallSpan | null)[]): [number, number] {
  let lo = 0, hi = 0;
  for (const s of spans) {
    if (!s) continue;
    lo = Math.min(lo, s.from, s.to);
    hi = Math.max(hi, s.from, s.to);
  }
  return [lo, hi];
}

export interface ColumnRect {
  /** px from the plot's top. */
  top: number;
  height: number;
  negative: boolean;
}

/**
 * A column from the zero line to its value, in a plot `plotH` px tall showing [min, max] (min ≤ 0 ≤ max). Null for a
 * missing value. A non-zero value is at least `minPx` tall so it never vanishes.
 */
export function columnRect(value: number | null, plotH: number, min: number, max: number, minPx = 2): ColumnRect | null {
  if (value === null || !Number.isFinite(value)) return null;
  const span = max - min || 1;
  const y = (v: number): number => ((max - v) / span) * plotH;
  const zero = y(0);
  let h = Math.abs(y(value) - zero);
  if (value !== 0) h = Math.max(h, minPx);
  return value < 0 ? { top: zero, height: h, negative: true } : { top: zero - h, height: h, negative: false };
}

/** How many columns of at least `minPx` fit across `widthPx` (between `min` and `max`). */
export function columnsThatFit(widthPx: number, minPx: number, min: number, max: number): number {
  if (!(widthPx > 0) || !(minPx > 0)) return min;
  return Math.max(min, Math.min(max, Math.floor(widthPx / minPx)));
}

/**
 * The window of `n` items out of `total` (index 0 = the newest) that shows `selected`: the newest `n` when it is among
 * them, else the window that ends at the selected one. Returns [first, last] indexes, inclusive, in the newest-first order.
 */
export function columnWindow(total: number, selected: number, n: number): [number, number] {
  if (total <= 0 || n <= 0) return [0, -1];
  const s = Math.min(Math.max(0, selected), total - 1);
  const first = s < n ? 0 : s - n + 1;
  return [first, Math.min(total - 1, first + n - 1)];
}

/**
 * Whole numbers for `parts` that add up exactly to `Math.round(total)`, moving each part by less than 1 from its own
 * rounding (largest remainder). Use it when parts are printed in whole dollars beside a printed total. A null part stays null.
 * Signed parts are fine (a cost is negative).
 */
export function roundToTotal(parts: readonly (number | null)[], total: number): (number | null)[] {
  const out = parts.map((p) => (p === null ? null : Math.round(p)));
  let diff = Math.round(total) - out.reduce<number>((t, p) => t + (p ?? 0), 0);
  if (diff === 0) return out;
  // nudge the parts whose rounding moved them furthest in the other direction first
  const order = parts
    .map((p, i) => ({ i, r: p === null ? 0 : p - Math.round(p) }))
    .filter(({ i }) => parts[i] !== null)
    .sort((a, b) => (diff > 0 ? b.r - a.r : a.r - b.r));
  for (let k = 0; diff !== 0 && order.length; k = (k + 1) % order.length) {
    const i = order[k]!.i;
    const step = diff > 0 ? 1 : -1;
    out[i] = out[i]! + step;
    diff -= step;
  }
  return out;
}

/**
 * A value axis for points (not bars, so 0 need not be on it): the extent of `values` and the reference lines, padded by
 * `padFrac` of the span on each side. A single value gets ± `padFrac` of itself (or ± 1 at 0). Null for no values.
 */
export function paddedDomain(values: readonly number[], refs: readonly (number | null)[] = [], padFrac = 0.15): [number, number] | null {
  const all = [...values, ...refs.filter((r): r is number => r !== null)].filter(Number.isFinite);
  if (!all.length) return null;
  const lo = Math.min(...all), hi = Math.max(...all);
  const pad = hi > lo ? (hi - lo) * padFrac : Math.abs(lo) * padFrac || 1;
  return [lo - pad, hi + pad];
}

/** The indexes worth printing a value on: the lowest, the highest when asked, and the last. Unique, ascending. */
export function labelledIndexes(values: readonly number[], opts: { highest?: boolean } = {}): number[] {
  if (!values.length) return [];
  let lo = 0, hi = 0;
  values.forEach((v, i) => { if (v < values[lo]!) lo = i; if (v > values[hi]!) hi = i; });
  return [...new Set([lo, ...(opts.highest ? [hi] : []), values.length - 1])].sort((a, b) => a - b);
}

/**
 * A diverging bar on a track whose middle is 0 and whose ends are ± `maxAbs` (design G6): left edge and width as % of the
 * track. A non-zero value is at least `minPct` wide so it never vanishes; 0 (or no scale) gives a zero-width bar at the middle.
 */
export function divergingSpan(value: number, maxAbs: number, minPct = 0.6): { left: number; width: number } {
  if (!Number.isFinite(value) || !(maxAbs > 0) || value === 0) return { left: 50, width: 0 };
  const w = Math.max(minPct, Math.min(50, (Math.abs(value) / maxAbs) * 50));
  return value < 0 ? { left: 50 - w, width: w } : { left: 50, width: w };
}
