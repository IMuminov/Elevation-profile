import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { columns, parseSchedule } from '../../scripts/tolls/ops/bata.mjs';
import { parseTolls } from '../../scripts/tolls/ops/golden-gate.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-08:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-bay-area.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};

// BATA Resolution No. 184, Attachment A (read 2026-12-15): text as pdftotext prints it, two years and the two rules
const SCHEDULE = `BRIDGES AND TOLLS
  2 AXLE VEHICLES
    Effective January 1, 2026 through December 31, 2026
      2 axle vehicles— regular toll: $8.50
    Effective January 1, 2027 through December 31, 2027
      2 axle vehicles— regular toll: $9.00
    Effective January 1, 2028 through December 31, 2028
      2 axle vehicles— regular toll: $9.50
    Effective January 1, 2029 through December 31, 2029
      2 axle vehicles— regular toll: $10.00
    Effective January 1, 2030
      2 axle vehicles— regular toll: $10.50
MULTI-AXLE VEHICLES
  All Bridges
    Effective January 1, 2026 through December 31, 2026:
      3 axles $19.50
      4 axles $25.00
      5 axles $30.50
      6 axles $36.00
      7 axles or more $41.50
    Effective January 1, 2027 through December 31, 2027
      3 axles $21.00  4 axles $27.00  5 axles $33.00  6 axles $39.00  7 axles or more $45.00
    Effective January 1, 2028 through December 31, 2028:
      3 axles $22.50  4 axles $29.00  5 axles $35.50  6 axles $42.00  7 axles or more $48.50
    Effective January 1, 2029 through December 31, 2029
      3 axles $24.00  4 axles $31.00  5 axles $38.00  6 axles $45.00  7 axles or more $52.00
    Effective January 1, 2030
      3 axles $25.50  4 axles $33.00
                                   Attachment A
                         BATA Resolution No. 184
      5 axles $40.50  6 axles $48.00  7 axles or more $55.50
  Commencing January 1, 2027, an additional $0.25 will be added for multi-axle vehicles paying by License Plate Accounts and an additional $1 will be added for multi-axle vehicles paying by invoice.
  Tolls are collected eastbound only on Antioch Bridge, Benicia-Martinez Bridge, and Carquinez Bridge and westbound only on Dumbarton Bridge, Richmond-San Rafael Bridge, San Francisco-Oakland Bay Bridge, and San Mateo-Hayward Bridge.`;

describe('BATA toll schedule', () => {
  it('reads one row per year, 2 to 7+ axles, across a page break', () => {
    const years = parseSchedule(SCHEDULE);
    expect(years.map((y) => y.year)).toEqual([2026, 2027, 2028, 2029, 2030]);
    expect(years[0]!.base).toEqual([850, 1950, 2500, 3050, 3600, 4150]);
    expect(years[4]!.base).toEqual([1050, 2550, 3300, 4050, 4800, 5550]);
  });
  it('plate +$0.25 and invoice +$1.00 only from 2027', () => {
    const [y26, y27] = parseSchedule(SCHEDULE);
    expect(columns(y26!).invoice[3]).toBe(3050);
    expect(columns(y27!).plate[3]).toBe(3325);
    expect(columns(y27!).invoice[3]).toBe(3400);
  });
  it('fails loudly when the direction rule changes', () => {
    expect(() => parseSchedule(SCHEDULE.replace('westbound only', 'both ways'))).toThrow(/direction/);
  });
  it('parses the published PDF when it is cached', () => {
    let text: string;
    try {
      text = execFileSync('pdftotext', ['-layout', '.cache/tolls/www_bayareafastrak_org_en_common_docs_BATA_Resolution_0184_approved_2024_pdf', '-']).toString();
    } catch {
      return; // no cached download (CI without --refresh): the excerpt above covers the parser
    }
    expect(parseSchedule(text)[0]!.base[3]).toBe(3050);
  });
});

// goldengate.org "Tolls & Payment" excerpt (read 2026-12-15)
describe('Golden Gate Bridge toll page', () => {
  const page =
    '<p>Tolls are collected in one direction only &mdash;&nbsp;in the southbound direction into San Francisco. Toll rates are effective July 1, 2026.</p>' +
    '<table><tr><td>2 Axles/<br />Motorcycles</td><td>$10.25</td><td>$10.50</td><td>$11.25</td></tr><tr><td>3 Axles</td><td>$30.75</td><td>$31.50</td><td>$33.75</td></tr>' +
    '<tr><td>4 Axles</td><td>$41.00</td><td>$42.00</td><td>$45.00</td></tr><tr><td>5 Axles</td><td>$51.25</td><td>$52.50</td><td>$56.25</td></tr>' +
    '<tr><td>6 Axles</td><td>$61.50</td><td>$63.00</td><td>$67.50</td></tr><tr><td>7 Axles or More</td><td>$71.75</td><td>$73.50</td><td>$78.75</td></tr></table>';
  it('reads the date and the three columns', () => {
    const t = parseTolls(page);
    expect(t.from).toBe('2026-07-01');
    expect(t.fastrak).toEqual([1025, 3075, 4100, 5125, 6150, 7175]);
    expect(t.plate[3]).toBe(5250);
    expect(t.invoice[3]).toBe(5625);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-bay-area.json): 5-axle dry van, public Valhalla truck router.
describe('Bay Area bridges (recorded Valhalla truck routes)', () => {
  it('Bay Bridge: westbound pays, eastbound is not tolled', () => {
    expect(priced('bay-bridge-wb')).toEqual([['San Francisco-Oakland Bay Bridge (westbound, to San Francisco)', 30.5]]);
    expect(priced('bay-bridge-eb')).toEqual([]);
  });
  it('2027: E-ZPass is not read in California, so the plate rate (+$0.25) applies; FasTrak pays the base toll', () => {
    const at = Date.parse('2027-02-01T10:00:00-08:00');
    expect(priced('bay-bridge-wb', { departure: at })).toEqual([['San Francisco-Oakland Bay Bridge (westbound, to San Francisco)', 33.25]]);
    expect(priced('bay-bridge-wb', { departure: at, transponder: 'fastrak' })).toEqual([['San Francisco-Oakland Bay Bridge (westbound, to San Francisco)', 33]]);
  });
  it('Golden Gate: southbound pays, northbound is not tolled', () => {
    expect(priced('golden-gate-sb', { transponder: 'fastrak' })).toEqual([['Golden Gate Bridge (southbound, to San Francisco)', 51.25]]);
    expect(priced('golden-gate-sb')).toEqual([['Golden Gate Bridge (southbound, to San Francisco)', 52.5]]);
    expect(priced('golden-gate-nb')).toEqual([]);
  });
  it('Carquinez eastbound and San Mateo-Hayward westbound', () => {
    expect(priced('carquinez-eb')).toEqual([['Carquinez Bridge (eastbound (I-80 east), to Vallejo)', 30.5]]);
    expect(priced('san-mateo-wb')).toEqual([['San Mateo-Hayward Bridge (westbound, to San Mateo)', 30.5]]);
  });
});
