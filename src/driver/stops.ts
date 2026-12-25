// The stops on the road: quick stops per driving hour, and the truck-stop time of a pushed load. Pure.
import { DRIVER } from '../config';
import { isPushing } from './bands';
import { habit, weightOfAge } from './stats';
import type { Habit, PlacedStop, Row, StopHabits } from './types';

const onLeg = (r: Row, s: PlacedStop): boolean => s.startTs >= r.legStartTs && s.endTs <= r.legEndTs;
const secs = (s: { startTs: number; endTs: number }): number => (s.endTs - s.startTs) / 1000;

/** A rate over all the rows: Σ w·amount ÷ Σ w·driving hours. */
function rate(rows: readonly Row[], now: number, amount: (r: Row) => number): Habit {
  const used = rows.filter((r) => r.drivingS > 0);
  if (used.length < DRIVER.minLoads) return { value: null, average: null, loads: used.length };
  const w = used.map((r) => weightOfAge(r.endTs, now));
  const hours = used.reduce((a, r, i) => a + (w[i]! * r.drivingS) / 3600, 0);
  const value = used.reduce((a, r, i) => a + w[i]! * amount(r), 0) / hours;
  return { value, average: value, loads: used.length };
}

export function learnStops(rows: readonly Row[], now: number): StopHabits {
  const trips = rows.filter((r) => r.kind === 'trip');
  const fine = trips.filter((r) => r.fine);
  const each = (xs: readonly Row[], values: (r: Row) => number[]): Habit =>
    habit(xs.flatMap((r) => values(r).map((v) => ({ id: r.id, v, w: weightOfAge(r.endTs, now) }))));
  return {
    quickPerDrivingHour: rate(fine, now, (r) => r.quickStops.length),
    quickLengthS: each(fine, (r) => r.quickStops.map((q) => q.lengthS)),
    pushedStopSPerDrivingHour: rate(trips.filter((r) => isPushing(r.band)), now,
      (r) => r.stops.filter((s) => onLeg(r, s) && (s.place === 'truckStop' || s.place === 'fuel')).reduce((a, s) => a + secs(s), 0)),
    fuelStopS: each(rows, (r) => r.stops.filter((s) => s.place === 'fuel').map(secs)),
  };
}
