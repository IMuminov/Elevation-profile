// The week's miles cross-check (docs/WEEKS_TRIPS_PLAN.md §4.1, §6.2 section 7): the Trip Logger's miles over the same
// spans the loads' miles are for (each trip's loaded phase and each gap piece of the week), and the dash trip miles of
// the fill-ups in the week (dash → ground). Pure. Found missing by the Part 13 audit: both were always null.
import { WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import { groundMiles } from '../trip/intervals';
import type { GpsOf } from './miles';
import type { GapPiece, Trip } from './types';
import { fillupWeek } from './weekFuel';

const covered = (c: number | null | undefined): boolean => typeof c === 'number' && c >= WORK.miles.minCoverage;

/**
 * GPS miles of the week's trips (loaded phase) and gap pieces, or null unless every one of them is closed and has a track
 * covering at least `WORK.miles.minCoverage` of it: a part sum would read as miles the loads have and the track has not.
 */
export function weekGpsMiles(trips: readonly Trip[], pieces: readonly GapPiece[], gpsOf: GpsOf | null): number | null {
  if (!gpsOf || (!trips.length && !pieces.length)) return null;
  let sum = 0;
  for (const t of trips) {
    if (t.status !== 'closed' || t.miles.gps === null || !covered(t.miles.coverage)) return null;
    sum += t.miles.gps;
  }
  for (const p of pieces) {
    const g = p.endTs > p.startTs ? gpsOf(p.startTs, p.endTs) : { miles: 0, coverage: 1 };
    if (!g || !covered(g.coverage)) return null;
    sum += g.miles;
  }
  return sum;
}

/** Σ of the dash trip miles (as ground miles) of the fill-ups in the week; null without a fill-up or when one has no reading. */
export function weekDashMiles(key: string, fillups: readonly Fillup[]): number | null {
  const mine = fillups.filter((f) => fillupWeek(f) === key);
  if (!mine.length) return null;
  let sum = 0;
  for (const f of mine) {
    const g = groundMiles(f);
    if (g === null) return null;
    sum += g;
  }
  return sum;
}
