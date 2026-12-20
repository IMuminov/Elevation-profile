import { describe, expect, it } from 'vitest';
import { breakEvenExtraMiles, compare, fuelCost, netSavings, tripCost } from '../../src/tolls/economics';
import type { RouteTolls } from '../../src/tolls/match';
import { rankCandidates, savingsBounds } from '../../src/tolls/rank';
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
    knownMax: amount ?? 0,
    ranged: 0,
    prohibited: [],
    complete: amount != null,
    unpriced: amount == null ? 1 : 0,
  });
  /** one dynamically priced charge with a published min–max */
  const ranged = (min: number, max: number): RouteTolls => ({
    charges: [{ kind: 'point', facility: null, direction: 'eastbound', from: 0, to: 1, names: [], quote: { amount: min, max, status: 'verified', payLabel: 'E-ZPass', version: null } }],
    known: min,
    knownMax: max,
    ranged: 1,
    prohibited: [],
    complete: true,
    unpriced: 0,
  });
  const none: RouteTolls = { charges: [], known: 0, knownMax: 0, ranged: 0, prohibited: [], complete: true, unpriced: 0 };
  const checked = { free: true, checked: true, suspect: [] };

  it('compares terrain predictions only for a complete set and keeps unknown tolls separate', () => {
    const routes=[r(400,6),r(430,6.5)];
    const estimate=(route: Route) => route===routes[0] ? 40 : 60;
    const modeled=rankCandidates(routes,[priced(20),none],[null,checked],0,f,estimate);
    expect(modeled.best).toBe(0);
    expect(modeled.rows[1]?.savings).toBe(-60);
    expect(modeled.rows[0]?.modeledGallons).toBe(40);
    expect(rankCandidates(routes,[priced(20),none],[null,checked],0,f,x=>x===routes[0]?40:null).best).toBe(1);
    expect(rankCandidates(routes,[priced(null),none],[null,checked],0,f,estimate).rows[0]?.trip).toBeNull();
  });

  it('ranks only fully priced routes and states the tradeoff', () => {
    const res = rankCandidates([r(400, 6), r(430, 6.5)], [priced(20), none], [null, checked], 0, f);
    expect(res.best).toBe(1);
    expect(res.rows[1]!.savings).toBeCloseTo(4, 10);
    expect(res.rows[1]!.tradeoff).toBe('+30 mi, +30 min; saves $4');
    expect(res.rows[1]!.tollKind).toBe('free');
    expect(res.rows[0]!.trip).toBeCloseTo(400 / 7.5 * 4 + 20, 10);
  });
  it('the alternative still paying $5 costs $1 more', () => {
    const res = rankCandidates([r(400, 6), r(430, 6.5)], [priced(20), priced(5)], [null, null], 0, f);
    expect(res.best).toBe(0);
    expect(res.rows[1]!.tradeoff).toBe('+30 mi, +30 min; costs $1 more');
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
    expect(shorter.rows[1]!.tradeoff).toBe('−30 mi, −30 min; saves at least $16');
    // and an unpriced candidate that is longer than a fully priced free route costs at least the extra fuel
    const unpricedAlt = rankCandidates([r(400, 6), r(430, 6.5)], [none, priced(null)], [checked, null], 0, f);
    expect(unpricedAlt.rows[1]!.tradeoff).toBe('+30 mi, +30 min; costs at least $16 more');
    const both = rankCandidates([r(400, 6), r(430, 6.5)], [priced(null), priced(null)], [null, null], 0, f);
    expect(both.rows[1]!.tradeoff).toMatch(/cost difference unknown/);
  });
  it('dynamic pricing: a range is never ranked as exact, but its maximum gives a provable bound', () => {
    // same distance; selected pays $20, the candidate's express lanes cost $5–$12: saves at least $8
    const res = rankCandidates([r(400, 6), r(400, 6)], [priced(20), ranged(5, 12)], [null, null], 0, f);
    expect(res.rows[1]!.tollKind).toBe('range');
    expect(res.rows[1]!.trip).toBeNull();
    expect(res.rows[1]!.tolls).toBe(5);
    expect(res.rows[1]!.tollsMax).toBe(12);
    expect(res.rows[1]!.tradeoff).toBe('±0.0 mi, ±0 min; saves at least $8');
    expect(res.best).toBeNull();
    // a range straddling the selected price proves nothing
    const straddle = rankCandidates([r(400, 6), r(400, 6)], [priced(20), ranged(15, 30)], [null, null], 0, f);
    expect(straddle.rows[1]!.tradeoff).toMatch(/cost difference unknown/);
    // a ranged selected route against a dearer exact one: the candidate costs at least max − its price more
    const dearer = rankCandidates([r(400, 6), r(400, 6)], [ranged(5, 12), priced(20)], [null, null], 0, f);
    expect(dearer.rows[1]!.tradeoff).toBe('±0.0 mi, ±0 min; costs at least $8 more');
  });
  it('savingsBounds: lower bound needs the candidate maximum, upper bound the selected maximum', () => {
    expect(savingsBounds([100, 100], [80, 90])).toEqual({ lo: 10, hi: 20 });
    expect(savingsBounds([100, null], [80, 90])).toEqual({ lo: 10, hi: null });
    expect(savingsBounds([100, 100], [80, null])).toEqual({ lo: null, hi: 20 });
  });
  it('a facility trucks may not use blocks the ranking', () => {
    const t: RouteTolls = { ...priced(null), prohibited: ['I-95 Express'] };
    const res = rankCandidates([r(400, 6), r(430, 6.5)], [t, none], [null, checked], 0, f);
    expect(res.rows[0]!.tollKind).toBe('prohibited');
    expect(res.rows[0]!.trip).toBeNull();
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
    const { pickSource } = await import('../../src/ui/tollDetails');
    const nj = [2, 3, 4, 5, 6].map((c) => ({ title: `NJ Turnpike 2026 toll schedule, class ${c}` }));
    expect(pickSource(nj, 5, 'E-ZPass')!.title).toMatch(/class 5$/);
    expect(pickSource(nj, 7, 'E-ZPass')!.title).toMatch(/class 6$/);
    const pa = [{ title: 'PA 2026 E-ZPass toll schedule' }, { title: 'PA 2026 Toll By Plate toll schedule' }];
    expect(pickSource(pa, 5, 'E-ZPass')!.title).toMatch(/E-ZPass/);
    expect(pickSource(pa, 5, 'Toll By Plate')!.title).toMatch(/Plate/);
  });
});
