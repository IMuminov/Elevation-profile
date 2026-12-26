// Fuel from the fill-ups around the trip (docs/WEEKS_TRIPS_PLAN.md §4.4). Trips and gap pieces tile time (I1), so each
// closed fill-up interval is cut into slices, one per trip and gap piece it overlaps, and its gallons and dollars are
// shared by the weight of the best tier the interval supports. The open stretch after the newest full fill-up is
// estimated and marked pending; the time before the first fill-up is estimated and stays an estimate. Pure.
import { WORK } from '../config';
import { idleNoGps } from './idleAlloc';
import type { ClosedInterval, FuelTimeline, Stretch } from './intervals';
import type { GpsOf } from './miles';
import type { IdleOf } from './trackTrip';
import type { FuelShare } from './types';

/** A trip or a gap piece as the fuel sees it. Its miles were driven inside [milesFromTs, milesToTs] (a trip: its `loaded` phase). */
export interface FuelSpan {
  id: string;
  /** Up to now at most. */ startTs: number; endTs: number;
  miles: number | null;
  milesFromTs: number; milesToTs: number;
}

/** The part of one span inside one interval or stretch. */
export interface Slice { spanId: string; startTs: number; endTs: number; miles: number | null; idleS: number | null }

export type Method = 'model' | 'miles' | 'time';
/** A way to weigh slices; null when it cannot weigh one (the interval falls to the next tier). `accepts`: whether the
 *  tier may be used for a closed interval at all (tier `model` needs the track to cover it). */
export interface Tier { method: Method; weigh: (s: Slice) => number | null; accepts?: (k: { fromTs: number; toTs: number }) => boolean }

/** Planning figures: the estimate of the stretches and the idle's mile-equivalent in the `miles` tier. */
export interface FuelPlan { mpg: number; idleGalPerH: number; runMph: number }

/** `miles`: miles in the slice + idle hours × `idleGalPerH` × planning MPG (idle as mile-equivalents). */
export const milesTier = (plan: Pick<FuelPlan, 'mpg' | 'idleGalPerH'>): Tier => ({
  method: 'miles',
  weigh: (s) => (s.miles === null ? null : s.miles + ((s.idleS ?? 0) / 3600) * plan.idleGalPerH * plan.mpg),
});
/** `time`: the slice's seconds. */
export const timeTier: Tier = { method: 'time', weigh: (s) => (s.endTs - s.startTs) / 1000 };
const RANK: Record<Method, number> = { model: 0, miles: 1, time: 2 };

const overlap = (a: number, b: number, from: number, to: number): number => Math.max(0, Math.min(b, to) - Math.max(a, from));

/**
 * The slices of `spans` inside [fromTs, toTs) (null: unbounded). A slice's miles are its span's miles in the share of the
 * miles window it holds: by the GPS miles when `gpsOf` gives both, else by time. A window of no length holds its miles
 * at its instant. Idle is filled in by `allocate`.
 */
export function slicesOf(spans: readonly FuelSpan[], fromTs: number | null, toTs: number | null, gpsOf: GpsOf | null = null): Slice[] {
  const lo = fromTs ?? -Infinity, hi = toTs ?? Infinity;
  const out: Slice[] = [];
  for (const sp of spans) {
    const a = Math.max(sp.startTs, lo), b = Math.min(sp.endTs, hi);
    if (!(b > a)) continue;
    let miles: number | null = null;
    if (sp.miles !== null) {
      const wa = sp.milesFromTs, wb = Math.max(sp.milesToTs, sp.milesFromTs + 1);
      const ca = Math.max(a, wa), cb = Math.min(b, wb);
      const whole = gpsOf ? gpsOf(wa, wb) : null;
      const part = gpsOf && cb > ca ? gpsOf(ca, cb) : null;
      miles = cb <= ca ? 0
        : whole && part && whole.miles > 0 ? (sp.miles * Math.min(part.miles, whole.miles)) / whole.miles
        : (sp.miles * overlap(a, b, wa, wb)) / (wb - wa);
    }
    out.push({ spanId: sp.id, startTs: a, endTs: b, miles, idleS: null });
  }
  return out;
}

/**
 * A closed interval's slices whose miles are not known, given a weight in miles so the interval is not shared by hours
 * (a day parked would take the fuel of a day driven): the interval's dash miles less the slices whose miles are known,
 * shared by the slices' time; without a dash reading, the miles the track saw of each. They only weigh the slices: the
 * span's own miles stay unknown (I6). Set in place.
 */
