// The rates of a trip and of a week (docs/WEEKS_TRIPS_PLAN.md §4.8). A rate is null when its numerator or its divisor
// is (I6). Pure.
import { WORK } from '../config';
import type { TripMoney, Week } from './types';

const per = (a: number | null, b: number | null): number | null => (a !== null && b !== null && b > 0 ? a / b : null);

/** Gross, earned and net per loaded mile; net per hour of the trip and per driving (moving) hour. */
export function tripRates(m: Pick<TripMoney, 'grossUsd' | 'earnedUsd' | 'netUsd'>, loadedMiles: number | null, hours: number | null, movingS: number | null): TripMoney['rates'] {
  return {
    grossPerLoadedMile: per(m.grossUsd, loadedMiles), earnedPerLoadedMile: per(m.earnedUsd, loadedMiles), netPerLoadedMile: per(m.netUsd, loadedMiles),
    netPerHour: per(m.netUsd, hours), netPerDrivingHour: per(m.netUsd, movingS === null ? null : movingS / 3600),
  };
}

export interface WeekRateIn {
  netUsd: number | null; grossUsd: number; loadedMiles: number; emptyMiles: number | null;
  /** The current week: hours since Monday 00:00 and days counted (the rates are "so far"); null for a whole week. */
  soFar: { hours: number; days: number } | null;
  /** Σ of the trips' hours that lie inside the week. */ hoursOnLoads: number;
}

/** Per hour (168 h), per day, per mile (all miles), gross per loaded mile, cost per mile, empty share, hours on loads. */
export function weekRates(w: WeekRateIn): Week['rates'] {
  const total = w.emptyMiles === null ? null : w.loadedMiles + w.emptyMiles;
  return {
    netPerHour168: per(w.netUsd, w.soFar ? w.soFar.hours : WORK.hoursPerWeek),
    netPerDay: per(w.netUsd, w.soFar ? w.soFar.days : 7),
    netPerMile: per(w.netUsd, total),
    grossPerLoadedMile: per(w.grossUsd, w.loadedMiles),
    costPerMile: w.netUsd === null ? null : per(w.grossUsd - w.netUsd, total),
    emptyShare: w.emptyMiles === null ? null : per(w.emptyMiles, total),
    hoursOnLoads: w.hoursOnLoads / WORK.hoursPerWeek,
  };
}

/** The rates a week is compared with: the mean over the weeks before it that have each one (at most `WORK.ui.compareWeeks`). */
export function compareOf(before: readonly Pick<Week, 'rates'>[]): Week['compare'] {
  const ws = before.slice(0, WORK.ui.compareWeeks);
  if (!ws.length) return null;
  const mean = (f: (r: Week['rates']) => number | null): number | null => {
    const v = ws.map((w) => f(w.rates)).filter((x): x is number => x !== null);
    return v.length ? v.reduce((t, x) => t + x, 0) / v.length : null;
  };
  return { weeks: ws.length, netPerHour168: mean((r) => r.netPerHour168), netPerMile: mean((r) => r.netPerMile), grossPerLoadedMile: mean((r) => r.grossPerLoadedMile) };
}
