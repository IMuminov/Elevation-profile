// Pure scale helpers for the small DOM/SVG charts (src/chart/columns.ts, src/chart/waterfall.ts). No DOM.

/** A linear map from the domain [d0, d1] to the range [r0, r1]; a zero-width domain maps everything to the range's middle. */
export function linearScale(domain: readonly [number, number], range: readonly [number, number]): (v: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  if (d1 === d0) return () => (r0 + r1) / 2;
  const k = (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

/** The "nice" step (1, 2 or 5 × 10^k) closest to span ÷ count. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0) || !(count > 0)) return 1;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * pow;
}

/** About `count` round ticks covering [min, max] (the first ≤ min, the last ≥ max); always holds 0 when the range crosses it. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    if (min === 0) return [0, 1];
    const s = niceStep(Math.abs(min), 1);
    return min > 0 ? [0, Math.ceil(min / s) * s] : [Math.floor(min / s) * s, 0];
  }
  const step = niceStep(max - min, count);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  // rounding to the step's decimals keeps 0.1 + 0.2 from printing as 0.30000000000000004
  const dec = Math.max(0, -Math.floor(Math.log10(step)));
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Number(v.toFixed(dec)) || 0);
  return out;
}

export interface Bands {
  /** Left edge of each band, in px from the plot's left. */
  x: number[];
  /** The width of every band's slot (what a tap hits). */
  slot: number;
  /** The drawn mark's width: at most `maxBand`, with `gap` px between neighbouring marks. */
  band: number;
}

/** `n` equal slots across `width`; each mark is centred in its slot, at most `maxBand` wide and `gap` px from the next. */
export function bandLayout(n: number, width: number, opts: { gap: number; maxBand: number }): Bands {
  if (n <= 0 || width <= 0) return { x: [], slot: 0, band: 0 };
  const slot = width / n;
  const band = Math.max(0, Math.min(opts.maxBand, slot - opts.gap));
  return { x: Array.from({ length: n }, (_, i) => i * slot), slot, band };
}
