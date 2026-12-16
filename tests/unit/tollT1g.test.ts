import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slugOf, turnpikeRates } from '../../scripts/tolls/ops/ota.mjs';
import { parseRates as parseWv } from '../../scripts/tolls/ops/wv-turnpike.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Part T1-G: West Virginia Turnpike, Kansas Turnpike, Oklahoma Turnpike Authority. Excerpts copied from the official
// sources read 2026-12-14 (WVPA "Toll Rates" PDF; OTA toll calculator data).
describe('T1-G toll parsers', () => {
  it('WV Turnpike: mainline cash, WV E-ZPass, non-WV E-ZPass for truck classes 5–9', () => {
    const row = (c: number, ax: string, v: string) => `     ${c}         ${ax}               ${ax} Axle Trucks           ${v}`;
    const text = [
      row(5, '2', '$7.00             $5.60                 $6.10      $1.76             $1.41                  $1.54'),
      row(6, '3', '$10.00            $8.00                 $8.70      $2.65             $2.12                  $2.29'),
      row(7, '4', '$14.00           $11.20                 $12.20     $3.53             $2.82                  $3.06'),
      row(8, '5', '$15.00           $12.00                 $13.00     $3.53             $2.82                  $3.06'),
      row(9, '6+', '$21.00           $16.80                 $18.25     $5.29             $4.23                  $4.61'),
    ].join('\n');
    expect(parseWv(text)['8']).toEqual({ cash: 1500, wv: 1200, oos: 1300 });
    expect(parseWv(text)['9']).toEqual({ cash: 2100, wv: 1680, oos: 1825 });
    expect(() => parseWv(text.split('\n').filter((l) => !l.startsWith('     8 ')).join('\n'))).toThrow(/class 8/);
  });

  it('OTA: PIKEPASS and PlatePay per class; 0.00 is never a price; size-based PlatePay = SB Large for 5+ axles', () => {
    const r = (en: string, ex: string, pps: number, plate: number) => ({ entryName: en, exitName: ex, pikePassRate: pps, cashCashlessRate: plate, createdDate: '2026-11-12T10:16:57.64' });
    const plazas = { A: [[0, 0]], B: [[1, 1]] };
    const byClass = { 2: [r('A', 'B', 1, 2)], 3: [r('A', 'B', 3, 4)], 4: [r('A', 'B', 3, 4)], 5: [r('A', 'B', 22.12, 44.03)], 6: [r('A', 'B', 22.12, 0)] };
    const t = turnpikeRates(byClass, plazas);
    expect(t.loaded).toBe('2026-11-12');
    expect(t.rates.a?.b).toEqual({ pps: [100, 300, 300, 2212, 2212, 2212], plate: [200, 400, 400, 4403, null, null] });
    const sized = turnpikeRates({ ...byClass, 9: [r('A', 'B', 0, 20.64)] }, plazas);
    expect(sized.sized).toBe(true);
    expect(sized.rates.a?.b?.plate).toEqual([null, null, null, 2064, 2064, 2064]);
    expect(() => turnpikeRates({ ...byClass, 5: [r('A', 'C', 1, 1)] }, plazas)).toThrow(/"C" has no position/);
    expect(slugOf('US 66  / Bristow')).toBe('us-66-bristow');
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t1g.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const route = (k: string): Route => parseTrip(trips[k]!);
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = route(k);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.facility?.id, c.quote?.amount ?? null]);

// Recorded 2026-12-14 (tests/fixtures/valhalla-t1g.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
describe('T1-G corridors (recorded Valhalla truck routes)', () => {
  it('WV Turnpike, Princeton → Charleston: three mainline plazas', () => {
    expect(priced('wv-nb')).toEqual([['wv-turnpike', 13], ['wv-turnpike', 13], ['wv-turnpike', 13]]);
    expect(match('wv-nb', { agency: 'WV' }).known).toBe(36);
    expect(match('wv-nb', { payment: 'cash' }).known).toBe(45);
  });

  it('Kansas Turnpike, Wellington → Kansas City: one ticket 19 → 217; cashless per-mile rates from September 2026', () => {
    // owner's reference sheet (Class 3 & 5, 2026-12-16): five axles 19 → E, electronic $31.39, plate image $62.78
    const tag = match('ks-ne').charges.find((c) => c.facility?.id === 'kansas-turnpike')!;
    expect([tag.entry?.id, tag.exit?.id, tag.quote?.amount, tag.quote?.status]).toEqual(['19', '217', 31.39, 'verified']);
    expect(match('ks-ne', { transponder: 'k-tag' }).charges.find((c) => c.facility?.id === 'kansas-turnpike')?.quote?.amount).toBe(31.39);
    const cash = match('ks-ne', { payment: 'cash' });
    const t = cash.charges.find((c) => c.facility?.id === 'kansas-turnpike')!;
    expect(t.quote?.amount).toBe(62.78); // no cash any more: billed by plate
    expect(match('ks-ne', { payment: 'plate' }).charges.find((c) => c.facility?.id === 'kansas-turnpike')?.quote?.amount).toBe(62.78);
    expect(match('ks-ne', { axles: 3 }).charges.find((c) => c.facility?.id === 'kansas-turnpike')?.quote?.amount).toBe(14.81);
    // 6 axles: not in the 2026 sheet, so unpriced (never $0)
    const six = match('ks-ne', { axles: 6 }).charges.find((c) => c.facility?.id === 'kansas-turnpike')!;
    expect([six.quote?.amount, six.quote?.status]).toEqual([null, 'unavailable']);
    // before September 2026: the 2022 cash chart, transponder unpriced
    const june = Date.parse('2026-06-15T10:00:00-05:00');
    expect(match('ks-ne', { payment: 'cash', departure: june }).charges.find((c) => c.facility?.id === 'kansas-turnpike')?.quote?.amount).toBe(40);
    expect(match('ks-ne', { departure: june }).charges.find((c) => c.facility?.id === 'kansas-turnpike')?.quote?.amount).toBeNull();
    // the router flags I-70 east of the Eastern Terminal (217) to Kansas City as tolled (the maneuver through the terminal
    // plaza); the KTA chart has no plaza there: "No charge" as the exit plaza's maneuver (QA)
    expect(cash.charges.some((c) => c.kind === 'unidentified')).toBe(false);
    expect(cash.charges.find((c) => c.kind === 'no-charge')?.note).toMatch(/starts at exit 217, where the route leaves the Kansas Turnpike/);
    expect(cash.complete).toBe(true);
  });

  it('Oklahoma City → Joplin: Turner + Will Rogers; PIKEPASS, and E-ZPass billed PlatePay; no stray Tulsa tickets', () => {
    expect(priced('ok-i44', { transponder: 'pikepass' })).toEqual([['ota-turner', 22.12], ['ota-will-rogers', 22.12]]);
    expect(priced('ok-i44')).toEqual([['ota-turner', 44.03], ['ota-will-rogers', 44.03]]);
    const t = match('ok-i44', { transponder: 'k-tag' }).charges[0]!;
    expect([t.entry?.id, t.exit?.id]).toEqual(['i-35-kilpatrick-tpk', 'tulsa']);
  });

  it('Oklahoma City → Wichita Falls: H.E. Bailey end to end', () => {
    const p = priced('ok-heb', { transponder: 'pikepass' });
    expect(p[0]).toEqual(['ota-he-bailey', 16.34]);
    expect(priced('ok-heb')[0]).toEqual(['ota-he-bailey', 37.73]);
    // the router's last maneuver runs on into Texas from the turnpike's end (28 km of free I-44 flagged): the exit
    // plaza's maneuver, "No charge" (QA 2026-12-15)
    const rest = match('ok-heb').charges.slice(1);
    expect(rest.map((c) => c.kind)).toEqual(['no-charge']);
    expect(rest[0]!.note).toMatch(/where the route leaves the H\.E\. Bailey/);
    expect(match('ok-heb').complete).toBe(true);
  });
});
