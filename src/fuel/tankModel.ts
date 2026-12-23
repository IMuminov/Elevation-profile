// The truck's tank, learned from the fill-ups (owner, 2026-12-23: "a model that calibrates itself every time I fill up").
// Pure. A full fill-up with a gauge reading before it says how many gallons lie between E and F on the dash:
//   gallons pumped = span × (1 − gauge)
// The span is a weighted fit of those readings to a starting guess (TANK.spanGal ± spanSdGal): a fill-up from low on the
// gauge says a lot, a top-up from ¾ says little. Every truck learns on its own fill-ups (the mileage log's truck changes
// and TRIP.link.laterTrucks).
// What stays in the tank below E cannot be read off a gauge, so it is a fixed share of the span (TANK.belowEPerSpan). The
// miles to E do not depend on that share; the gallons in the tank and the miles until empty do.
import { TANK, TRIP } from '../config';
import { truckSwapTimes } from '../loads/truckLog';
import { fillupInstant } from '../trip/fillupLink';
import { isPartial, mergeSplitFills, type Timed } from '../trip/intervals';
import { clockIn, wallClock, type Fillup } from './fillups';

export interface TankModel {
  /** Gallons in the tanks filled to the click. */
  fullGal: number;
  /** Gallons still in them when the needle is at E. */
  belowEGal: number;
  /** A fill-up above this is more than the tanks can hold, the model's own doubt allowed for: "check the gallons". */
  maxFillGal: number;
  /** Gauge readings it stands on (0: the starting guess). */
  readings: number;
}

/** One reading: the empty share of the gauge before the fill-up, the gallons that filled it, and its noise (gal). */
interface Reading { empty: number; gal: number; sd: number }

/** The span E to F and its standard deviation: the starting guess and the readings, each weighted by what it says. */
function fit(rs: readonly Reading[]): { span: number; sd: number } {
  let w = 1 / TANK.spanSdGal ** 2, sum = TANK.spanGal * w;
  for (const r of rs) { w += (r.empty / r.sd) ** 2; sum += (r.empty * r.gal) / r.sd ** 2; }
  return { span: sum / w, sd: Math.sqrt(1 / w) };
}

function readingOf(x: Timed): Reading | null {
  const g = x.f.gaugePct;
  if (g == null) return null;
  const empty = 1 - g / 100;
  if (empty < TANK.minEmptyShare) return null;
  // a slip of the finger (or a fill-up that did not fill it): no truck has such a tank
  const span = x.f.gallons / empty;
  if (span < TANK.minSpanGal || span > TANK.maxSpanGal) return null;
  return { empty, gal: x.f.gallons, sd: g === 0 ? TANK.atESdGal : TANK.readingSdGal };
}

/** From three readings on, one the others contradict is left out. */
function agreeing(rs: readonly Reading[]): Reading[] {
  if (rs.length < 3) return [...rs];
  return rs.filter((r, i) => {
    const o = fit(rs.filter((_, j) => j !== i));
    return Math.abs(r.gal - o.span * r.empty) <= TANK.outlierSd * Math.hypot(r.sd, o.sd * r.empty);
  });
}

/** The tank of one truck from its full fill-ups. */
function modelOf(fills: readonly Timed[]): TankModel {
  const used = agreeing(fills.map(readingOf).filter((r): r is Reading => r !== null));
  const { span, sd } = fit(used);
  const guess = span * (1 + TANK.belowEPerSpan);
  const maxFillGal = Math.min(TANK.maxFullGal, guess + 2 * Math.hypot(sd * (1 + TANK.belowEPerSpan), TANK.belowESdGal));
  // it holds at least what once went in
  const most = fills.reduce((m, x) => (x.f.gallons <= maxFillGal ? Math.max(m, x.f.gallons) : m), 0);
  const fullGal = Math.min(TANK.maxFullGal, Math.max(guess, most));
  return { fullGal, belowEGal: fullGal - span, maxFillGal: Math.max(maxFillGal, fullGal), readings: used.length };
}

/** Which truck was driven: grows by one at every truck change. */
function truckNo(ts: number, wall: string | null, swaps: readonly number[]): number {
  return swaps.filter((s) => ts >= s).length + TRIP.link.laterTrucks.filter((t) => wall !== null && wall >= t.from).length;
}

/** The fill-ups of the truck driven at `at`. */
export function sameTruck(fillups: readonly Fillup[], at: number, swaps: readonly number[] = truckSwapTimes()): Fillup[] {
  const no = truckNo(at, clockIn(new Date(at), null), swaps);
  return fillups.filter((f) => { const i = fillupInstant(f, null); return i !== null && truckNo(i.ts, wallClock(f), swaps) === no; });
}

/** The tank of the truck a fill-up went into, or of the one driven at a moment (ms). The fill-ups are read once. */
export function tankModels(fillups: readonly Fillup[], swaps: readonly number[] = truckSwapTimes()): (at: number | Fillup) => TankModel {
  const byTruck = new Map<number, Timed[]>();
  const numbers = new Map<string, number>();
  const timed = fillups.map((f) => ({ f, inst: fillupInstant(f, null) })).filter((x): x is Timed => x.inst !== null).sort((a, b) => a.inst.ts - b.inst.ts);
  for (const x of timed) {
    const no = truckNo(x.inst.ts, wallClock(x.f), swaps);
    numbers.set(x.f.id, no);
    byTruck.set(no, [...(byTruck.get(no) ?? []), x]);
  }
  const made = new Map<number, TankModel>();
  return (at) => {
    const no = typeof at === 'number' ? truckNo(at, clockIn(new Date(at), null), swaps) : numbers.get(at.id) ?? 0;
    const have = made.get(no);
    if (have) return have;
    const model = modelOf(mergeSplitFills(byTruck.get(no) ?? []).filter((x) => !isPartial(x.f)));
    made.set(no, model);
    return model;
  };
}

/** "tank ≈ 262 gal, learned from 3 gauge readings", or that no reading was given yet. */
export const tankBasis = (t: TankModel): string => t.readings
  ? `tank ≈ ${Math.round(t.fullGal)} gal, learned from ${t.readings} gauge reading${t.readings === 1 ? '' : 's'}`
  : `tank ≈ ${Math.round(t.fullGal)} gal, a guess until a fill-up has a gauge reading`;
