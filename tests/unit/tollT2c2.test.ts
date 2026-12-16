import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSummary as parseLee } from '../../scripts/tolls/ops/lee-county.mjs';
import { parseSummary as parseMidBay } from '../../scripts/tolls/ops/mid-bay.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// The owner's summary of mid-bay.com and leegov.com/tolls/cost (checked 2026-12-15), as pdftotext prints it.
const MID_BAY = `    Mid-Bay Bridge toll plaza                             Cash                       SunPass                 SunPass Frequent
    2 axles                                               $4.00                      $3.00                   $2.00
    3 axles                                               $8.00                      $8.00                   $8.00
    Each additional axle                                  $4.00                      $4.00                   $4.00
    5 axles                                               $16.00                     $16.00                  $16.00

    Spence Parkway gantry                                 Toll-By-Plate              SunPass                 SunPass Frequent
    2 axles                                               $2.00                      $1.50                   $1.00
    3 axles                                               $4.00                      $4.00                   $4.00
    Each additional axle                                  $2.00                      $2.00                   $2.00
    5 axles                                               $8.00                      $8.00                   $8.00
 Bridge + Parkway together (one way): $24.00 for 5 axles.`;
const LEE = ` 2. Lee County toll bridges (Fort Myers / Cape Coral / Sanibel, FL)
    Axles                                        Midpoint & Cape Coral                         Sanibel
    2                                            $2.00                                         $6.00
    3                                            $4.00                                         $9.00
    4                                            $6.00                                         $12.00
    5                                            $8.00                                         $15.00
    Each additional axle                         +$2.00                                        +$3.00
 • Pay-by-plate adds a $3 administrative fee per toll; transponder/prepaid accounts do not.`;

describe('T2-C2 owner summaries', () => {
  it('Mid-Bay: bridge and parkway rows in cents', () => {
    expect(parseMidBay(MID_BAY)).toEqual({ bridge: { cash: [400, 800, 400], tag: [300, 800, 400] }, spence: { plate: [200, 400, 200], tag: [150, 400, 200] } });
  });
  it('Mid-Bay: a 5-axle row that is not 3 axles + 2 additional fails the build', () => {
    expect(() => parseMidBay(MID_BAY.replace('$16.00                     $16.00', '$16.00                     $20.00'))).toThrow(/5 axles/);
  });
  it('Lee County: Midpoint & Cape Coral and Sanibel rows in cents', () => {
    expect(parseLee(LEE)).toEqual({ midpoint: [200, 400, 200], sanibel: [600, 900, 300] });
  });
  it('Lee County: a row that breaks the additional-axle rule fails the build', () => {
    expect(() => parseLee(LEE.replace('$15.00', '$16.00'))).toThrow(/do not follow/);
  });
});

// Recorded 2026-12-16 (tests/fixtures/valhalla-t2c2.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'sunpass', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2c2.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const run = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o: Partial<TollOptions> = {}) => run(k, o).charges.map((c) => [c.point?.name ?? null, c.quote?.amount ?? null]);

const kinds = (k: string, o: Partial<TollOptions> = {}) => run(k, o).charges.map((c) => c.kind);

describe('T2-C2 recorded Valhalla truck routes (5 axles)', () => {
  it('Spence Parkway: $8.00 on SunPass in both directions (the router will not cross the Mid-Bay Bridge itself, see DECISIONS)', () => {
    expect(priced('midbay-sb')).toEqual([['Spence Parkway toll gantry', 8]]);
    expect(priced('midbay-nb')).toEqual([['Spence Parkway toll gantry', 8]]);
    expect(run('midbay-sb').complete).toBe(true);
  });
  it('Spence Parkway: Toll-By-Plate is the same $8.00; E-ZPass is not read, so it pays that rate', () => {
    expect(priced('midbay-nb', { payment: 'plate' })).toEqual([['Spence Parkway toll gantry', 8]]);
  });
  it('Midpoint Bridge: $8.00 from Fort Myers to Cape Coral, no charge back', () => {
    expect(priced('lee-midpoint-wb')).toEqual([['Midpoint Memorial Bridge', 8]]);
    expect(kinds('lee-midpoint-eb')).toEqual(['no-charge']);
  });
  it('Cape Coral Bridge: $8.00 toward Cape Coral, $11.00 pay-by-plate (the $3.00 fee), free back', () => {
    expect(priced('lee-cape-coral-wb')).toEqual([['Cape Coral Bridge', 8]]);
    expect(priced('lee-cape-coral-wb', { payment: 'plate' })).toEqual([['Cape Coral Bridge', 11]]);
    expect(priced('lee-cape-coral-eb')).toEqual([]);
  });
  it('Sanibel Causeway: $15.00 toward Sanibel, $18.00 by plate, no charge back', () => {
    expect(priced('lee-sanibel-wb')).toEqual([['Sanibel Causeway', 15]]);
    expect(priced('lee-sanibel-wb', { payment: 'plate' })).toEqual([['Sanibel Causeway', 18]]);
    expect(kinds('lee-sanibel-eb')).toEqual(['no-charge']);
  });
  it('every flagged stretch is identified', () => {
    for (const k of Object.keys(trips)) expect(run(k).complete, k).toBe(true);
  });
});

describe('T2-C2 Mid-Bay Bridge plaza (hand-built path along the OSM carriageways: the public router never crosses the bridge)', () => {
  const south: [number, number][] = [[-86.41564, 30.45865], [-86.415757, 30.456383], [-86.415796, 30.455629]];
  const charge = (coords: [number, number][], o: Partial<TollOptions> = {}) =>
    matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names: ['SR 293 Toll'] }], facilities, options: { ...base, ...o }, duration: 600 }).charges.map((c) => [c.point?.name ?? null, c.quote?.amount ?? null]);
  it('southbound and northbound: $16.00 for 5 axles at the plaza, cash the same', () => {
    expect(charge(south)).toEqual([['Mid-Bay Bridge toll plaza', 16]]);
    expect(charge([...south].reverse().map(([x, y]) => [x + 0.00026, y]) as [number, number][])).toEqual([['Mid-Bay Bridge toll plaza', 16]]);
    expect(charge(south, { payment: 'cash' })).toEqual([['Mid-Bay Bridge toll plaza', 16]]);
  });
});
