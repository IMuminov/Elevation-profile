import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRates } from '../../scripts/tolls/ops/chicago-skyway.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Chicago Skyway (Part T1-B). Rates: chicagoskyway.org/toll-information, read 2026-12-14.
const table = (rows: Array<[string, string, string]>) =>
  `<table><tr><th># OF AXLES</th><th>PEAK TIMES 4am - 8pm</th><th>OFF-PEAK TIMES 8pm - 4am</th></tr>${rows.map(([a, p, o]) => `<tr><td>${a}</td><td>${p}</td><td>${o}</td></tr>`).join('')}</table>`;
const PAGE = `<h2>Toll Rates</h2>${table([['2', '$8.10', '$8.10'], ['3', '$28.40', '$20.30'], ['4', '$37.80', '$27.00'], ['5', '$47.20', '$33.80'], ['6', '$56.70', '$40.50'], ['7 or more', '$66.10', '$47.20']])}
<p>Effective January 1, 2027, the following rates will apply:</p>${table([['2', '$8.50', '$8.50'], ['3', '$29.70', '$21.20'], ['4', '$39.60', '$28.30'], ['5', '$49.50', '$35.40'], ['6', '$59.40', '$42.40'], ['7 or more', '$69.30', '$49.50']])}`;

describe('Skyway rate page parser', () => {
  it('reads the current table and the one effective 2027-01-01', () => {
    const t = parseRates(PAGE) as { current: Record<number, number[]>; next: Record<number, number[]> };
    expect(t.current[5]).toEqual([4720, 3380]);
    expect(t.current[7]).toEqual([6610, 4720]);
    expect(t.next[5]).toEqual([4950, 3540]);
  });
  it('fails loudly when the 2027 table or a row is missing', () => {
    expect(() => parseRates('<table></table>')).toThrow(/2027/);
    expect(() => parseRates(`${table([['2', '$8.10', '$8.10']])} Effective January 1, 2027 ${table([['2', '$8.50', '$8.50']])}`)).toThrow(/no 3-axle row/);
  });
});

const facilities = allFacilities();
const at = (iso: string): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse(iso) });
const d = JSON.parse(readFileSync('tests/fixtures/valhalla-skyway.json', 'utf8')) as { trip: TruckTrip; alternates: Array<{ trip: TruckTrip }> };
// recorded 2026-12-14: first = eastbound over the Skyway (start heading 135°), second = westbound from Indiana to the Dan Ryan
const [east, west] = [d.trip, d.alternates[0]!.trip].map(parseTrip) as [Route, Route];
const match = (r: Route, o: TollOptions) => matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
const skyway = (m: ReturnType<typeof match>) => m.charges.filter((c) => c.facility?.id === 'chicago-skyway');

describe('Chicago Skyway (recorded Valhalla truck routes)', () => {
  it('is charged in both directions, peak rate by day', () => {
    for (const r of [east, west]) {
      const c = skyway(match(r, at('2026-12-14T10:00:00-06:00')));
      expect(c.map((x) => [x.kind, x.quote?.amount])).toEqual([['point', 47.2]]);
    }
  });
  it('off-peak at night, and the 2027 table from 2027-01-01', () => {
    expect(skyway(match(east, at('2026-12-14T22:00:00-06:00')))[0]!.quote?.amount).toBe(33.8);
    expect(skyway(match(west, at('2027-02-02T10:00:00-06:00')))[0]!.quote?.amount).toBe(49.5);
    expect(skyway(match(west, at('2027-02-02T05:00:00-06:00')))[0]!.quote?.amount).toBe(49.5);
    expect(skyway(match(west, at('2027-02-02T21:00:00-06:00')))[0]!.quote?.amount).toBe(35.4);
  });
  it('cash and plate pay the posted rate', () => {
    expect(skyway(match(east, { ...at('2026-12-14T10:00:00-06:00'), payment: 'cash' }))[0]!.quote?.amount).toBe(47.2);
  });
});
