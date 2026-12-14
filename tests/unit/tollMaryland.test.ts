import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrucks as parseCbbt } from '../../scripts/tolls/ops/cbbt.mjs';
import { parseI95 } from '../../scripts/tolls/ops/deldot.mjs';
import { parseTables, TABLES } from '../../scripts/tolls/ops/mdta.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Part T1-F: MDTA, DelDOT I-95 and the Chesapeake Bay Bridge-Tunnel. Excerpts copied from the official pages read 2026-12-14.
describe('T1-F toll parsers', () => {
  it('MDTA rate tables: E-ZPass Maryland, Pay-By-Plate, Video, out-of-state E-ZPass; 7 axles = 6+', () => {
    const table = (h: string, five: string, six: string) =>
      `${h} Vehicle Classification Commuter Plan E-ZPass Maryland Rates Pay-By-Plate Video Toll Rates** E-ZPass Out-of-State Rates 2 axle $1.40 $3 $4 $6 $4 3 axle N/A $8 $8 $12 $8 4 axle N/A $12 $12 $18 $12 5 axle N/A ${five} 6+ axle N/A ${six} **Video Toll Rates are 1.5 times the base toll rates`;
    const page = 'MARYLAND TOLL RATES Effective April 29, 2021 ' + Object.entries(TABLES).map(([k, h]) => table(h, k === 'jfk' ? '$48 $48 $63 $48' : '$24 $24 $36 $24', k === 'jfk' ? '$60 $60 $75 $60' : '$30 $30 $45 $30')).join(' ');
    const t = parseTables(page);
    expect(t.harbor).toEqual({ md: [300, 800, 1200, 2400, 3000, 3000], pbp: [400, 800, 1200, 2400, 3000, 3000], video: [600, 1200, 1800, 3600, 4500, 4500], oos: [400, 800, 1200, 2400, 3000, 3000] });
    expect(t.jfk?.video).toEqual([600, 1200, 1800, 6300, 7500, 7500]);
    expect(() => parseTables(page.replace('April 29, 2021', 'July 1, 2027'))).toThrow(/effective date/);
    expect(() => parseTables(page.replace('Nice/Middleton', 'Nice'))).toThrow(/no table/);
  });
  it('DelDOT I-95 Newark plaza: cash and E-ZPass, 2–6 axles', () => {
    const page = 'I-95 Newark Toll Plaza Cash E-ZPass 2 Axle (Car, Van, SUV, Motorcycle, Pickup) $5.00 $5.00 3 Axle (includes trailer) $7.00 $7.00 4 Axle (includes trailer) $8.00 $8.00 5 Axle (includes trailer) $10.00 $10.00 6 Axle (includes trailer) $12.00 $12.00';
    expect(parseI95(page)).toEqual({ cash: [500, 700, 800, 1000, 1200, -1], ezpass: [500, 700, 800, 1000, 1200, -1] });
    expect(() => parseI95(page.replace('5 Axle', 'Five Axle'))).toThrow(/5-axle/);
  });
  it('CBBT: heavy-truck classes 9–13, all payment types', () => {
    const c = (n: number, d: string, v: string) => `Class ${n} ${d} Initial Crossing all payment types ${v} Return trip within 24 hours`;
    const page = `Effective January 1, 2024 ${c(9, "Two-axle, six-tire vehicle over 8' in height", '$23.00')} ${c(10, 'Three-axle vehicle (except buses); Class 9 vehicle towing one axle trailer', '$28.00')} ${c(11, 'Four-axle vehicle', '$37.00')} ${c(12, 'Five-axle vehicle; Class 9 vehicle towing three-axle trailer, less than 84,000 lbs.', '$48.00')} ${c(13, 'Six-axle vehicle', '$57.00')}`;
    expect(parseCbbt(page)).toEqual([2300, 2800, 3700, 4800, 5700, -1]);
    expect(() => parseCbbt(page.replace('2024', '2027'))).toThrow(/effective date/);
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-14T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t1f.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const route = (k: string): Route => parseTrip(trips[k]);
const match = (k: string, o: TollOptions = base) => {
  const r = route(k);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
};
const priced = (k: string, o?: TollOptions) => match(k, o).charges.filter((c) => c.kind !== 'no-charge').map((c) => [c.facility?.id, c.quote?.amount]);

// Recorded 2026-12-14 (tests/fixtures/valhalla-t1f.json).
describe('T1-F crossings (recorded Valhalla truck routes)', () => {
  it('Fort McHenry Tunnel: $24.00 E-ZPass each way, $36.00 video toll', () => {
    expect(priced('fmt-nb')).toEqual([['mdta-fort-mchenry-tunnel', 24]]);
    expect(priced('fmt-sb')).toEqual([['mdta-fort-mchenry-tunnel', 24]]);
    expect(match('fmt-nb', { ...base, payment: 'plate' }).known).toBe(36);
  });
  it('Bay Bridge: eastbound $24.00; westbound free', () => {
    expect(priced('bay-eb')).toEqual([['mdta-bay-bridge', 24]]);
    expect(match('bay-wb').known).toBe(0);
  });
  it('JFK Memorial Highway (I-95): northbound $48.00 E-ZPass, $63.00 video; southbound free', () => {
    expect(priced('jfk-nb')).toEqual([['mdta-jfk-highway', 48]]);
    expect(match('jfk-nb', { ...base, payment: 'plate' }).known).toBe(63);
    expect(match('jfk-sb').known).toBe(0);
  });
  it('Nice/Middleton Bridge: southbound $36.00; the flagged northbound crossing is "No charge"', () => {
    expect(priced('nice-sb')).toEqual([['mdta-nice-middleton-bridge', 36]]);
    expect(match('nice-nb')).toMatchObject({ known: 0, complete: true });
  });
  it('Hatem Bridge: eastbound $48.00', () => {
    expect(priced('hatem-eb')).toEqual([['mdta-hatem-bridge', 48]]);
  });
  it('Chesapeake Bay Bridge-Tunnel: $48.00 each way (Class 12)', () => {
    expect(priced('cbbt-nb')).toEqual([['cbbt', 48]]);
    expect(priced('cbbt-sb')).toEqual([['cbbt', 48]]);
  });
  it('I-95 Newark Toll Plaza: $10.00 each way', () => {
    // I-95 shares the Christiana interchange with the north end of SR 1 (nothing is charged there: T1-F2 "free" pair), QA to do
    expect(priced('newark-nb')).toEqual([['deldot-i95-newark', 10], ['deldot-sr1', 0]]);
    expect(priced('newark-sb')).toEqual([['deldot-sr1', 0], ['deldot-i95-newark', 10]]);
  });
});
