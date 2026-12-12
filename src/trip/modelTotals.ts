// The model's per-segment results added up (pure): for the selected days and for each usable fill-up interval, with the
// engine-on stop time as idle fuel. Parts add up to the modelled total; unknown engine state stays a range (PLAN Part 4.2).
import { TRIP } from '../config';
import type { Fillup } from '../fuel/fillups';
import { addParts, emptyParts, type TraceParts } from '../truck/simulation/drivenTrace';
import type { IntervalFit } from './calibrate';
import type { EngineTime } from './engineHours';
import type { FillupInterval } from './link';
import type { SegmentModel, TripModelRun } from './tripModel';
import type { TripResult } from './tripData';
import type { Stop } from './types';

export interface Waterfall {
  id: string;
  title: string;
  fromTs: number; toTs: number;
  /** Modelled gallons by cause. Idle counts the engine-on stop time and the standing in traffic only. */
  parts: TraceParts;
  /** Extra gallons if the stop time whose engine state is unknown was idling too (a range, never silently added). */
  idleUnknownGal: number;
  distanceM: number;
  measured: { gallons: number; mpg: number | null; miles: number | null; source: 'odometer' | 'gps' | null; toFillupId: string } | null;
  /** Dollars per gallon and where it comes from (the later fill-up of the interval). */
  price: { perGal: number; label: string } | null;
  /** Modelled vs measured gallons: (model − measured) / measured, when measured exists. */
  vsMeasured: number | null;
  noWeatherShare: number;
  /** Part 9: what the calibration says about this interval (null before it is in the fit). */
  calib: IntervalFit | null;
  /** A fill-up interval's engine hours split into driving and idle (src/trip/engineHours.ts). */
  engine?: EngineTime | null;
}

/** Idle gallons of the engine hours that ran while the phone recorded nothing (not in any stop or segment), at the
 *  temperature in the middle of the interval. */
export const offTrackIdleGal = (i: Pick<FillupInterval, 'engineTime' | 'fromTs' | 'toTs'>, run: Pick<TripModelRun, 'idleGalPerH' | 'idleFactorAt'>): number =>
  ((i.engineTime?.idleOffTrackS ?? 0) * run.idleGalPerH * (run.idleFactorAt?.((i.fromTs + i.toTs) / 2) ?? 1)) / 3600;

export const PART_KEYS = ['baseline', 'terrain', 'wind', 'idle', 'speed', 'stopGo'] as const;
export type PartKey = (typeof PART_KEYS)[number];

export const partsSum = (p: TraceParts): number => PART_KEYS.reduce((t, k) => t + p[k], 0);

/**
 * Seconds of the stops' engine-on and engine-unknown time inside [from, to]. With `factorAt` (the idle rate's
 * temperature multiplier at a time, model audit M5) each second counts that many idle seconds at the base rate; long
 * spans are weighed an hour at a time.
 */
export function stopSeconds(stops: readonly Stop[], from: number, to: number, factorAt?: (ts: number) => number): { onS: number; unknownS: number } {
  let onS = 0, unknownS = 0;
  for (const s of stops) {
    for (const e of s.engineSpans) {
      const a = Math.max(e.startTs, from), b = Math.min(e.endTs, to);
      if (b <= a || e.state === 'off') continue;
      let sec = 0;
      if (!factorAt) sec = (b - a) / 1000;
      else for (let t = a; t < b; t += 3_600_000) { const c = Math.min(b, t + 3_600_000); sec += ((c - t) / 1000) * factorAt((t + c) / 2); }
      if (e.state === 'on') onS += sec; else unknownS += sec;
    }
  }
  return { onS, unknownS };
}

/** `exclusiveEnd`: a segment whose middle is exactly at `to` belongs to the next window (for windows cut into pieces). */
export function build(id: string, title: string, from: number, to: number, run: TripModelRun, stops: readonly Stop[], exclusiveEnd = false): Waterfall {
  const inside = (m: number): boolean => m >= from && (exclusiveEnd ? m < to : m <= to);
  const segs: SegmentModel[] = run.segments.filter((s) => inside((s.startTs + s.endTs) / 2));
  let parts = emptyParts(), dist = 0, noWx = 0, allS = 0;
  for (const s of segs) {
    parts = addParts(parts, s.parts);
    dist += s.distanceM;
    const sec = (s.endTs - s.startTs) / 1000;
    allS += sec;
    if (s.noWeather) noWx += sec;
  }
  const { onS, unknownS } = stopSeconds(stops, from, to, run.idleFactorAt);
  const idleGal = (onS * run.idleGalPerH) / 3600;
  parts = { ...parts, idle: parts.idle + idleGal, total: parts.total + idleGal };
  return { id, title, fromTs: from, toTs: to, parts, idleUnknownGal: (unknownS * run.idleGalPerH) / 3600, distanceM: dist, measured: null, price: null, vsMeasured: null, noWeatherShare: allS > 0 ? noWx / allS : 0, calib: null };
}

/** One usable fill-up interval's measured gallons ÷ the model's gallons over it. */
export interface FuelScale { fromTs: number; toTs: number; k: number }

/**
 * Scale factors that turn the model's gallons into the MEASURED gallons inside each usable fill-up interval (PLAN §1:
 * fill-ups are the only measured fuel; the model only splits it). An interval whose ratio is absurd is skipped.
 */
