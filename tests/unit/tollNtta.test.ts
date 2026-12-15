import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byAxles, central, nextDay, parseRates } from '../../scripts/tolls/ops/ntta-rates.mjs';
import { norm } from '../../scripts/tolls/ntta-geometry.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T2-A: North Texas Tollway Authority. Excerpt copied from NTTA's toll rate tables (pdftotext -layout), read 2026-12-15.
describe('T2-A NTTA rate tables', () => {
  const head = (h: string) =>
    [
      `                                         ${h}`,
      '                                         Two-Axle Passenger      Three-Axle Vehicles and    Four-Axle Vehicles and     Five-Axle Vehicles and     Six or More Axle Vehicles',
      '                                        TollTag      ZipCash     TollTag        ZipCash     TollTag       ZipCash      TollTag       ZipCash       TollTag        ZipCash',
      'Toll Gantry',
    ].join('\n');
  const tables: Record<string, string> = {
    'Dallas North Tollway': 'Wycliff Main Lane Gantry (MLP1)             $1.94        $3.88        $3.88         $7.76       $5.82         $11.64       $7.76         $15.52        $9.70         $19.40',
    'President George Bush Turnpike': 'Belt Line - Luna Road (NBERD)               $0.71        $1.42        $1.42         $2.84       $2.13          $4.26       $2.84          $5.68        $3.55          $7.10',
    'Addison Airport Toll Tunnel': 'Addison Airport Toll Tunnel (AATT)          $0.78        $1.56        $1.56         $3.12       $2.34          $4.68       $3.12          $6.24        $3.90           $7.80',
    'Mountain Creek Lake Bridge': 'Mountain Creek Lake Bridge (MLP1)        $0.78         $1.56        $1.56         $3.12        $2.34          $4.68        $3.12          $6.24         $3.90           $7.80',
    'Lewisville Lake Toll Bridge': 'Lewisville Lake Toll Bridge (LLTB)       $1.55         $3.10        $3.10         $6.20        $4.65          $9.30        $6.20         $12.40         $7.75         $15.50',
    'Sam Rayburn Tollway': 'Custer Main Lane Gantry (MLG3)            $2.64        $5.28         $5.28        $10.56        $7.92         $15.84      $10.56          $21.12        $13.20        $26.40',
    'Chisholm Trail Parkway': 'Gantry 2 (Stewart Feltz) (MLG2)           $2.88        $5.76         $5.76        $11.52        $8.64         $17.28      $11.52          $23.04        $14.40        $28.80',
    '360 Tollway': 'New York Mainlane Gantry (MLG14)          $1.38        $2.76         $2.76         $5.52        $4.14          $8.28        $5.52         $11.04          $6.90       $13.80',
  };
  const text = [
    '                                             TOLL RATES EFFECTIVE JULY 1, 2025 THROUGH JUNE 30, 2027',
    ...Object.entries(tables).map(([h, row]) => `${head(h)}\n${row}`),
    '                                                    Dallas North Tollway Toll Rates*', // the calculator pages that follow
    '$1.94 $1.41',
  ].join('\n');

  it('reads every road with its gantry code and ten rates', () => {
    const r = parseRates(text);
    expect([r.from, r.through]).toEqual(['2025-07-01', '2027-06-30']);
    expect(r.tables.map((t) => [t.facility, t.rows.length])).toEqual([
      ['ntta-dnt', 1],
      ['ntta-pgbt', 1],
      ['ntta-aatt', 1],
      ['ntta-mclb', 1],
      ['ntta-lltb', 1],
      ['ntta-srt', 1],
      ['ntta-ctp', 1],
      ['ntta-360', 1],
    ]);
    expect(r.tables[0]!.rows[0]).toEqual({ code: 'MLP1', label: 'Wycliff Main Lane Gantry', tolltag: [194, 388, 582, 776, 970], zipcash: [388, 776, 1164, 1552, 1940] });
    expect(r.tables[1]!.rows[0]!.label).toBe('Belt Line - Luna Road');
    expect(() => parseRates(text.replace('$7.76         $15.52', '$7.76         $15.5'))).toThrow(/bad row/);
    expect(() => parseRates(text.replace('360 Tollway', 'SH 360'))).toThrow(/no table for ntta-360/);
    expect(() => parseRates(text.replace('THROUGH JUNE 30, 2027', ''))).toThrow(/EFFECTIVE/);
  });

  it('seven axles pay the six-or-more rate; dates in Dallas time', () => {
    expect(byAxles([194, 388, 582, 776, 970])).toEqual([194, 388, 582, 776, 970, 970]);
    expect(central('2025-07-01')).toBe('2025-07-01T00:00:00-05:00');
    expect(central('2027-01-15')).toBe('2027-01-15T00:00:00-06:00');
    expect(nextDay('2027-06-30')).toBe('2027-07-01');
  });

  it('OSM gantry names compare with the rate table labels', () => {
    expect(norm('Wycliff MLG')).toBe(norm('Wycliff Main Lane Gantry'));
    expect(norm('Arkansas Mainlane Gantry')).toBe(norm('Arkansas Main Lane Gantry'));
    expect(norm('N Garland Ave')).toBe(norm('North Garland Avenue'));
    expect(norm('CR 920')).toBe(norm('County Rd 920'));
    expect(norm('FM 1187')).toBe(norm('Farm Market 1187'));
    expect(norm('Montgomery MLG')).toBe(norm('Gantry 1 (Montgomery)'));
    expect(norm('Addison Airport Toll Tunnel WB')).toBe(norm('Addison Airport Toll Tunnel'));
  });
});

