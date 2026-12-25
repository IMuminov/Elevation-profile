// The earliest arrival two ways ("your pace" and the route build-up), blended by how close each has been, and the
// arrival by how tight the load is. Times are seconds from leaving the shipper (or from now). Pure.
import { DRIVER } from '../config';
import { isPushing } from './bands';
import { paceFor } from './pace';
import { roadStops, routeLength, usualMovingS, type RoadStops, type RouteSplit, stopsTotalS } from './route';
import { weightedQuantile } from './stats';
import type { Band, Habits } from './types';
import { BAND_ORDER } from './words';

export type Method = 'plain' | 'pace' | 'buildUp' | 'arrival';
/** One past load: predicted less actual seconds, by method. */
export interface Scored { band: Band | null; errorS: Partial<Record<Method, number>> }
export interface PastMargin { band: Band; marginS: number; w: number }

export interface Estimate {
  plainS: number | null; paceS: number | null; buildUpS: number | null;
  earliestS: number | null; method: 'blend' | 'pace' | 'buildUp' | null;
  movingS: number | null; stops: RoadStops | null; leanS: number;
}
export interface EstimateInput {
  habits: Habits; rate: { perHourS: number } | null; band: Band | null;
  distanceM: number; route: RouteSplit | null; heavy: boolean | null; sinceRestS?: number; past: readonly Scored[];
}

const median = (xs: number[]): number | null => weightedQuantile(xs.map((v) => ({ v, w: 1 })), 0.5);
const errorsOf = (past: readonly Scored[], m: Method): number[] => past.flatMap((p) => { const e = p.errorS[m]; return e === undefined ? [] : [e]; });
const offBy = (past: readonly Scored[], m: Method): number | null => median(errorsOf(past, m).map(Math.abs));

/** A way of predicting that has been much worse than plain driving time over enough loads. */
export function setAside(past: readonly Scored[], m: 'pace' | 'buildUp'): boolean {
  const both = past.filter((p) => p.errorS[m] !== undefined && p.errorS.plain !== undefined);
  if (both.length < DRIVER.predict.judgeLoads) return false;
  return offBy(both, m)! > DRIVER.predict.worseBy * offBy(both, 'plain')!;
}

export function estimate(i: EstimateInput): Estimate {
  const { habits, past } = i;
  const cruise = habits.speed.cruiseBlendedMps;
  const plainS = cruise !== null && cruise > 0 ? i.distanceM / cruise : null;
  const paceS = paceFor(habits.pace, i.distanceM, 'pushingS');
  let movingS: number | null = null, stops: RoadStops | null = null, buildUpS: number | null = null;
  if (i.route && routeLength(i.route) > 0) {
    const t = usualMovingS(i.route, habits.speed, i.heavy);
    movingS = t === null ? null : (t * i.distanceM) / routeLength(i.route);
    stops = movingS === null ? null : roadStops(movingS, habits, i.rate, i.sinceRestS ?? 0);
    if (movingS !== null && stops) buildUpS = movingS + stopsTotalS(stops);
  }
  const usePace = paceS !== null && !setAside(past, 'pace'), useBuild = buildUpS !== null && !setAside(past, 'buildUp');
  const inBand = past.filter((p) => p.band === i.band);
  let earliestS: number | null = null, method: Estimate['method'] = null;
  if (usePace && useBuild) {
    const weight = (m: 'pace' | 'buildUp'): number => 1 / Math.max(60, offBy(inBand, m) ?? 60) ** 2;
    const weighed = errorsOf(inBand, 'pace').length >= DRIVER.predict.weighLoads && errorsOf(inBand, 'buildUp').length >= DRIVER.predict.weighLoads;
    const a = weighed ? weight('pace') : 1, b = weighed ? weight('buildUp') : 1;
    earliestS = (a * paceS! + b * buildUpS!) / (a + b); method = 'blend';
  } else if (usePace) { earliestS = paceS; method = 'pace'; }
  else if (useBuild) { earliestS = buildUpS; method = 'buildUp'; }
  // the lean: only where the arrival is the earliest one, so the error is a fair one
  let leanS = 0;
  const errors = errorsOf(inBand, 'arrival');
  if (earliestS !== null && isPushing(i.band) && errors.length) {
    const cap = DRIVER.predict.leanCap * earliestS;
    leanS = -Math.max(-cap, Math.min(cap, (errors.length / (errors.length + DRIVER.predict.leanLoads)) * median(errors)!));
    earliestS += leanS;
  }
  return { plainS, paceS, buildUpS, earliestS, method, movingS, stops, leanS };
}

/** How early the truck usually arrives on loads like this; a band with too few borrows from its neighbours. */
export function marginFor(band: Band, past: readonly PastMargin[]): { marginS: number; loads: number; from: Band } | null {
  const i = BAND_ORDER.indexOf(band);
  for (const from of [band, BAND_ORDER[i + 1], BAND_ORDER[i + 2], BAND_ORDER[i - 1]]) {
    const xs = from ? past.filter((p) => p.band === from) : [];
    if (from && xs.length >= DRIVER.minLoads) return { marginS: weightedQuantile(xs.map((x) => ({ v: x.marginS, w: x.w })), 0.5)!, loads: xs.length, from };
  }
  return null;
}

/** Seconds from the start to arrival. `toTargetS`: from the start to the delivery target. */
export function arrivalS(earliestS: number, band: Band | null, toTargetS: number, past: readonly PastMargin[]): { arrivalS: number | null; margin: ReturnType<typeof marginFor> } {
  if (band === null || isPushing(band)) return { arrivalS: earliestS, margin: null };
  const margin = marginFor(band, past);
  return { arrivalS: margin ? Math.max(earliestS, toTargetS - margin.marginS) : null, margin };
}

/** The middle 80 % of how far off past arrivals like this were: add to the predicted arrival (null: too few). */
export function rangeFor(band: Band | null, past: readonly Scored[]): [number, number] | null {
  const xs = errorsOf(past.filter((p) => p.band === band), 'arrival').map((v) => ({ v: -v, w: 1 }));
  return xs.length < DRIVER.predict.rangeLoads ? null : [weightedQuantile(xs, 0.1)!, weightedQuantile(xs, 0.9)!];
}
