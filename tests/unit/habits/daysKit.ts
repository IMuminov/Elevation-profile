// Made-up driving days (tests only): five weeks of the Trip Logger from a small table. Nothing here is a real trip.
import type { DayFacts } from '../../../src/work/dayFacts';
import { buildFacts, lngFor, type Leg } from '../work/factsKit';

const LAT = 35.2;
export const HOME = -101.8;
/** One day: date, start (UTC hour), then hours driving and stopped in turn, ending with driving. Every day goes out east and back west. */
export type Row = [date: string, startH: number, ...legs: number[]];

export function daysFrom(rows: readonly Row[], opts: { mph?: number; zone?: string } = {}): DayFacts[] {
  const iso = (ms: number): string => new Date(ms).toISOString(), legs: Leg[] = [], mph = opts.mph ?? 70;
  const at = (r: Row): number => Date.parse(`${r[0]}T00:00:00Z`) + r[1] * 3_600_000;
  const start = at(rows[0]!);
  let t = start, lng = HOME, dir = 1;
  rows.forEach((r, i) => {
    if (i) { legs.push({ stand: true, until: iso(at(r)), engine: [['off', iso(at(r))]] }); t = at(r); }
    r.slice(2).forEach((x, k) => {
      const hours = x as number;
      t += hours * 3_600_000;
      if (k % 2) legs.push({ stand: true, until: iso(t) });
      else { lng += dir * lngFor(mph * hours, LAT); legs.push({ drive: lng, until: iso(t) }); }
    });
    dir = -dir;
  });
  const end = t + 12 * 3_600_000;
  legs.push({ stand: true, until: iso(end), engine: [['off', iso(end)]] });
  return buildFacts({ start: iso(start), lng: HOME, lat: LAT, zones: [[iso(start), opts.zone ?? 'America/Chicago']], legs });
}

/** Four weeks to Sat, Dec 19, 2026 (Central time): the drives get longer and the starts earlier; held 2 h 20 on Dec 15. */
export const FOUR_WEEKS: Row[] = [
  ['2026-11-23', 13, 2.3, .5, 2.4, .5, 1.6], ['2026-11-24', 13, 2.4, .5, 2.5, .5, 1.8], ['2026-11-25', 12.9, 2.5, .5, 2.4, .5, 1.7], ['2026-11-28', 13.1, 2.2, .5, 2.6, .5, 1.9],
  ['2026-11-30', 13, 2.4, .5, 2.5, .5, 1.8], ['2026-12-01', 12.9, 2.3, .5, 2.6, .5, 1.9], ['2026-12-02', 13, 2.5, .5, 2.4, .5, 1.8], ['2026-12-04', 13, 2.4, .5, 2.5, .5, 1.6],
  ['2026-12-07', 12.2, 2.9, .5, 2.8, .5, 2.2], ['2026-12-08', 12.1, 3.0, .5, 2.8, .5, 2.1], ['2026-12-09', 12, 2.8, .5, 3.0, .5, 2.3], ['2026-12-11', 12.2, 2.7, .5, 2.9, .6, 1.9],
  ['2026-12-14', 12, 2.75, .42, 2.8, .58, 2.0], ['2026-12-15', 12.4, 2.9, 2.34, 2.7, .5, 1.4], ['2026-12-16', 12.2, 2.8, .55, 3.1, .42, 2.2], ['2026-12-17', 12, 3.6, .6, 2.4, .5, 2.3], ['2026-12-19', 11.8, 3.0, .42, 3.2, .42, 2.1],
];
