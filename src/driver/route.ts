// A route split the way speeds were learned, the usual moving time over it, and the stops a pushed load needs for that
// much driving. Shared by the lateness parts and the predictions. Pure.
import { DRIVER } from '../config';
import type { LngLat } from '../types';
import type { TerrainProfile } from '../work/terrainOf';
import { splitRoute, type ContextInput } from './context';
import { gradeAt, gradeGroup } from './rowSpeed';
import { weightedQuantile, weightOfAge } from './stats';
import type { Habits, Row, SpeedStats } from './types';

export interface RouteSplit {
  facilityM: number; urbanM: number; openM: number;
  /** The open road by grade group; what it does not cover is timed as plain open road. */ gradeM: number[] | null;
}

export const routeLength = (r: RouteSplit): number => r.facilityM + r.urbanM + r.openM;

/** The path a past load drove. */
export function drivenRoute(row: Pick<Row, 'speed'>): RouteSplit {
  const s = row.speed;
  return { facilityM: s.context.facility.distanceM, urbanM: s.context.urban.distanceM, openM: s.context.open.distanceM, gradeM: s.grade?.map((g) => g.distanceM) ?? null };
}

/** A planned route line (and its elevation profile, when there is one). */
export function plannedRoute(coords: readonly LngLat[], profile: TerrainProfile | null, context: ContextInput): RouteSplit {
  const by = splitRoute(coords, context);
  const out: RouteSplit = { facilityM: by.facility, urbanM: by.urban, openM: by.open, gradeM: null };
  const length = profile?.d[profile.d.length - 1] ?? 0;
  if (!profile || !(length > 0) || !(by.open > 0)) return out;
  const m = Array.from({ length: DRIVER.gradeEdgesPct.length + 1 }, () => 0);
  const n = Math.ceil(length / DRIVER.splitStepM);
  for (let k = 0; k < n; k++) {
    const g = gradeAt(profile, ((k + 0.5) * length) / n);
    if (g !== null) m[gradeGroup(g)]! += 1;
  }
  const total = m.reduce((a, x) => a + x, 0);
  if (total > 0) out.gradeM = m.map((x) => (by.open * x) / total);
  return out;
}

/** Seconds of driving at the learned speeds; null while a needed speed is not learned. */
export function usualMovingS(route: RouteSplit, speed: SpeedStats, heavy: boolean | null): number | null {
  const all = speed.moving.value;
  let total = 0;
  const time = (m: number, v: number | null): boolean => {
    if (!(m > 0)) return true;
    if (v === null || !(v > 0)) return false;
    total += m / v;
    return true;
  };
  const open = speed.context.open.value ?? all;
  let rest = route.openM, ok = time(route.facilityM, speed.context.facility.value ?? all) && time(route.urbanM, speed.context.urban.value ?? all);
  route.gradeM?.forEach((m, i) => {
    const g = speed.grade[i], own = heavy === null ? null : heavy ? g?.heavy : g?.light;
    const used = Math.min(m, Math.max(0, rest));
    rest -= used;
    ok = time(used, own?.value ?? g?.all.value ?? open) && ok;
  });
  return time(Math.max(0, rest), open) && ok ? total : null;
}

/** Truck-stop seconds per driving hour of a pushed load: learned, or the quarter-lowest of all loads meanwhile. */
export function pushedStopRate(habits: Habits, rows: readonly Row[], now: number): { perHourS: number; estimated: boolean } | null {
  const learned = habits.stops.pushedStopSPerDrivingHour.value;
  if (learned !== null) return { perHourS: learned, estimated: false };
  const xs = rows.filter((r) => r.kind === 'trip' && r.drivingS > 0).map((r) => ({
    w: weightOfAge(r.endTs, now),
    v: r.stops.filter((s) => (s.place === 'truckStop' || s.place === 'fuel') && s.startTs >= r.legStartTs && s.endTs <= r.legEndTs)
      .reduce((a, s) => a + (s.endTs - s.startTs) / 1000, 0) / (r.drivingS / 3600),
  }));
  const v = xs.length >= DRIVER.minLoads ? weightedQuantile(xs, 0.25) : null;
  return v === null ? null : { perHourS: v, estimated: true };
}

export interface RoadStops { quickS: number; truckS: number; restCount: number; restS: number }
export const stopsTotalS = (s: RoadStops): number => s.quickS + s.truckS + s.restS;

/**
 * The stops a pushed load makes over `movingS` of driving. Null: longer than any drive without a long rest on record,
 * while long rests are not learned yet.
 */
export function roadStops(movingS: number, habits: Habits, rate: { perHourS: number } | null, sinceRestS = 0): RoadStops | null {
  const hours = movingS / 3600;
  const { quickPerDrivingHour: q, quickLengthS: len } = habits.stops;
  const { driveBeforeS, lengthS, longestRestFreeS } = habits.rests;
  let restCount = 0;
  if (driveBeforeS !== null && driveBeforeS > 0 && lengthS !== null) restCount = Math.max(0, Math.ceil((sinceRestS + movingS) / driveBeforeS) - 1);
  else if (sinceRestS + movingS > longestRestFreeS) return null;
  return { quickS: hours * (q.value ?? 0) * (len.value ?? 0), truckS: hours * (rate?.perHourS ?? 0), restCount, restS: restCount * (lengthS ?? 0) };
}
