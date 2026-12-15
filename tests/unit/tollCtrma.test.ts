import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePage } from '../../scripts/tolls/ops/ctrma.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-ctrma.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};

// CTRMA toll rates page excerpt (read 2026-12-15), as htmlText leaves it
const HEAD = 'Scroll to see more 2 Axle 3 Axle 4 Axle 5 Axle 6 Axle TxTag Pay by Mail TxTag Pay by Mail TxTag Pay by Mail TxTag Pay by Mail TxTag Pay by Mail ';
const PAGE =
  '<p>Toll Rates The toll rates below are effective as of January 1, 2026. As of January 1, 2024, electronic tag account holders …</p>' +
  `<h3>183A Toll: 2026 Rates</h3> 183A Toll 2025 Rates ${HEAD}Lakeline Mainline $0.87 $1.31 $1.74 $2.62 $2.61 $3.93 $3.48 $5.24 $4.35 $6.55 Park Street Mainline $2.00 $3.00 $4.00 $6.00 $6.00 $9.00 $8.00 $12.00 $10.00 $15.00 ` +
  `<h3>290 Toll: 2026 Rates</h3> ${HEAD}Giles Lane Mainline Plaza $1.53 $2.30 $3.06 $4.60 $4.59 $6.90 $6.12 $9.20 $7.65 $11.50 290/130 Flyover $0.77 $1.16 $1.54 $2.32 $2.31 $3.48 $3.08 $4.64 $3.85 $5.80 ` +
  `<h3>71 Toll Lane: 2026 Rates</h3> ${HEAD}FM 973 Mainline $1.17 $1.76 $2.34 $3.52 $3.51 $5.28 $4.68 $7.04 $5.85 $8.80 ` +
  `<h3>45SW Toll: 2026 Rates</h3> ${HEAD}Bear Creek Mainline Plaza $1.26 $1.89 $2.52 $3.78 $3.78 $5.67 $5.04 $7.56 $6.30 $9.45 ` +
  `<h3>183 Toll: 2026 Rates</h3> ${HEAD}51st St Ramps $0.83 $1.25 $1.66 $2.50 $2.49 $3.75 $3.32 $5.00 $4.15 6.25 MLK Blvd/FM 969 Ramp $1.12 1.68 $2.24 $3.36 $3.36 $5.04 $4.48 $6.72 $5.60 $8.40 Sign Up for the CTRMA Newsletter`;

describe('CTRMA rates page', () => {
  it('reads the date and every road, cells with or without "$"', () => {
    const r = parsePage(PAGE);
    expect(r.effective).toBe('2026-01-01');
    expect(r.roads['183A Toll']!.map((x) => x.label)).toEqual(['Lakeline Mainline', 'Park Street Mainline']);
    expect(r.roads['290 Toll']![1]).toEqual({ label: '290/130 Flyover', tag: [77, 154, 231, 308, 385], mail: [116, 232, 348, 464, 580] });
    expect(r.roads['183 Toll']![0]!.mail[4]).toBe(625);
    expect(r.roads['183 Toll']![1]).toEqual({ label: 'MLK Blvd/FM 969 Ramp', tag: [112, 224, 336, 448, 560], mail: [168, 336, 504, 672, 840] });
  });
  it('fails loudly when a road is missing', () => {
    expect(() => parsePage(PAGE.replace('45SW Toll: 2026', '45SW: 2026'))).toThrow(/45SW Toll/);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-ctrma.json): 5-axle dry van, public Valhalla truck router.
describe('CTRMA roads (recorded Valhalla truck routes)', () => {
  it('183A north from Lakeline: three main-lane plazas, ramps passed are not charged', () => {
    expect(priced('183a-nb', { transponder: 'txtag' })).toEqual([
      ['183A Toll Lakeline Mainline', 3.48],
      ['183A Toll Park Street Mainline', 8],
      ['183A Toll Crystal Falls Mainline', 6.08],
    ]);
  });
  it('290 east and 183 Toll south: TxTag, and Pay by Mail for E-ZPass', () => {
    expect(priced('290-eb', { transponder: 'txtag' })).toEqual([
      ['290 Toll Giles Lane Mainline Plaza', 6.12],
      ['290 Toll Parmer Lane Mainline Plaza', 3],
    ]);
    expect(priced('183-sb')).toEqual([
      ['183 Toll MLK Blvd/51st St ML Plaza', 9.32],
      ['183 Toll Thompson Ln ML Plaza', 8.04],
    ]);
  });
});
