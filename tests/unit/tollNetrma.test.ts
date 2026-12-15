import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { facilityParts, MULT, ROWS } from '../../scripts/tolls/ops/netrma.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-netrma.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};

// NETRMA rate cards 2025 and 2027 (owner-saved images, transcribed 2026-12-15)
describe('Toll 49 rate cards', () => {
  it('multi-axle and Pay by Mail cells follow the card multipliers', () => {
    const { rates } = facilityParts();
    expect(rates[2025]!['netrma-prairie-creek-mainline-1']!['*']!.tag).toEqual([252, 504, 756, 1008, 1260, 1260]);
    expect(rates[2025]!['netrma-prairie-creek-mainline-1']!['*']!.mail).toEqual([378, 756, 1134, 1512, 1890, 1890]);
    expect(rates[2027]!['netrma-saline-creek-plaza-mainline-1']!['*']!.mail[3]).toBe(816);
    expect(MULT).toEqual([1, 2, 3, 4, 5, 5]);
  });
  it('mainline gantries charge both directions, ramps their own', () => {
    const { points } = facilityParts();
    expect(points).toHaveLength(ROWS.filter((r) => r[1] === 'main').length * 2 + ROWS.filter((r) => r[1] === 'ramp').length * 2);
    expect(points.filter((p) => p.name.endsWith('Stevenson Mainline')).map((p) => p.bearing)).toEqual([1, 181]);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-netrma.json): Lindale ↔ SH 110 south-east of Tyler, 5-axle dry van. The
// router reaches Toll 49 by County Road 476 and the FM 16 ramp, so the Stevenson gantry north of it is not passed.
describe('Toll 49 (recorded Valhalla truck routes)', () => {
  const sb = [
    ['Toll 49 FM 16 - Ent./Ext. Ramp', 3.08],
    ['Toll 49 Prairie Creek Mainline', 10.08],
    ['Toll 49 SH 31 Plaza Mainline', 6],
    ['Toll 49 Saline Creek Plaza Mainline', 5.16],
    ['Toll 49 SH 110 Plaza Mainline', 4.64],
  ];
  it('Texas tag, 2025 rates: FM 16 ramp and four main-lane gantries, $28.96 each way', () => {
    expect(priced('toll49-sb', { transponder: 'txtag' })).toEqual(sb);
    expect(priced('toll49-nb', { transponder: 'txtag' })).toEqual([...sb].reverse());
  });
  it('E-ZPass is not read in Texas: Pay by Mail (1.5 ×); 2027 card from Jan 1', () => {
    expect(priced('toll49-sb')[1]).toEqual(['Toll 49 Prairie Creek Mainline', 15.12]);
    expect(priced('toll49-sb', { transponder: 'txtag', departure: Date.parse('2027-01-05T10:00:00-06:00') })[1]).toEqual(['Toll 49 Prairie Creek Mainline', 10.64]);
  });
});
