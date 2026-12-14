import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrucks as parseBcbc } from '../../scripts/tolls/ops/bcbc.mjs';
import { parseSchedule as parseDmb } from '../../scripts/tolls/ops/drba.mjs';
import { parseSchedule as parseDrjtbc } from '../../scripts/tolls/ops/drjtbc.mjs';
import { parseTrucks as parseDrpa } from '../../scripts/tolls/ops/drpa.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Part T1-E: Delaware River crossings. Excerpts copied from the official pages and PDFs read 2026-12-14.
describe('Delaware River toll parsers', () => {
  it('DRJTBC 2026 schedule PDF: TOLL-BY-PLATE then E-ZPass, classes 2–7', () => {
    const pdf = `CLASS 2 (Light Truck)\n   $16.00   $13.00\nCLASS 3 (Truck)\n $24.00 $19.50\nCLASS 4 (Truck)\n $32.00 $26.00
CLASS 5 (Truck)\n $40.00 $32.50\nCLASS 6 (Truck)\n $48.00 $39.00\nCLASS 7 (Truck)\n $56.00 $45.50`;
    expect(parseDrjtbc(pdf)).toEqual({ plate: [1600, 2400, 3200, 4000, 4800, 5600], ezpass: [1300, 1950, 2600, 3250, 3900, 4550] });
    expect(() => parseDrjtbc('CLASS 2 (Light Truck) $16.00 $13.00')).toThrow(/no class 3 row/);
  });
  it('DRPA: $18.00 for two axles plus $9.00 per additional axle', () => {
    const page = '<td>Trucks &amp; Motorhomes</td><td></td></tr><tr><td>&nbsp;&nbsp;7,001 lbs. &amp; Over GVWR</td><td>$18.00</td></tr><tr><td>Each additional axle</td><td>+$9.00</td>';
    expect(parseDrpa(page)).toEqual([1800, 2700, 3600, 4500, 5400, 6300]);
    expect(() => parseDrpa('<p>Buses $9.00</p>')).toThrow(/truck row/);
  });
  it('BCBC: cash and E-ZPass truck rows, 7 axles = six-axle toll + one additional axle', () => {
    const r = (a: string, c: string) => `<tr><td>${a}</td><td>${c}</td><td>$${c.slice(1)}</td></tr>`.replace('$$', '$');
    const page = [r('Two Axle Truck Class 5', '$12.00'), r('Three Axle Truck Class 6', '$18.00'), r('Four Axle Truck Class 7', '$24.00'), r('Five Axle Truck Class 8', '$30.00'), r('Six Axle Truck', '$36.00'), r('Additional Axles being pulled by Class 5,6,7,8 Class 9', '$6.00')].join('');
    const t = parseBcbc(page);
    expect(t.cash).toEqual([1200, 1800, 2400, 3000, 3600, 4200]);
    expect(t.ezpass).toEqual(t.cash);
  });
  it('DMB: the 2025 web table and the 2027 phase II chart', () => {
    const y2025 = `Two Axle Dual-Tire Vehicles Including: All Six-Tire Types, Buses & Tractors, RVs and Dual-Tire Pick-up Trucks 2 $12.00 $14.00
Three Axle Dual-Tire Vehicles Including: Tractors or Combination Tractor/Trailer, Buses and RVs 3 $21.00 $24.00 Four Axle Dual-Tire Vehicles Including: Tractors or Combination Tractor/Trailer 4 $28.00 $32.00
Five Axle Dual-Tire Vehicles Including: Tractors or Combination Tractor/Trailer 5 $35.00 $40.00 Six Axle Trucks or Combination Any Combination of Axles Amounting to Six 6 $42.00 $48.00
Special Any Combination of Axles Greater than Six per axle $7.00 $8.00`;
    expect(parseDmb(y2025)).toEqual({ ezpass: [1200, 2100, 2800, 3500, 4200, 4900], cash: [1400, 2400, 3200, 4000, 4800, 5600] });
    const y2027 = `TWO AXLE TRUCKS   2   $12.00   $14.00\n Including: All Six and Oversize Tire Types,\n Phase II of Delaware Memorial Bridge Toll Plan, page 3 of 3
THREE AXLES TRUCKS OR COMBINATION 3 $27.00 $30.00\nFOUR AXLE TRUCKS OR COMBINATION 4 $36.00 $40.00\nFIVE AXLE TRUCKS OR COMBINATION 5 $45.00 $50.00
SIX AXLE TRUCKS OR COMBINATION 6 $54.00 $60.00\nSPECIAL PERMIT N/A $95.00 $105.00\nSPECIALS per axle $9.00 $10.00`;
    expect(parseDmb(y2027)).toEqual({ ezpass: [1200, 2700, 3600, 4500, 5400, 6300], cash: [1400, 3000, 4000, 5000, 6000, 7000] });
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-14T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-delaware-river.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const route = (k: string): Route => parseTrip(trips[k]);
const match = (k: string, o: TollOptions = base) => {
  const r = route(k);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
};
const priced = (k: string, o?: TollOptions) => match(k, o).charges.filter((c) => c.kind !== 'no-charge').map((c) => [c.facility?.id, c.quote?.amount]);

// Recorded 2026-12-14 (tests/fixtures/valhalla-delaware-river.json): each crossing in both directions.
describe('Delaware River crossings (recorded Valhalla truck routes)', () => {
  it('I-78 Toll Bridge: westbound (to Pennsylvania) pays $32.50 E-ZPass / $40.00 by plate; eastbound is free', () => {
    expect(priced('i78-west')).toEqual([['drjtbc-i-78', 32.5]]);
    expect(match('i78-west', { ...base, payment: 'plate' }).known).toBe(40);
    expect(match('i78-east').known).toBe(0);
  });
  it('Walt Whitman Bridge: westbound pays $45.00 (cash and E-ZPass alike); eastbound is free', () => {
    expect(priced('whitman-west')).toEqual([['drpa-walt-whitman', 45]]);
    expect(match('whitman-west', { ...base, payment: 'cash' }).known).toBe(45);
    expect(match('whitman-east').known).toBe(0);
  });
  it('Delaware Memorial Bridge: southbound pays $35.00 E-ZPass / $40.00 cash, $45.00 E-ZPass from 2027-02-01; northbound is free', () => {
    expect(priced('dmb-south')).toEqual([['drba-delaware-memorial-bridge', 35]]);
    expect(match('dmb-south', { ...base, payment: 'cash' }).known).toBe(40);
    expect(match('dmb-south', { ...base, departure: Date.parse('2027-03-01T10:00:00-05:00') }).known).toBe(45);
    expect(match('dmb-north').known).toBe(0);
  });
  it('Burlington-Bristol Bridge: to Pennsylvania $30.00; the flagged New Jersey-bound approach is "No charge"', () => {
    expect(priced('burlington-west')).toEqual([['bcbc-burlington-bristol', 30]]);
    const east = match('burlington-east');
    expect(east).toMatchObject({ known: 0, complete: true });
    expect(east.charges.every((c) => c.kind === 'no-charge')).toBe(true);
  });
});
