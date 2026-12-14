import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import { quote } from '../../src/tolls/tariff';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Route checks for the NY Thruway (Part T1-A) on recorded Valhalla truck routes (2026-12-14). Expected amounts are the
// official Thruway toll calculator's 5H totals for the same trips (tollcalculator.thruway.ny.gov, 2026-12-14).
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-14T10:00:00-05:00') };

function routes(name: string): Route[] {
  const d = JSON.parse(readFileSync(`tests/fixtures/${name}`, 'utf8')) as { trip: TruckTrip; alternates?: Array<{ trip: TruckTrip }> };
  return [d.trip, ...(d.alternates ?? []).map((a) => a.trip)].map(parseTrip);
}
const match = (r: Route, o: TollOptions = base) =>
  matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
const summary = (r: Route, o?: TollOptions) =>
  match(r, o).charges.map((c) => [c.kind, c.facility?.id ?? null, c.entry?.id ?? c.point?.id ?? null, c.exit?.id ?? null, c.quote?.amount ?? null]);

describe('Albany → Buffalo on the Thruway (recorded Valhalla truck route)', () => {
  const [r] = routes('valhalla-albany-buffalo.json');

  it('one ticket from exit 23 to exit 53, priced like the official calculator', () => {
    // calculator 23 → 53, class 5H: non-NY E-ZPass / Tolls by Mail $116.20, NY E-ZPass $66.38
    expect(summary(r!)).toEqual([['ticket', 'ny-thruway', '23', '53', 116.2]]);
    expect(match(r!)).toMatchObject({ known: 116.2, complete: true });
  });

  it('NY-issued E-ZPass pays the NY E-ZPass rate at any hour', () => {
    for (const hour of ['03:00', '08:00', '17:30']) {
      const res = match(r!, { ...base, agency: 'NY', departure: Date.parse(`2026-12-14T${hour}:00-05:00`) });
      expect(res.known).toBe(66.38);
      expect(res.charges[0]!.quote!.payLabel).toBe('NY E-ZPass');
    }
  });

  it('Tolls by Mail pays the non-NY rate', () => {
    expect(match(r!, { ...base, payment: 'plate', agency: 'NY' }).known).toBe(116.2);
  });
});

describe('Bronx → Syracuse via Harriman and NY 17 (recorded Valhalla truck routes)', () => {
  const rs = routes('valhalla-bronx-syracuse.json');

  it('Yonkers gantry northbound, Spring Valley, Harriman ramp toll at exit 16', () => {
    // calculator NYC line → 16, class 5H non-NY: Yonkers $7.42 + Spring Valley $24.82 + Harriman $7.42
    const s = summary(rs[0]!);
    expect(s.slice(0, 3)).toEqual([
      ['ticket', 'ny-thruway', '1', '16', 7.42],
      ['point', 'ny-thruway-yonkers', 'yonkers-n', null, 7.42],
      ['point', 'ny-thruway-spring-valley', 'spring-valley-n', null, 24.82],
    ]);
    // the router flags the whole NY 17 maneuver after the exit-16 ramp as tolled: beyond the ramp it is "No charge"
    expect(s.slice(3)).toEqual([['no-charge', null, null, null, null]]);
    const m = match(rs[0]!);
    expect(m.charges[3]!.note).toMatch(/exit 16 ramp/);
    expect(m.charges[3]!.to - m.charges[3]!.from).toBeGreaterThan(200_000);
    expect(m.complete).toBe(true);
    expect(m.known).toBeCloseTo(39.66, 2);
  });

  it('leaving at exit 15 for I-287: no mainline fare, only the Yonkers gantry', () => {
    const s = summary(rs[2]!);
    expect(s.slice(0, 2)).toEqual([
      ['ticket', 'ny-thruway', '1', '15', 0],
      ['point', 'ny-thruway-yonkers', 'yonkers-n', null, 7.42],
    ]);
  });

  it('the Mario Cuomo Bridge is not charged northbound', () => {
    for (const r of rs) expect(match(r).charges.some((c) => c.facility?.id === 'ny-mario-cuomo-bridge')).toBe(false);
  });
});

describe('Mario Cuomo Bridge and Spring Valley: NY E-ZPass incentive pricing (official 2026 charts, class 5H)', () => {
  const f = (id: string) => facilities.find((x) => x.id === id)!;
  const at = (iso: string, o: Partial<TollOptions> = {}) => ({ ...base, ...o, departure: Date.parse(iso) });
  const price = (id: string, point: string, iso: string, o: Partial<TollOptions> = {}) => {
    const q = quote(f(id), point, '*', at(iso, o), Date.parse(iso));
    return [q.amount, q.payLabel];
  };

  it('Mario Cuomo Bridge: NY E-ZPass by weekday time of entry, everyone else one rate', () => {
    const ny = { agency: 'NY' };
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T05:00:00-05:00', ny)).toEqual([35.16, 'NY E-ZPass off-peak']);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T06:15:00-05:00', ny)).toEqual([43.95, 'NY E-ZPass shoulder (06:15–06:30)']);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T06:50:00-05:00', ny)[0]).toBe(61.53);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T08:59:00-05:00', ny)).toEqual([70.32, 'NY E-ZPass peak']);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T09:40:00-05:00', ny)[0]).toBe(43.95);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T09:45:00-05:00', ny)[0]).toBe(35.16);
    // weekends: the midnight (off-peak) rate all day
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-19T08:00:00-05:00', ny)).toEqual([35.16, 'NY E-ZPass off-peak']);
    // non-NY E-ZPass and Tolls by Mail: $123.06 at all times
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T05:00:00-05:00')).toEqual([123.06, 'E-ZPass (non-NY)']);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2026-12-15T08:00:00-05:00', { payment: 'plate', agency: 'NY' })).toEqual([123.06, 'Tolls by Mail']);
  });

  it('2027: peak and off-peak published; the shoulder steps estimated from the 2026 chart', () => {
    const ny = { agency: 'NY' };
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2027-02-02T08:00:00-05:00', ny)[0]).toBe(75.17);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2027-02-02T12:00:00-05:00', ny)[0]).toBe(37.59);
    // 2026 6:15 step is 1/4 of the way from off-peak to peak: 37.59 + (75.17 − 37.59) / 4 = 46.99 (≈, estimated)
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2027-02-02T06:20:00-05:00', ny)[0]).toBe(46.99);
    expect(price('ny-mario-cuomo-bridge', 'gmmcb-s', '2027-02-02T06:20:00-05:00')[0]).toBe(131.55);
  });

  it('Spring Valley: NY E-ZPass peak 16:00–18:00 with shoulders, non-NY $24.82', () => {
    const ny = { agency: 'NY' };
    expect(price('ny-thruway-spring-valley', 'spring-valley-n', '2026-12-15T10:00:00-05:00', ny)[0]).toBe(7.09);
    expect(price('ny-thruway-spring-valley', 'spring-valley-n', '2026-12-15T15:20:00-05:00', ny)[0]).toBe(8.85);
    expect(price('ny-thruway-spring-valley', 'spring-valley-n', '2026-12-15T17:00:00-05:00', ny)[0]).toBe(14.18);
    expect(price('ny-thruway-spring-valley', 'spring-valley-n', '2026-12-15T18:44:00-05:00', ny)[0]).toBe(8.85);
    expect(price('ny-thruway-spring-valley', 'spring-valley-n', '2026-12-15T17:00:00-05:00')[0]).toBe(24.82);
  });
});
