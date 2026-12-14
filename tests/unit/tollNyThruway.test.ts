import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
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

  it('Yonkers gantry northbound, Harriman ramp toll at exit 16, Spring Valley on record but not yet priced', () => {
    // calculator NYC line → 16, class 5H non-NY: Yonkers $7.42 + Spring Valley $24.82 + Harriman $7.42
    const s = summary(rs[0]!);
    expect(s.slice(0, 3)).toEqual([
      ['ticket', 'ny-thruway', '1', '16', 7.42],
      ['point', 'ny-thruway-yonkers', 'yonkers-n', null, 7.42],
      ['point', 'ny-thruway-spring-valley', 'spring-valley-n', null, null],
    ]);
    // the router flags the whole NY 17 maneuver after the exit-16 ramp as tolled: left unidentified, never $0
    expect(s.slice(3).every(([kind]) => kind === 'unidentified')).toBe(true);
    expect(match(rs[0]!).complete).toBe(false);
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
