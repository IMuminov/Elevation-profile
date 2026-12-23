// The Fill-ups page's two graphs (Log, owner's choice E, 2026-12-23), worked out from the saved fill-ups. Pure.
// One entry per fill-up with what was paid per gallon and the MPG of the tank it ended, the running average of each
// (weighted by gallons, so a small top-up does not pull it), and whether the newest few are up or down on those before.
import { LOG_UI } from '../config';
import { fillupInstant } from '../trip/fillupLink';
import { mpgSeries } from './fillupSeries';
import type { Fillup } from './fillups';

export interface TrendPoint {
  fillup: Fillup;
  ts: number;
  price: number;
  priceTrend: number | null;
  /** The MPG measured since the fill-up before; null when it cannot be worked out (`mpgNote` says why). */
  mpg: number | null;
  mpgTrend: number | null;
  /** Why there is no MPG, or what is out of the ordinary about it (then it is left out of the trend). */
  mpgNote: string | null;
  unusual: boolean;
}

/** The newest fill-ups against as many before them: `now` − `before`, over `count` fill-ups each. */
export interface TrendChange { now: number; before: number; change: number; count: number }

export interface FillupTrends {
  /** Oldest first, the newest `LOG_UI.chartFills`. */
  points: TrendPoint[];
  priceChange: TrendChange | null;
  mpgChange: TrendChange | null;
}

interface Weighted { value: number; weight: number }
const average = (xs: readonly Weighted[]): number => xs.reduce((s, x) => s + x.value, 0) / xs.reduce((s, x) => s + x.weight, 0);

/** The average of the last `trendFills` entries up to and including each one; null until there are `trendMin`. */
function running(xs: readonly Weighted[]): (number | null)[] {
  return xs.map((_, i) => (i + 1 < LOG_UI.trendMin ? null : average(xs.slice(Math.max(0, i + 1 - LOG_UI.trendFills), i + 1))));
}

export function trendChange(xs: readonly Weighted[]): TrendChange | null {
  const count = Math.min(LOG_UI.trendFills, Math.floor(xs.length / 2));
  if (count < LOG_UI.arrowMin) return null;
  const now = average(xs.slice(-count)), before = average(xs.slice(-2 * count, -count));
  return { now, before, change: now - before, count };
}

function whyNoMpg(f: Fillup): string {
  if (f.partial) return 'Partial fill: counted with the next one';
  return f.odometer === null ? 'No trip miles for this one' : 'Not known for this one';
}

export function fillupTrends(fillups: readonly Fillup[]): FillupTrends {
  const list = fillups.map((f) => ({ f, ts: fillupInstant(f, null)?.ts ?? null }))
    .filter((x): x is { f: Fillup; ts: number } => x.ts !== null).sort((a, b) => a.ts - b.ts);
  const prices = list.map(({ f }) => ({ value: f.pricePerGal * f.gallons, weight: f.gallons }));
  const priceTrend = running(prices);

  const measured = new Map(mpgSeries(fillups).map((p) => [p.id, p]));
  const usual = [...measured.values()].filter((p) => p.unusual === null).sort((a, b) => a.ts - b.ts);
  const miles = usual.map((p) => ({ value: p.miles, weight: p.gallons }));
  const mpgTrend = new Map(running(miles).map((v, i) => [usual[i]!.id, v]));

  const points = list.map(({ f, ts }, i): TrendPoint => {
    const m = measured.get(f.id);
    return {
      fillup: f, ts, price: f.pricePerGal, priceTrend: priceTrend[i]!,
      mpg: m?.mpg ?? null, mpgTrend: mpgTrend.get(f.id) ?? null, mpgNote: m ? m.unusual : whyNoMpg(f), unusual: !!m?.unusual,
    };
  });
  return { points: points.slice(-LOG_UI.chartFills), priceChange: trendChange(prices), mpgChange: trendChange(miles) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The words under a graph from `t0` to `t1`: the month it starts in and each month start after it, none closer than
 * `gapPct` to its neighbour (the starting month gives way). Within one month: the first and the last day.
 */
export function timeAxis(t0: number, t1: number, x: (ts: number) => number, gapPct: number = LOG_UI.axisGapPct): { pct: number; text: string }[] {
  const a = new Date(t0), b = new Date(t1);
  const starts: { pct: number; text: string }[] = [];
  for (let d = new Date(a.getFullYear(), a.getMonth() + 1, 1); d <= b; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) starts.push({ pct: x(d.getTime()), text: MONTHS[d.getMonth()]! });
  if (!starts.length) {
    const day = (d: Date): string => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
    const first = { pct: x(t0), text: day(a) }, last = { pct: x(t1), text: day(b) };
    return first.text === last.text || last.pct - first.pct < gapPct ? [last] : [first, last];
  }
  const first = { pct: x(t0), text: MONTHS[a.getMonth()]! };
  const out = starts[0]!.pct - first.pct >= gapPct ? [first] : [];
  for (const s of starts) if (!out.length || s.pct - out[out.length - 1]!.pct >= gapPct) out.push(s);
  return out;
}
