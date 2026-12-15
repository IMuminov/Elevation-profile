import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRegion } from '../../scripts/tolls/ops/florida-rates.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T2-C: FDOT facilities printed in Florida's Turnpike Enterprise region PDFs (read 2026-12-15).
describe('T2-C FDOT tables in the FTE region PDFs', () => {
  const head = (h: string) => `                              ${h}\n                         SunPass Rate                        TOLL-BY-PLATE Rate\n     Mile Post - Description      2 Axle 3 Axle 4 Axle 5 Axle      Axles   2 Axle 3 Axle 4 Axle 5 Axle     Axles`;
  it('a label split around its values ("1 - PINELLAS BAYWAY II" … "(WEST PLAZA)") is one plaza row', () => {
    const t = parseRegion(
      [
        head('PINELLAS BAYWAY SYSTEM (SR 682 and SR 679)'),
        '1 - PINELLAS BAYWAY II',
        '                                   $0.58      $1.16     $1.74     $2.32      $0.58     $1.08      $2.16     $3.24      $4.32     $1.08',
        '(WEST PLAZA)',
        '                                  FDOT Toll Rates - Effective September 22, 2023',
        head('GARCON POINT BRIDGE'),
        '5 - GARCON POINT PLAZA      $2.30   $4.60     $6.90    $9.20    $2.30   $2.75    $5.50    $8.25    $11.00   $2.75',
        '                           FDOT Toll Rates - Effective September 28, 2025',
      ].join('\n'),
    );
    expect(t.map((x) => [x.facility, x.effective])).toEqual([
      ['fl-pinellas-bayway', '2023-09-22'],
      ['fl-garcon-point', '2025-09-28'],
    ]);
    expect(t[0]!.rows[0]).toEqual({ mp: '1', label: '1 - PINELLAS BAYWAY II (WEST PLAZA)', plaza: true, sunpass: [58, 116, 174, 232, 58], plate: [108, 216, 324, 432, 108] });
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2c.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2c.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb, 5 axles.
describe('T2-C FDOT facilities (recorded Valhalla truck routes)', () => {
  it('Sunshine Skyway: one toll per crossing, at the North Plaza southbound and the South Plaza northbound', () => {
    expect(priced('skyway-sb')).toEqual([['15 – NORTH PLAZA', 4.64]]);
    expect(priced('skyway-nb')).toEqual([['6 – SOUTH PLAZA', 4.64]]);
    expect(priced('skyway-sb', { payment: 'plate' })).toEqual([['15 – NORTH PLAZA', 6.48]]);
  });
  it('Alligator Alley, Naples → Weston: the West Plaza charges eastbound, the East Plaza is passed free', () => {
    expect(priced('alligator-eb')).toEqual([['100 – WEST TOLL PLAZA', 12.72]]);
    expect(priced('alligator-eb', { payment: 'plate' })).toEqual([['100 – WEST TOLL PLAZA', 14.04]]);
  });
  it('Garcon Point Bridge (both directions) and the Pinellas Bayway West Plaza (eastbound)', () => {
    expect(priced('garcon')).toEqual([['5 – GARCON POINT PLAZA', 9.2]]);
    expect(priced('bayway')).toEqual([['1 – PINELLAS BAYWAY II (WEST PLAZA)', 2.32]]);
  });
  it('Western Beltway Part C, I-4 → SR 429 north: the mainline plaza', () => {
    // the route goes on into CFX's part of SR 429 (New Independence plaza, exit 19): see DECISIONS "Tolls T2-C"
    expect(priced('western-beltway').slice(0, 1)).toEqual([['7 – WESTERN BELTWAY PLAZA', 4.64]]);
  });
});
