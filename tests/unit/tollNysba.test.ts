import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRates, ratesFor } from '../../scripts/tolls/ops/nysba.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// NY State Bridge Authority (Part T1-A). Rates: nysba.ny.gov/toll-rates-commercial-vehicles, read 2026-12-14.
const row = (label: string, a: string, b: string) => `<tr><td><p> ${label} </p></td><td><p> &#36;${a} </p></td><td><p> &#36;${b} </p></td></tr>`;
const PAGE = `<table>${row('2 axles', '6.10', '8.00')}${row('3 axles', '9.15', '12.00')}${row('4 axles', '12.20', '16.00')}${row('5 axles', '15.25', '20.00')}${row('6 axles', '18.30', '24.00')}
${row('Extra axle(w/classes 2-6)', '3.05', '4.00')}</table>
<script>var obj = JSON.parse('{"inner":"<table><tr><td>5 axles</td><td>$12.25</td><td>$15.00</td></tr></table>"}');</script>`;

describe('NYSBA rate page parser', () => {
  it('reads the visible table and ignores the old copy embedded in a script', () => {
    const t = parseRates(PAGE);
    expect((t.axleRows as Record<number, number[]>)[5]).toEqual([1525, 2000]);
    expect(ratesFor(t, 0)).toEqual([610, 915, 1220, 1525, 1830, 2135]);
    expect(ratesFor(t, 1)).toEqual([800, 1200, 1600, 2000, 2400, 2800]);
  });
  it('fails loudly when a row is missing', () => {
    expect(() => parseRates('<table></table>')).toThrow(/no 2-axle row/);
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-14T10:00:00-05:00') };
const d = JSON.parse(readFileSync('tests/fixtures/valhalla-newburgh-beacon.json', 'utf8')) as { trip: TruckTrip; alternates: Array<{ trip: TruckTrip }> };
// recorded 2026-12-14: first = Newburgh → Beacon (eastbound), second = Beacon → Newburgh (westbound), both over I-84
const [east, west] = [d.trip, d.alternates[0]!.trip].map(parseTrip) as [Route, Route];
const match = (r: Route, o: TollOptions = base) => matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });

describe('Newburgh-Beacon Bridge (recorded Valhalla truck routes)', () => {
  it('eastbound pays the 5-axle E-ZPass toll, any issuer', () => {
    const m = match(east);
    expect(m.charges.map((c) => [c.kind, c.facility?.id, c.quote?.amount])).toEqual([['point', 'nysba-newburgh-beacon', 15.25]]);
    expect(m).toMatchObject({ known: 15.25, complete: true });
    expect(match(east, { ...base, agency: 'NY' }).known).toBe(15.25);
  });
  it('Tolls by Mail pays the mail rate (cashless)', () => {
    expect(match(east, { ...base, payment: 'plate' }).known).toBe(20);
    expect(match(east, { ...base, payment: 'cash' }).known).toBe(20);
  });
  it('westbound is not charged', () => {
    const m = match(west);
    expect(m.known).toBe(0);
    expect(m.charges.every((c) => c.kind === 'no-charge')).toBe(true);
  });
});
