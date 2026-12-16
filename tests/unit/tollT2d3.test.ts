import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSummary } from '../../scripts/tolls/ops/sr125.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const SUMMARY = ` Payment types: FasTrak (lowest), Cash/Credit card at the toll machine, or Pay-by-Plate within 4 days (toll + $2
 processing fee).
 Otay Mainline Plaza → SR 54 (full
                                             $2.75            $3.50             $8.25             $10.50      SANDAG calculator
 length)`;

describe('SR 125 summary', () => {
  it('full-length trip in cents, 5 axles = 3 × 2 axles', () => {
    expect(parseSummary(SUMMARY)).toEqual({ two: { tag: 275, cash: 350 }, five: { tag: 825, cash: 1050 } });
  });
  it('fails when the 3× rule or the fee is gone', () => {
    expect(() => parseSummary(SUMMARY.replace('$8.25', '$8.50'))).toThrow(/3 ×/);
    expect(() => parseSummary(SUMMARY.replace('processing fee', 'fee'))).toThrow(/fee/);
  });
});

// Recorded 2026-12-16 (tests/fixtures/valhalla-t2d3.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'fastrak', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-08:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2d3.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const run = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o: Partial<TollOptions> = {}) => run(k, o).charges.map((c) => [c.facility?.id, c.quote?.amount ?? null]);

describe('SR 125 recorded truck routes (5 axles)', () => {
  it('full length both ways: $8.25 FasTrak, $10.50 cash', () => {
    expect(priced('sr125-nb')).toEqual([['sr125-south-bay', 8.25]]);
    expect(priced('sr125-sb')).toEqual([['sr125-south-bay', 8.25]]);
    expect(priced('sr125-nb', { payment: 'cash' })).toEqual([['sr125-south-bay', 10.5]]);
  });
  it('a partial trip is not priced as the full length', () => {
    expect(priced('sr125-part')).toEqual([['sr125-south-bay', null]]);
  });
  it('6 axles: not stated by Caltrans, not priced', () => {
    expect(priced('sr125-nb', { axles: 6 })).toEqual([['sr125-south-bay', null]]);
  });
});
