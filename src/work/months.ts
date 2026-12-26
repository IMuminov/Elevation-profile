// The months of the work model (docs/WEEKS_TRIPS_PLAN.md §6.5 Month): the money months of `money/months.ts`, plus
// each month's trips, loaded and empty miles, MPG, between-loads cost and net per hour. A week across two months is
// split by days; its trips count in the month that holds its Thursday. Pure.
import { WORK } from '../config';
import { daysByMonth, groupMonths, type MonthTotals } from '../money/months';
import { addDays } from './clock';
import type { Week } from './types';

export interface WorkMonth extends MonthTotals {
  trips: number; loadedMiles: number; emptyMiles: number | null; mpg: number | null; betweenUsd: number | null; netPerHour: number | null;
}

export function workMonths(weeks: readonly Week[]): WorkMonth[] {
  const money = groupMonths(weeks.map((w) => ({ monday: w.key, grossUsd: w.money.grossUsd, netUsd: w.money.netUsd, loads: w.trips.length })));
  type Acc = { trips: number; loaded: number; empty: number | null; miles: number; gal: number; between: number | null; net: number; hours: number; anyNet: boolean };
  const acc = new Map<string, Acc>();
  const at = (k: string): Acc => { let a = acc.get(k); if (!a) acc.set(k, (a = { trips: 0, loaded: 0, empty: 0, miles: 0, gal: 0, between: 0, net: 0, hours: 0, anyNet: false })); return a; };
  for (const w of weeks) {
    at(addDays(w.key, 3).slice(0, 7)).trips += w.trips.length;
    // the week's hours: 168, or the hours so far in the current week (the basis of its per-hour rate)
    const weekHours = w.rates.netPerHour168 !== null && w.money.netUsd !== null && w.rates.netPerHour168 !== 0 ? w.money.netUsd / w.rates.netPerHour168 : WORK.hoursPerWeek;
    for (const { month, days } of daysByMonth(w.key)) {
      const s = days / 7;
      const a = at(month);
      a.loaded += w.miles.loaded * s;
      a.empty = a.empty === null || w.miles.empty === null ? null : a.empty + w.miles.empty * s;
      // MPG over what was driven: a booked load has miles and no fuel yet, one under way all its miles and part of its fuel
      const open = w.trips.filter((t) => t.status !== 'closed');
      const miles = w.miles.total === null ? null : w.miles.total - open.reduce((n, t) => n + (t.miles.loaded?.v ?? 0), 0);
      const gal = w.fuel.burnedGal === null ? null : w.fuel.burnedGal - open.reduce((n, t) => n + (t.status === 'booked' ? 0 : t.fuel.gal ?? 0), 0);
      if (miles !== null && gal !== null && miles > 0 && gal > 0) { a.miles += miles * s; a.gal += gal * s; }
      a.between = a.between === null || (w.between.costUsd === null && w.between.pieces.length) ? null : a.between + (w.between.costUsd ?? 0) * s;
      if (w.money.netUsd !== null) { a.net += w.money.netUsd * s; a.hours += weekHours * s; a.anyNet = true; }
    }
  }
  return money.map((m) => {
    const a = acc.get(m.key) ?? at(m.key);
    return {
      ...m, trips: a.trips, loadedMiles: a.loaded, emptyMiles: a.empty, mpg: a.gal > 0 ? a.miles / a.gal : null,
      betweenUsd: a.between, netPerHour: a.anyNet && a.hours > 0 ? a.net / a.hours : null,
    };
  });
}
