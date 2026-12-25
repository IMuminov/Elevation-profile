// The clock time set distances really take: measured from the start of a leg, and again from the end of each real stop
// inside it, with whatever stops fell in between. Pure.
import { DRIVER } from '../config';
import { M_PER_MI } from '../util/units';
import type { FactHole, FactSample } from '../work/dayFacts';
import { isPushing } from './bands';
import { weightedMean, weightedQuantile, weightOfAge, type Weighted } from './stats';
import type { PaceCurve, PaceWindows, Row } from './types';

export interface LegInput {
  samples: readonly FactSample[]; holes: readonly FactHole[];
  /** When the truck left each stop of 10 minutes or more inside the leg. */ leaves: readonly number[];
  startTs: number; endTs: number;
}

export function paceWindows(i: LegInput): PaceWindows[] {
  // metres driven by each instant; a short hole the truck moved across counts its distance
  const moves: { t0: number; t1: number; m: number }[] = [
    ...i.samples.map((s) => ({ t0: s.t0, t1: s.t1, m: s.m })),
    ...i.holes.filter((h) => h.movedM > 0 && h.movedM <= DRIVER.paceHoleM && h.fromTs >= i.startTs && h.toTs <= i.endTs)
      .map((h) => ({ t0: h.fromTs, t1: h.toTs, m: h.movedM })),
  ].sort((a, b) => a.t0 - b.t0);
  const breaks = i.holes.filter((h) => h.movedM > DRIVER.paceHoleM && h.toTs > i.startTs && h.fromTs < i.endTs);
  const starts = [...new Set([i.startTs, ...i.leaves.filter((t) => t > i.startTs && t < i.endTs)])].sort((a, b) => a - b);
  const windows = (miles: number): number[] => {
    const goal = miles * M_PER_MI;
    return starts.flatMap((start) => {
      let m = 0;
      for (const x of moves) {
        if (x.t1 <= start) continue;
        const from = Math.max(x.t0, start), share = x.t1 > x.t0 ? (x.t1 - from) / (x.t1 - x.t0) : 1;
        if (m + x.m * share >= goal - 0.5) {
          const end = from + (x.t1 - from) * Math.min(1, x.m * share > 0 ? (goal - m) / (x.m * share) : 1);
          return breaks.some((h) => h.toTs > start && h.fromTs < end) ? [] : [(end - start) / 1000];
        }
        m += x.m * share;
      }
      return [];
    });
  };
  return DRIVER.paceMiles.map((miles) => ({ miles, elapsedS: windows(miles) })).filter((w) => w.elapsedS.length > 0);
}

/** One leg weighs `w` for each distance, however many windows it has. */
export function windowsAt(rows: readonly Row[], miles: number, now: number): { values: Weighted[]; loads: number } {
  let loads = 0;
  const values = rows.flatMap((r) => {
    const xs = r.pace.find((p) => p.miles === miles)?.elapsedS ?? [];
    if (!xs.length) return [];
    loads++;
    const w = weightOfAge(r.endTs, now) / xs.length;
    return xs.map((v) => ({ v, w }));
  });
  return { values, loads };
}

export function learnPace(rows: readonly Row[], now: number): PaceCurve[] {
  const loaded = rows.filter((r) => r.kind === 'trip');
  return DRIVER.paceMiles.map((miles) => {
    const all = windowsAt(loaded, miles, now);
    const pushed = windowsAt(loaded.filter((r) => isPushing(r.band)), miles, now);
    const enough = all.loads >= DRIVER.minLoads;
    const estimated = pushed.loads < DRIVER.minLoads;
    return {
      miles, loads: all.loads,
      usualS: enough ? weightedQuantile(all.values, 0.5) : null, averageS: enough ? weightedMean(all.values) : null,
      pushingS: !estimated ? weightedQuantile(pushed.values, 0.5) : enough ? weightedQuantile(all.values, 0.25) : null,
      pushingEstimated: estimated,
      fastestS: enough ? Math.min(...all.values.map((x) => x.v)) : null, fastS: enough ? weightedQuantile(all.values, 0.1) : null,
    };
  });
}

/** Seconds for any distance from a curve: between the learned distances, and beyond the longest at its pace. */
export function paceFor(curve: readonly PaceCurve[], distanceM: number, which: 'usualS' | 'pushingS'): number | null {
  const pts = curve.flatMap((c) => { const s = c[which]; return s === null ? [] : [{ m: c.miles * M_PER_MI, s }]; });
  const last = pts[pts.length - 1], first = pts[0];
  if (!first || !last || !(distanceM >= 0)) return null;
  if (distanceM >= last.m) return (distanceM / last.m) * last.s;
  if (distanceM <= first.m) return (distanceM / first.m) * first.s;
  const i = pts.findIndex((p) => p.m >= distanceM), a = pts[i - 1]!, b = pts[i]!;
  return a.s + ((b.s - a.s) * (distanceM - a.m)) / (b.m - a.m);
}
