import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTolls } from '../../scripts/tolls/ops/dulles-greenway.mjs';
import { triangleRates, NODES } from '../../scripts/tolls/ops/triangle-expressway.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

describe('Dulles Greenway calculator data', () => {
  const row = (c: number, o: number) =>
    Object.fromEntries(
      [2, 3, 4, 5, 6].flatMap((n) => ['ez', 'cc'].flatMap((p) => [[`congested-${p}-${n}axle`, c * n], [`notcongested-${p}-${n}axle`, o * n]])),
    );
  const json = { tolls: { 'exit-1': Object.fromEntries(Object.keys(row(1, 1)).map((k) => [k, 'NO TOLL'])), 'exit-7': row(3.5, 3.15), 'exit-8': row(3.5, 3.15), 'exit-10': row(3.5, 3.15) } };
  it('reads rush-hour and off-peak cents per axle, 7 axles = 6+, NO TOLL = 0', () => {
    const t = parseTolls(json);
    expect(t['exit-10']!.congested).toEqual([700, 1050, 1400, 1750, 2100, 2100]);
    expect(t['exit-10']!.off[3]).toBe(1575);
    expect(t['exit-1']!.off).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it('fails loudly when E-ZPass and credit card differ', () => {
    const bad = structuredClone(json) as { tolls: Record<string, Record<string, unknown>> };
    bad.tolls['exit-10']!['congested-cc-5axle'] = 18;
    expect(() => parseTolls(bad)).toThrow(/exit-10 congested 5-axle/);
  });
});

describe('Triangle Expressway rates', () => {
  it('Class 2 = 2×, Class 3 (4+ axles) = 4×, Bill by Mail = 2× (estimate)', () => {
    const m = NODES.map((_, i) => NODES.map((__, j) => (i === j ? null : 100 * Math.abs(i - j))));
    const r = triangleRates(m);
    expect(r.Begin!['36']!.qp).toEqual([1600, 3200, 6400, 6400, 6400, 6400]);
    expect(r['36']!.Begin!.mail[3]).toBe(12800);
    expect(r.Begin!.Begin).toBeUndefined();
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2e.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const TUESDAY_AM = Date.parse('2026-12-15T07:45:00-05:00');
const TUESDAY_PM = Date.parse('2026-12-15T17:00:00-05:00');
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'e-zpass', agency: 'other', departure: TUESDAY_AM };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2e.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'ticket' ? `${c.facility?.id} ${c.entry?.id}→${c.exit?.id}` : c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};

describe('T2-E Virginia and the Carolinas (recorded Valhalla truck routes)', () => {
  it('Pocahontas 895 east to the airport: main plaza and the Airport Drive ramp', () => {
    expect(priced('poc-eb')).toEqual([
      ['Pocahontas Parkway main toll plaza', 10.5],
      ['Pocahontas Parkway Airport Drive ramp', 7.95],
    ]);
  });
  it('Chesapeake Expressway south in December: the regular 3+ axle toll', () => {
    expect(priced('chs-sb')).toEqual([['Chesapeake Expressway toll plaza', 5]]);
  });
  it('Southern Connector: both main-line plazas; E-ZPass is not read, so the cash rate', () => {
    expect(priced('sc-eb')).toEqual([
      ['Southern Connector West Plaza', 8],
      ['Southern Connector East Plaza', 8],
    ]);
  });
  it('Richmond: Powhite Parkway and the Downtown Expressway (out-of-state E-ZPass)', () => {
    expect(priced('rmta-eb')).toEqual([
      ['Powhite Parkway James River plaza', 1.3],
      ['Downtown Expressway mainline plaza', 1.3],
    ]);
    expect(priced('pwx-eb')).toEqual([['Powhite Parkway Extension main-line plaza', 1.5]]);
  });
  it('Dulles Toll Road: joining west of the main plaza pays only the exit ramp', () => {
    expect(priced('dtr-wb')).toEqual([['Dulles Toll Road Fairfax County Parkway ramp', 5]]);
    expect(priced('dg-wb')).toEqual([['Dulles Toll Road Sully Road ramp', 5]]);
  });
  it('Dulles Greenway Mainline Plaza: rush hour by direction', () => {
    expect(priced('dg-eb-lcp')).toEqual([['Dulles Greenway Mainline Plaza', 17.5]]);
    expect(priced('dg-eb-lcp', { departure: TUESDAY_PM })).toEqual([['Dulles Greenway Mainline Plaza', 15.75]]);
    expect(priced('dg-wb-oldox')).toEqual([['Dulles Greenway Mainline Plaza', 15.75]]);
    expect(priced('dg-wb-oldox', { departure: TUESDAY_PM })).toEqual([['Dulles Greenway Mainline Plaza', 17.5]]);
  });
  it('Triangle Expressway: entry to exit from the NCTA 2026 matrix, Class 3 = 4×', () => {
    expect(priced('tri-sb')).toEqual([['triangle-expressway Begin→50', 19.76]]);
    expect(priced('tri-eb')).toEqual([['triangle-expressway 50→36', 14.24]]);
    expect(priced('tri-eb', { axles: 3 })).toEqual([['triangle-expressway 50→36', 7.12]]);
  });
});
