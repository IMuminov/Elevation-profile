import { describe, expect, it } from 'vitest';
import { breakEvenExtraMiles, compare, fuelCost, netSavings, tripCost } from '../../src/tolls/economics';
import type { RouteTolls } from '../../src/tolls/match';
import { rankCandidates } from '../../src/tolls/rank';
import type { Route } from '../../src/types';

const f = { dieselPrice: 4, mpg: 7.5 };

describe('toll detour economics', () => {
  it('avoiding a $20 toll with 30 extra miles costs $16 extra fuel and saves $4; break-even 37.5 mi', () => {
    const extraFuel = fuelCost(30, f);
    expect(extraFuel).toBeCloseTo(16, 10);
    const base = 400;
    const selected = tripCost(base, 20, f);
    const avoid = tripCost(base + 30, 0, f);
    expect(netSavings(selected, avoid)).toBeCloseTo(4, 10);
    expect(breakEvenExtraMiles(20, f)).toBeCloseTo(37.5, 10);
  });
  it('if the alternative still pays $5 in tolls it costs $1 more than the original', () => {
    const selected = tripCost(400, 20, f);
    const alt = tripCost(430, 5, f);
    expect(netSavings(selected, alt)).toBeCloseTo(-1, 10);
  });
  it('compare() reports savings only when both routes are fully priced', () => {
    const sel = { miles: 400, hours: 6, tolls: 20, complete: true };
    const avoid = { miles: 430, hours: 6.6, tolls: 0, complete: true };
    const c = compare(sel, avoid, f);
    expect(c.savings).toBeCloseTo(4, 10);
    expect(c.extraMiles).toBe(30);
    expect(c.extraHours).toBeCloseTo(0.6, 10);
    expect(c.breakEvenMiles).toBeCloseTo(37.5, 10);
    expect(compare(sel, { ...avoid, complete: false }, f).savings).toBeNull();
    expect(compare({ ...sel, complete: false }, avoid, f).breakEvenMiles).toBeNull();
  });
  it('keeps intermediates unrounded', () => {
    expect(fuelCost(1, { dieselPrice: 3.999, mpg: 7.3 })).toBe(3.999 / 7.3);
  });
});

describe('rankCandidates', () => {
  const MI = 1609.344;
  const r = (mi: number, h: number): Route => ({ coordinates: [[0, 0], [1, 1]], distance: mi * MI, duration: h * 3600, provider: 'valhalla', tollRuns: [] });
  const priced = (amount: number | null): RouteTolls => ({
    charges: [{ kind: 'ticket', facility: null, direction: 'eastbound', from: 0, to: 1, names: [], quote: amount == null ? null : { amount, status: 'verified', payLabel: 'E-ZPass', version: null } }],
    known: amount ?? 0,
    complete: amount != null,
    unpriced: amount == null ? 1 : 0,
  });
  const none: RouteTolls = { charges: [], known: 0, complete: true, unpriced: 0 };
  const checked = { free: true, checked: true, suspect: [] };

  it('ranks only fully priced routes and states the tradeoff', () => {
    const res = rankCandidates([r(400, 6), r(430, 6.5)], [priced(20), none], [null, checked], 0, f);
    expect(res.best).toBe(1);
    expect(res.rows[1]!.savings).toBeCloseTo(4, 10);
    expect(res.rows[1]!.tradeoff).toBe('+30 mi, +30 min; saves $4.00');
    expect(res.rows[1]!.tollKind).toBe('free');
    expect(res.rows[0]!.trip).toBeCloseTo(400 / 7.5 * 4 + 20, 10);
  });
  it('the alternative still paying $5 costs $1 more', () => {
    const res = rankCandidates([r(400, 6), r(430, 6.5)], [priced(20), priced(5)], [null, null], 0, f);
    expect(res.best).toBe(0);
    expect(res.rows[1]!.tradeoff).toBe('+30 mi, +30 min; costs $1.00 more');
  });
  it('an unpriced charge is never counted as $0 and blocks the ranking', () => {
    const res = rankCandidates([r(400, 6), r(430, 6.5)], [priced(null), none], [null, checked], 0, f);
    expect(res.rows[0]!.trip).toBeNull();
    expect(res.rows[0]!.tollKind).toBe('partial');
    expect(res.best).toBeNull();
    expect(res.note).toMatch(/Fewer than two/);
    // the unpriced selected route costs at least its fuel: a longer free detour proves nothing either way
    expect(res.rows[1]!.tradeoff).toMatch(/cost difference unknown/);
    // ...but a shorter free route certainly saves at least the fuel difference
    const shorter = rankCandidates([r(400, 6), r(370, 5.5)], [priced(null), none], [null, checked], 0, f);
    expect(shorter.rows[1]!.tradeoff).toBe('−30 mi, −30 min; saves at least $16.00');
    // and an unpriced candidate that is longer than a fully priced free route costs at least the extra fuel
    const unpricedAlt = rankCandidates([r(400, 6), r(430, 6.5)], [none, priced(null)], [checked, null], 0, f);
    expect(unpricedAlt.rows[1]!.tradeoff).toBe('+30 mi, +30 min; costs at least $16.00 more');
    const both = rankCandidates([r(400, 6), r(430, 6.5)], [priced(null), priced(null)], [null, null], 0, f);
    expect(both.rows[1]!.tradeoff).toMatch(/cost difference unknown/);
  });
  it('a toll-free claim outside tariff coverage is not "free"', () => {
    const res = rankCandidates([r(400, 6)], [none], [{ free: true, checked: false, suspect: [] }], 0, f);
    expect(res.rows[0]!.tollKind).toBe('free-unverified');
    expect(res.rows[0]!.trip).toBeNull();
    expect(res.note).toMatch(/Only one route/);
  });
  it('no toll data from the provider', () => {
    expect(rankCandidates([r(400, 6)], [null], [null], 0, f).rows[0]!.tollKind).toBe('unknown');
  });
});

describe('pickSource', () => {
  it('cites the schedule for the vehicle class and payment actually used', async () => {
    const { pickSource } = await import('../../src/ui/tollPanel');
    const nj = [2, 3, 4, 5, 6].map((c) => ({ title: `NJ Turnpike 2026 toll schedule, class ${c}` }));
    expect(pickSource(nj, 5, 'E-ZPass')!.title).toMatch(/class 5$/);
    expect(pickSource(nj, 7, 'E-ZPass')!.title).toMatch(/class 6$/);
    const pa = [{ title: 'PA 2026 E-ZPass toll schedule' }, { title: 'PA 2026 Toll By Plate toll schedule' }];
    expect(pickSource(pa, 5, 'E-ZPass')!.title).toMatch(/E-ZPass/);
    expect(pickSource(pa, 5, 'Toll By Plate')!.title).toMatch(/Plate/);
  });
});