const facilities = allFacilities();
const tag: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', transponder: 'txtag', departure: Date.parse('2026-12-16T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2a.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  const m = matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...tag, ...o }, duration: r.duration });
  return m.charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);
};

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2a.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
// Expected sums are the five-axle TollTag rates of the rate table (4 × the two-axle rate).
describe('T2-A corridors (recorded Valhalla truck routes)', () => {
  it('Dallas North Tollway, Wycliff → US 380: the four main-lane gantries ($27.00 = 4 × the calculator’s $6.75), plus the Belt Line ramp where the route leaves for a via point', () => {
    expect(priced('dntFull')).toEqual([
      ['Wycliff Main Lane Gantry (MLP1)', 7.76],
      ['Belt Line Road (BELRD) (ramp)', 1.8],
      ['Trinity Mills Main Lane Gantry (MLP2)', 5.56],
      ['Parker Main Lane Gantry (MLP3)', 4.92],
      ['Eldorado Main Lane Gantry (MLP4)', 8.76],
    ]);
  });

  it('Sam Rayburn Tollway from I-35E to US 75: MacArthur entry ramp and two main-lane gantries; ramps merely passed are free', () => {
    expect(priced('srt')).toEqual([
      ['MacArthur Boulevard (MACBD) (ramp)', 1.36],
      ['Josey Main Lane Gantry (MLG2)', 7.64],
      ['Custer Main Lane Gantry (MLG3)', 10.56],
    ]);
  });

  it('President George Bush Turnpike, Chisholm Trail Parkway, 360 Tollway', () => {
    expect(priced('pgbt')).toEqual([
      ['Crist Road (CRIRD) (ramp)', 1.36],
      ['Shiloh Main Lane Gantry (MLP6)', 6.16],
    ]);
    expect(priced('ctp')).toEqual([
      ['Gantry 1 (Montgomery) (MLG1)', 7.12],
      ['Gantry 2 (Stewart Feltz) (MLG2)', 11.52],
      ['Gantry 3 (CR 904-Sparks Rd) (MLG3)', 8.6],
    ]);
    // the Lone Star gantry spans the main lanes and the exit split: charged once
    expect(priced('t360')).toEqual([
      ['New York Mainlane Gantry (MLG14)', 5.52],
      ['Lone Star Mainlane Gantry (MLG15)', 2.56],
    ]);
  });

  it('E-ZPass is not accepted in Texas: billed ZipCash (twice the TollTag rate)', () => {
    expect(priced('lltb')).toEqual([['Lewisville Lake Toll Bridge (LLTB)', 6.2]]);
    expect(priced('lltb', { transponder: 'e-zpass' })).toEqual([['Lewisville Lake Toll Bridge (LLTB)', 12.4]]);
    expect(priced('lltb', { payment: 'plate' })).toEqual([['Lewisville Lake Toll Bridge (LLTB)', 12.4]]);
  });

  it('the public router keeps a truck off the LBJ TEXpress lanes (I-635): no toll on the general lanes', () => {
    expect(priced('lbj')).toEqual([]);
  });
});
