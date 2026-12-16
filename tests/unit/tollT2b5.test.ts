import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSummary } from '../../scripts/tolls/ops/sh130-concession.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// The owner's summary of mysh130.com/about/toll-rates (2026-12-15), as pdftotext prints it.
const TABLE = `    Toll point          TxTag     Pay by Mail
    SH 21 (NB entrance & SB exit)        $5.23     $6.96
    Skyline Plaza (NB & SB)              $13.88    $17.12
    FM 1185 (NB exit & SB entrance)      $2.88     $3.83
    SH 142 (NB entrance & SB exit)       $4.46     $5.93
    Bluebonnet Plaza (NB & SB)           $30.32    $33.56
    SH 80 (NB exit & SB entrance)        $17.47    $20.71
    FM 621 (NB exit & SB entrance)       $14.53    $17.77
    FM 20 (NB exit & SB entrance)        $7.45     $9.91
    Seguin – Mustang Ridge/Buda (Seg 5–6 full)     $44.20    $50.68`;

describe('SH 130 segments 5–6 summary', () => {
  it('eight toll points in cents, Class D', () => {
    const r = parseSummary(TABLE);
    expect(Object.keys(r)).toHaveLength(8);
    expect(r['SH 80']).toMatchObject({ tag: 1747, mail: 2071 });
  });
  it('the two plazas must add up to the printed full-length trip', () => {
    expect(() => parseSummary(TABLE.replace('$44.20', '$45.20'))).toThrow(/full trip/);
    expect(() => parseSummary(TABLE.replace(/.*FM 621.*\n/, ''))).toThrow(/FM 621/);
  });
});

// Recorded 2026-12-16 (tests/fixtures/valhalla-t2b5.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'txtag', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2b5.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const run = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o: Partial<TollOptions> = {}) => run(k, o).charges.map((c) => [c.point?.name ?? null, c.quote?.amount ?? null]);

describe('T2-B5 SH 130 segments 5–6 (recorded Valhalla truck routes)', () => {
  it('Austin airport → Seguin: both plazas = the operator\'s full-length Class D trip ($44.20), every charge priced', () => {
    expect(priced('sh130-sb')).toEqual([
      ['71 Toll Lane FM 973 Mainline', 4.68],
      ['Airport ML Plaza (H13-APORT)', 8.96],
      ['SH 130 Skyline Plaza', 13.88],
      ['SH 130 Bluebonnet Plaza', 30.32],
    ]);
    expect(run('sh130-sb').complete).toBe(true);
  });
  it('northbound: the same plazas; E-ZPass is billed Pay by Mail ($50.68)', () => {
    expect(priced('sh130-nb')).toEqual([['SH 130 Bluebonnet Plaza', 30.32], ['SH 130 Skyline Plaza', 13.88]]);
    expect(priced('sh130-nb', { transponder: 'e-zpass' })).toEqual([['SH 130 Bluebonnet Plaza', 33.56], ['SH 130 Skyline Plaza', 17.12]]);
  });
  it('Lockhart (SH 142, untolled southbound entrance) → Seguin: Bluebonnet only = the operator\'s Seguin – Lockhart trip', () => {
    expect(priced('sh130-lockhart')).toEqual([['SH 130 Bluebonnet Plaza', 30.32]]);
  });
  it('2-axle trucks: class by shape, not priced', () => {
    expect(priced('sh130-lockhart', { axles: 2 })).toEqual([['SH 130 Bluebonnet Plaza', null]]);
  });
});
