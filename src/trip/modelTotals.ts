// The model's per-segment results added up (pure): for the selected days and for each usable fill-up interval, with the
// engine-on stop time as idle fuel. Parts add up to the modelled total; unknown engine state stays a range (PLAN Part 4.2).
import { TRIP } from '../config';
import type { Fillup } from '../fuel/fillups';
import { addParts, emptyParts, type TraceParts } from '../truck/simulation/drivenTrace';
import type { IntervalFit } from './calibrate';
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
}

export const PART_KEYS = ['baseline', 'terrain', 'wind', 'idle', 'speed', 'stopGo'] as const;
export type PartKey = (typeof PART_KEYS)[number];

export const partsSum = (p: TraceParts): number => PART_KEYS.reduce((t, k) => t + p[k], 0);

/** Seconds of the stop's engine-on and engine-unknown time inside [from, to]. */
export function stopSeconds(stops: readonly Stop[], from: number, to: number): { onS: number; unknownS: number } {
  let onS = 0, unknownS = 0;
  for (const s of stops) {
    for (const e of s.engineSpans) {
      const sec = Math.max(0, Math.min(e.endTs, to) - Math.max(e.startTs, from)) / 1000;
      if (e.state === 'on') onS += sec; else if (e.state === 'unknown') unknownS += sec;
    }
  }
  return { onS, unknownS };
}

export function build(id: string, title: string, from: number, to: number, run: TripModelRun, stops: readonly Stop[]): Waterfall {
  const segs: SegmentModel[] = run.segments.filter((s) => (s.startTs + s.endTs) / 2 >= from && (s.startTs + s.endTs) / 2 <= to);
  let parts = emptyParts(), dist = 0, noWx = 0, allS = 0;
  for (const s of segs) {
    parts = addParts(parts, s.parts);
    dist += s.distanceM;
    const sec = (s.endTs - s.startTs) / 1000;
    allS += sec;
    if (s.noWeather) noWx += sec;
  }
  const { onS, unknownS } = stopSeconds(stops, from, to);
  const idleGal = (onS * run.idleGalPerH) / 3600;
  parts = { ...parts, idle: parts.idle + idleGal, total: parts.total + idleGal };
  return { id, title, fromTs: from, toTs: to, parts, idleUnknownGal: (unknownS * run.idleGalPerH) / 3600, distanceM: dist, measured: null, price: null, vsMeasured: null, noWeatherShare: allS > 0 ? noWx / allS : 0, calib: null };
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