export function fillUnknownMiles(slices: Slice[], seen: readonly (number | null)[], dashMiles: number | null): void {
  const open = slices.map((s, i) => ({ s, seen: seen[i] ?? null })).filter((x) => x.s.miles === null);
  if (!open.length || open.length === slices.length) return;
  const known = slices.reduce((t, s) => t + (s.miles ?? 0), 0);
  if (dashMiles !== null) {
    const rest = Math.max(0, dashMiles - known), all = open.reduce((t, x) => t + x.s.endTs - x.s.startTs, 0);
    for (const x of open) x.s.miles = all > 0 ? (rest * (x.s.endTs - x.s.startTs)) / all : 0;
  } else if (open.every((x) => x.seen !== null)) for (const x of open) x.s.miles = x.seen;
}

/** One closed interval shared over its slices by the first tier that weighs them all. */
export function splitInterval(gal: number, usd: number, slices: readonly Slice[], tiers: readonly Tier[]): { method: Method; gal: number[]; usd: number[]; weight: number } {
  for (const tier of [...tiers, timeTier]) {
    const w = slices.map(tier.weigh);
    if (w.some((x) => x === null || !Number.isFinite(x) || x < 0)) continue;
    const ws = w as number[];
    const sum = ws.reduce((t, x) => t + x, 0);
    // W = 0 (no miles and no idle anywhere in it): by the slices' seconds
    if (!(sum > 0)) continue;
    return { method: tier.method, gal: ws.map((x) => (gal * x) / sum), usd: ws.map((x) => (usd * x) / sum), weight: sum };
  }
  return { method: 'time', gal: slices.map(() => 0), usd: slices.map(() => 0), weight: 0 };
}

/** What happened to one closed interval: its slices' gallons and dollars (I2), or none when no trip or gap was in it.
 *  `scale`: tier `model` only, the measured gallons ÷ the model's (the open stretch is estimated with it). */
export interface IntervalAlloc { id: string; gal: number; usd: number; method: Method | null; slices: { spanId: string; gal: number; usd: number }[]; scale?: number }

interface Acc {
  measuredGal: number; measuredUsd: number; pendingGal: number; pendingUsd: number; estGal: number; estUsd: number;
  missingGal: boolean; missingUsd: boolean; methods: Method[]; estimated: boolean; dateOnly: boolean; idleS: number | null; intervalIds: string[]; fillupIds: string[];
}
const acc = (): Acc => ({
  measuredGal: 0, measuredUsd: 0, pendingGal: 0, pendingUsd: 0, estGal: 0, estUsd: 0, missingGal: false, missingUsd: false,
  methods: [], estimated: false, dateOnly: false, idleS: null, intervalIds: [], fillupIds: [],
});
const addIdle = (a: Acc, s: number | null): void => { if (s !== null) a.idleS = (a.idleS ?? 0) + s; };

/** A trip's or gap piece's fuel and the fill-ups it came from. */
export interface SpanFuel { fuel: FuelShare; fillupIds: string[] }

/**
 * §4.4 over the whole timeline. `tiers` are tried in order (`time` is always last); tier `model` (`enrich.ts`) comes
 * first when there are model runs. Spans with no slice (not started) keep no figure. The stretches are estimated by the
 * model's gallons × the mean scale of the newest model-tier intervals where the model weighs the slice, else by plan. `idleOf` is the track's idle (§4.3, the day
 * facts): where it has none, a closed interval's idle is the engine hours less the miles at the running speed.
 */
export function allocate(timeline: FuelTimeline, spans: readonly FuelSpan[], plan: FuelPlan, tiers: readonly Tier[] = [milesTier(plan)], gpsOf: GpsOf | null = null, idleOf: IdleOf | null = null): { spans: Map<string, SpanFuel>; intervals: IntervalAlloc[] } {
  const by = new Map<string, Acc>(spans.map((s) => [s.id, acc()]));
  const intervals: IntervalAlloc[] = [];
  for (const k of timeline.closed) {
    const slices = slicesOf(spans, k.fromTs, k.toTs, gpsOf);
    const seen = slices.map((s) => { const g = s.miles === null ? gpsOf?.(s.startTs, s.endTs) : null; return g && g.coverage >= WORK.miles.weighCoverage ? g.miles : null; });
    intervals.push(closed(k, slices, by, plan, tiers.filter((t) => !t.accepts || t.accepts(k)), idleOf, seen));
  }
  const model = tiers.find((t) => t.method === 'model') ?? null;
  const scales = intervals.filter((k) => k.scale !== undefined).slice(-WORK.enrich.scaleIntervals).map((k) => k.scale!);
  const scale = model && scales.length ? scales.reduce((t, x) => t + x, 0) / scales.length : null;
  for (const st of [timeline.before, timeline.open]) {
    if (!st) continue;
    const slices = slicesOf(spans, st.fromTs, st.toTs, gpsOf);
    const idle = idleOf ? idleOf(null, slices) : null;
    if (idle) slices.forEach((s, i) => { s.idleS = idle[i]!; });
    estimate(st, slices, by, plan, model && scale !== null ? (s) => { const w = model.weigh(s); return w === null ? null : w * scale; } : null);
  }
  const out = new Map<string, SpanFuel>();
  for (const sp of spans) {
    const a = by.get(sp.id)!;
    const touched = a.methods.length > 0 || a.estimated;
    out.set(sp.id, { fuel: touched ? shareOf(a, plan) : untouched(), fillupIds: a.fillupIds });
  }
  return { spans: out, intervals };
}

