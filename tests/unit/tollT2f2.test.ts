import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRates } from '../../scripts/tolls/ops/e470.mjs';
import { e470Sites } from '../../scripts/tolls/ops/e470-sites.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const HEAD = ['Vehicle class', 'Mainline Toll Plaza A', 'Mainline Toll Plaza C', 'Mainline Toll Plazas B, D and E', 'Toll Ramps'];
const table = (title: string, rows: string[][]) =>
  `<h3>${title}</h3><table><tr>${HEAD.map((c) => `<th>${c}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
// The E470 toll rates page as read 2026-12-15 (e470.com/toll-rates/).
const PAGE =
  table('ExpressToll 2-Axle Rates – All Hours', [['2 Axles', '$2.60', '$2.65', '$2.90', '$1.25']]) +
  table('ExpressToll 3+ Axle Rates – 9 a.m. to 12 p.m.', [['3 Axles', '$3.95', '$4.05', '$4.40', '$1.25'], ['Each Additional Axle', '$2.00', '$2.00', '$2.20', '–']]) +
  table('ExpressToll 3+ Axle Rates – 12 p.m. to 9 a.m.', [['3 Axles', '$4.95', '$5.05', '$5.50', '$1.25'], ['Each Additional Axle', '$2.50', '$2.55', '$2.75', '–']]) +
  table('License Plate Toll Rates – All Hours', [['2 Axles', '$4.20', '$4.25', '$4.60', '$2.05'], ['3 Axles', '$8.40', '$8.50', '$9.20', '$2.05'], ['Each Additional Axle', '$4.20', '$4.25', '$4.60', '–']]) +
  '<h3>Toll Calculator</h3>';

describe('E-470 rate page', () => {
  it('3+ axles: the 3-axle rate plus each additional axle; ramps are flat', () => {
    const r = parseRates(PAGE);
    expect(r.A).toEqual({ et: [260, 495, 745, 995, 1245, 1495], etMid: [260, 395, 595, 795, 995, 1195], plate: [420, 840, 1260, 1680, 2100, 2520] });
    expect(r.BDE?.et[3]).toBe(1100);
    expect(r.C?.plate[3]).toBe(1700);
    expect(r.ramp).toEqual({ et: Array(6).fill(125), etMid: Array(6).fill(125), plate: Array(6).fill(205) });
  });
  it('a changed column layout fails the build', () => {
    expect(() => parseRates(PAGE.replace('Toll Ramps', 'Ramps'))).toThrow(/columns changed/);
  });
});

describe('E-470 sites from the calculator data', () => {
  const data = JSON.parse(readFileSync('tests/fixtures/e470-calculator-data.json', 'utf8')) as unknown;
  it('five plazas on each carriageway, every OSM ramp gantry is a tolled ramp, and the ramps with no gantry are listed', () => {
    const { sites, unplaced } = e470Sites(data);
    expect(sites.filter((s) => s.col !== 'ramp').map((s) => [s.label, s.col])).toEqual([
      ['Plaza A', 'A'], ['Plaza B', 'BDE'], ['Plaza C', 'C'], ['Plaza D', 'BDE'], ['Plaza E', 'BDE'],
    ]);
    expect(sites.filter((s) => s.col === 'ramp')).toHaveLength(30);
    expect(unplaced).toHaveLength(10);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2f2.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'expresstoll', agency: 'other', departure: Date.parse('2026-12-15T14:00:00-07:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2f2.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [c.point?.name, c.quote?.amount ?? null]);
};
const MID = Date.parse('2026-12-15T10:00:00-07:00');

describe('T2-F2 E-470 (recorded Valhalla truck routes)', () => {
  it('I-25 to I-70 northbound: Plazas A, B and C', () => {
    expect(priced('e470-nb')).toEqual([['E-470 Plaza A', 9.95], ['E-470 Plaza B', 11], ['E-470 Plaza C', 10.15]]);
  });
  it('southbound, 3+ axle discount between 9 a.m. and noon', () => {
    expect(priced('e470-sb', { departure: MID })).toEqual([['E-470 Plaza C', 8.05], ['E-470 Plaza B', 8.8], ['E-470 Plaza A', 7.95]]);
  });
  it('E-ZPass is not read on E-470: License Plate Toll', () => {
    expect(priced('e470-nb', { transponder: 'e-zpass' })).toEqual([['E-470 Plaza A', 16.8], ['E-470 Plaza B', 18.4], ['E-470 Plaza C', 17]]);
  });
  it('tolled ramps: Smoky Hill Road off-ramp after Plaza A; Peoria Street on-ramp westbound to I-25', () => {
    expect(priced('e470-smoky')).toEqual([['E-470 Plaza A', 9.95], ['E-470 Smoky Hill Road Offramp NB ramp', 1.25]]);
    expect(priced('e470-peoria-wb', { payment: 'plate' })).toEqual([['E-470 Peoria Street Onramp WB ramp', 2.05]]);
  });
});