export function fuelScales(run: TripModelRun, r: Pick<TripResult, 'intervals' | 'links'>): FuelScale[] {
  const out: FuelScale[] = [];
  for (const i of r.intervals) {
    if (!i.usable || !(i.gallonsMeasured > 0)) continue;
    const model = build('k', 'k', i.fromTs, i.toTs, run, r.links.stops).parts.total + offTrackIdleGal(i, run);
    const k = model > 0 ? i.gallonsMeasured / model : NaN;
    if (Number.isFinite(k) && k >= TRIP.model.scaleMin && k <= TRIP.model.scaleMax) out.push({ fromTs: i.fromTs, toTs: i.toTs, k });
  }
  return out.sort((a, b) => a.fromTs - b.fromTs);
}

const scaleParts = (p: TraceParts, k: number): TraceParts => ({
  baseline: p.baseline * k, terrain: p.terrain * k, wind: p.wind * k, idle: p.idle * k, speed: p.speed * k, stopGo: p.stopGo * k, total: p.total * k,
});

/**
 * Like `build`, but where a usable fill-up interval covers the window the model's gallons are scaled to that interval's
 * measured gallons (every part by the same factor, so the parts still add up). `measuredShare` = share of the gallons
 * that come from fill-ups this way; the rest is the model alone.
 */
export function buildMeasured(id: string, title: string, from: number, to: number, run: TripModelRun, stops: readonly Stop[], scales: readonly FuelScale[]): Waterfall & { measuredShare: number } {
  const pieces: Array<{ a: number; b: number; k: number | null }> = [];
  let cur = from;
  for (const s of scales) {
    if (s.toTs <= cur || s.fromTs >= to) continue;
    if (s.fromTs > cur) pieces.push({ a: cur, b: s.fromTs, k: null });
    const b = Math.min(to, s.toTs);
    pieces.push({ a: Math.max(cur, s.fromTs), b, k: s.k });
    cur = b;
  }
  if (cur < to || !pieces.length) pieces.push({ a: cur, b: to, k: null });
  const whole = build(id, title, from, to, run, stops);
  let parts = emptyParts(), scaledGal = 0;
  pieces.forEach((p, n) => {
    const w = build(id, title, p.a, p.b, run, stops, n < pieces.length - 1);
    const sp = scaleParts(w.parts, p.k ?? 1);
    parts = addParts(parts, sp);
    if (p.k !== null) scaledGal += sp.total;
  });
  return { ...whole, parts, measuredShare: parts.total > 0 ? scaledGal / parts.total : 0 };
}

const priceOf = (f: Fillup | undefined): Waterfall['price'] => (f && f.pricePerGal > 0 ? { perGal: f.pricePerGal, label: f.location.label ?? 'the fill-up' } : null);

/**
 * One card for the selected days (modelled only) and one for each usable fill-up interval (modelled next to measured).
 * Dollars use the price of the interval's later fill-up; the selected days use the newest interval's price when there is one.
 */
export function waterfalls(run: TripModelRun, r: TripResult, fills: readonly Fillup[]): Waterfall[] {
  const byId = new Map(fills.map((f) => [f.id, f]));
  const stops = r.links.stops;
  const out: Waterfall[] = [];
  const intervals = r.intervals.filter((i) => i.usable);
  if (r.range) {
    const all = build('selected', 'The selected days', r.range[0], r.range[1], run, stops);
    const last = intervals[intervals.length - 1];
    if (last) all.price = priceOf(byId.get(last.toFillupId));
    out.push(all);
  }
  for (const i of intervals) out.push(intervalCard(i, run, stops, byId));
  return out;
}

function intervalCard(i: FillupInterval, run: TripModelRun, stops: readonly Stop[], byId: ReadonlyMap<string, Fillup>): Waterfall {
  const to = byId.get(i.toFillupId);
  const w = build(`interval:${i.toFillupId}`, 'Between two fill-ups', i.fromTs, i.toTs, run, stops);
  const off = offTrackIdleGal(i, run);
  if (off > 0) w.parts = { ...w.parts, idle: w.parts.idle + off, total: w.parts.total + off };
  w.engine = i.engineTime ?? null;
  const miles = i.mpgSource === 'odometer' ? i.milesOdometer : i.milesGps;
  w.measured = { gallons: i.gallonsMeasured, mpg: i.mpg, miles, source: i.mpgSource, toFillupId: i.toFillupId };
  w.price = priceOf(to);
  w.vsMeasured = i.gallonsMeasured > 0 ? (w.parts.total - i.gallonsMeasured) / i.gallonsMeasured : null;
  return w;
}

export const isFarApart = (w: Waterfall): boolean => w.vsMeasured !== null && Math.abs(w.vsMeasured) > TRIP.model.farApartShare;

/** Adds the fit's per-interval accuracy (priors, fitted, leave-one-out) to the interval cards. */
export function attachCalibration(cards: readonly Waterfall[], fits: readonly IntervalFit[]): Waterfall[] {
  const by = new Map(fits.map((f) => [`interval:${f.key.split('>')[1]}`, f]));
  return cards.map((c) => (by.has(c.id) ? { ...c, calib: by.get(c.id)! } : c));
}

/** The intervals with `gallonsModelled` filled from the model's totals (PLAN Part 5 left it null until the model ran). */
export function withModelled(intervals: readonly FillupInterval[], cards: readonly Waterfall[]): FillupInterval[] {
  const total = new Map(cards.map((c) => [c.id, c.parts.total]));
  return intervals.map((i) => ({ ...i, gallonsModelled: total.get(`interval:${i.toFillupId}`) ?? i.gallonsModelled }));
}
