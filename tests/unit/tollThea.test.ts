import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byAxles, parseRates } from '../../scripts/tolls/ops/thea.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-thea.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null, c.quote?.status ?? null]);

// THEA toll map page excerpt (read 2026-12-15)
describe('THEA toll rate table', () => {
  const page =
    '<p>Toll Rates (2-axle vehicles)</p><h4>New Rates Effective July 1st, 2026</h4><table><tr><th>Toll Rates</th><th>SunPass</th><th>Toll-by-Plate*</th></tr>' +
    '<tr><td>East Main Plaza (78th Street)</td><td>$2.18</td><td>$2.54</td></tr><tr><td>22nd Street</td><td>$0.75</td><td>$1.11</td></tr></table><h3>Trip Rates Using the I-4 Connector</h3>';
  it('reads the date and each toll site (labels starting with a digit too)', () => {
    expect(parseRates(page)).toEqual({
      effective: '2026-07-01',
      rows: [
        { label: 'East Main Plaza (78th Street)', sunpass: 218, plate: 254 },
        { label: '22nd Street', sunpass: 75, plate: 111 },
      ],
    });
    expect(() => parseRates(page.replace('New Rates Effective', ''))).toThrow(/Effective/);
  });
  it('N axles pay (N − 1) × the 2-axle rate (FY2025 table: East mainline $2.08 → 5 axles $8.32)', () => {
    expect(byAxles(208)).toEqual([208, 416, 624, 832, 1040, 1248]);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-thea.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
describe('THEA Selmon Expressway (recorded Valhalla truck routes)', () => {
  it('end to end: 2 axles at the printed rates; 5 axles = 4 × those, marked as estimates', () => {
    expect(priced('selmon-wb', { axles: 2 })).toEqual([
      ['East Main Plaza (78th Street)', 2.18, 'verified'],
      ['West Main Plaza (Hyde Park)', 1.44, 'verified'],
      ['Selmon West Extension', 1.07, 'verified'],
    ]);
    expect(priced('selmon-eb')).toEqual([
      ['West Main Plaza (Hyde Park)', 5.76, 'estimated'],
      ['East Main Plaza (78th Street)', 8.72, 'estimated'],
    ]);
  });
  it('the Reversible Express Lanes gantry in the median is not charged to the local lanes beside it', () => {
    for (const k of ['selmon-eb', 'selmon-wb']) expect(priced(k).map((c) => c[0])).not.toContain('Reversible Express Lanes (REL)');
  });
  it('ramp gantries in their direction: 22nd St off eastbound, 50th St on westbound', () => {
    expect(priced('selmon-22nd-eb', { axles: 2 })).toEqual([
      ['West Main Plaza (Hyde Park)', 1.44, 'verified'],
      ['22nd Street', 0.75, 'verified'],
    ]);
    expect(priced('selmon-50th-wb', { axles: 2, payment: 'plate' })).toEqual([
      ['50th Street', 1.43, 'verified'],
      ['West Main Plaza (Hyde Park)', 1.8, 'verified'],
    ]);
  });
});