function closed(k: ClosedInterval, slices: Slice[], by: Map<string, Acc>, plan: FuelPlan, tiers: readonly Tier[], idleOf: IdleOf | null, seen: readonly (number | null)[]): IntervalAlloc {
  if (!slices.length) return { id: k.id, gal: k.gal, usd: k.usd, method: null, slices: [] };
  fillUnknownMiles(slices, seen, k.src.flags?.some((f) => f.kind === 'truck-change') ? null : k.src.milesOdometer);
  const known = slices.every((s) => s.miles !== null);
  const miles = k.src.milesOdometer ?? (known ? slices.reduce((t, s) => t + s.miles!, 0) : null);
  const idle = idleOf?.(k, slices) ?? idleNoGps(k.src.engineMinutes, miles, plan.runMph, slices);
  slices.forEach((s, i) => { s.idleS = idle[i]!; });
  const split = splitInterval(k.gal, k.usd, slices, tiers);
  // a fill-up with a date but no time: where the tank ends between two trips is a guess, so the shares are estimates
  const guessed = slices.length > 1 && k.src.flags?.some((f) => f.kind === 'time-approximate');
  slices.forEach((s, i) => {
    const a = by.get(s.spanId)!;
    if (guessed) { a.estGal += split.gal[i]!; a.estUsd += split.usd[i]!; a.dateOnly = true; } else { a.measuredGal += split.gal[i]!; a.measuredUsd += split.usd[i]!; }
    a.methods.push(split.method); addIdle(a, s.idleS);
    if (!a.intervalIds.includes(k.id)) a.intervalIds.push(k.id);
    for (const f of k.fillupIds) if (!a.fillupIds.includes(f)) a.fillupIds.push(f);
  });
  const out: IntervalAlloc = { id: k.id, gal: k.gal, usd: k.usd, method: split.method, slices: slices.map((s, i) => ({ spanId: s.spanId, gal: split.gal[i]!, usd: split.usd[i]! })) };
  if (split.method === 'model' && split.weight > 0 && k.gal > 0) out.scale = k.gal / split.weight;
  return out;
}

/** ≈ the model's gallons × the scale (`byModel`, where it weighs the slice), else miles ÷ planning MPG + idle hours ×
 *  idle rate; at the stretch's price. */
function estimate(st: Stretch, slices: readonly Slice[], by: Map<string, Acc>, plan: FuelPlan, byModel: ((s: Slice) => number | null) | null): void {
  for (const s of slices) {
    const a = by.get(s.spanId)!;
    a.estimated = true;
    const modelled = byModel?.(s) ?? null;
    if (modelled === null && (s.miles === null || !(plan.mpg > 0))) { a.missingGal = true; continue; }
    const gal = modelled ?? s.miles! / plan.mpg + ((s.idleS ?? 0) / 3600) * plan.idleGalPerH;
    const usd = st.pricePerGal === null ? null : gal * st.pricePerGal;
    if (usd === null) a.missingUsd = true;
    if (st.kind === 'pending') { a.pendingGal += gal; a.pendingUsd += usd ?? 0; } else { a.estGal += gal; a.estUsd += usd ?? 0; }
    addIdle(a, s.idleS);
  }
}

const untouched = (): FuelShare => ({
  gal: null, usd: null, measuredShare: 0, method: null, pendingGal: 0, pendingUsd: 0, idleS: null, idleGal: null, idleUsd: null, intervalIds: [],
});

function shareOf(a: Acc, plan: FuelPlan): FuelShare {
  const known = a.measuredGal + a.pendingGal + a.estGal;
  const gal = a.missingGal ? null : known;
  const usd = gal === null || a.missingUsd ? null : a.measuredUsd + a.pendingUsd + a.estUsd;
  const method = a.methods.length ? a.methods.reduce((w, m) => (RANK[m] > RANK[w] ? m : w)) : 'estimate';
  const idleGal = a.idleS === null ? null : (a.idleS / 3600) * plan.idleGalPerH;
  return {
    gal, usd, measuredShare: known > 0 ? a.measuredGal / known : 0, method,
    pendingGal: a.pendingGal, pendingUsd: a.pendingUsd,
    idleS: a.idleS, idleGal, idleUsd: idleGal !== null && gal !== null && gal > 0 && usd !== null ? (idleGal * usd) / gal : null,
    intervalIds: a.intervalIds, ...(a.dateOnly ? { dateOnly: true } : {}),
  };
}
