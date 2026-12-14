import { describe, expect, it } from 'vitest';
import { iccRates, NODES, tripCents, videoCents } from '../../scripts/tolls/ops/mdta-icc.mjs';
import { quote } from '../../src/tolls/tariff';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T1-F3: MDTA Intercounty Connector. Per-mile rates from the ICC page and the 2015 notice, read 2026-12-14.
type Rates = Record<string, Record<string, Record<string, number[]>>>;
const rates = () => iccRates() as Rates;
const facilities = allFacilities();
const icc = facilities.find((f) => f.id === 'mdta-icc')!;
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-14T10:00:00-05:00') };
const at = (iso: string, entry: string, exit: string, o: Partial<TollOptions> = {}) =>
  quote(icc, entry, exit, { ...base, ...o }, Date.parse(iso));

describe('ICC per-mile tolls', () => {
  it('rounds up to the cent and applies the minimum of 2 miles or $0.40', () => {
    expect(tripCents(17.52, 22)).toBe(386);
    expect(tripCents(17.52, 17)).toBe(298);
    expect(tripCents(17.52, 7)).toBe(123);
    expect(tripCents(0.5, 7)).toBe(40);
    expect(tripCents(0.5, 22)).toBe(44);
  });
  it('5 axles pay 6 × the 2-axle rate; 6+ axles 7.5 ×; video toll is 1.5 × base (at least +$1, at most +$15)', () => {
    const r = rates()['2']!['US 1']!;
    expect(r['ez-peak']).toEqual([386, 771, 1157, 2313, 2891, 2891]);
    expect(r['video-peak']![3]).toBe(3470);
    expect(videoCents(40)).toBe(140);
    expect(videoCents(40000)).toBe(41500);
  });
  it('is symmetric and ordered: every pair priced both ways, longer trips cost more', () => {
    const r = rates();
    expect(Object.keys(r)).toHaveLength(NODES.length);
    expect(r['US 1']!['2']).toEqual(r['2']!['US 1']);
    expect(r['8']!['19']!['ez-off']![3]!).toBeLessThan(r['3']!['19']!['ez-off']![3]!);
  });
});

describe('ICC quotes', () => {
  it('Peak Mon–Fri 6–9 am and 4–7 pm, Off-Peak midday, Overnight 11 pm–5 am; weekends off-peak', () => {
    const a = (iso: string) => at(iso, '8', '19').amount;
    expect(a('2026-12-14T07:00:00-05:00')).toBe(a('2026-12-14T17:00:00-05:00'));
    expect(a('2026-12-14T07:00:00-05:00')).toBeGreaterThan(a('2026-12-14T12:00:00-05:00')!);
    expect(a('2026-12-14T12:00:00-05:00')).toBeGreaterThan(a('2026-12-14T23:30:00-05:00')!);
    expect(a('2026-12-12T07:00:00-05:00')).toBe(a('2026-12-14T12:00:00-05:00'));
  });
  it('is quoted as an estimate with its note, in both directions, for plate and cash as video', () => {
    const q = at('2026-12-14T10:00:00-05:00', 'US 1', '2');
    expect(q.status).toBe('estimated');
    expect(q.amount).toBe(17.88); // 17.52 mi × $1.02 (5 axles, off-peak) = 17.8704, rounded up
    expect(at('2026-12-14T10:00:00-05:00', '2', 'US 1', { payment: 'plate' }).amount).toBeGreaterThan(q.amount!);
  });
});
