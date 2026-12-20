import { describe, expect, it } from 'vitest';
import { compareRows, routeTitle, tollShort, totalShort } from '../../src/tolls/compareView';
import type { RouteTolls } from '../../src/tolls/match';
import { rankCandidates, type CandidateRow } from '../../src/tolls/rank';
import type { Route } from '../../src/types';

const MI = 1609.344;
const f = { dieselPrice: 4, mpg: 8 };
const r = (mi: number, h: number, over: Partial<Route> = {}): Route => ({ coordinates: [[0, 0], [1, 1]], distance: mi * MI, duration: h * 3600, provider: 'valhalla', tollRuns: [], ...over });
const priced = (amount: number | null): RouteTolls => ({
  charges: [{ kind: 'ticket', facility: null, direction: 'eastbound', from: 0, to: 1, names: [], quote: amount == null ? null : { amount, status: 'verified', payLabel: 'E-ZPass', version: null } }],
  known: amount ?? 0, knownMax: amount ?? 0, ranged: 0, prohibited: [], complete: amount != null, unpriced: amount == null ? 1 : 0,
});
const none: RouteTolls = { charges: [], known: 0, knownMax: 0, ranged: 0, prohibited: [], complete: true, unpriced: 0 };
const checked = { free: true, checked: true, suspect: [] };

describe('compareRows', () => {
  // 800 mi with $190 of tolls against 840 mi with none: fuel $400 and $420
  const routes = [r(800, 12.5, { summary: 'I-80, I-76' }), r(840, 13.25, { candidate: 'avoid-tolls' })];
  const rk = (selected: number) => rankCandidates(routes, [priced(190), none], [null, checked], selected, f);

  it('names, prices and badges every route', () => {
    const rows = compareRows(rk(0), 0, 'imperial');
    expect(rows.map((x) => x.title)).toEqual(['I-80, I-76', 'Avoids tolls']);
    expect(rows[0]).toMatchObject({ selected: true, facts: '800 mi · 12 h 30 m', parts: 'Fuel $400 · Tolls $190', total: '$590', badges: ['Fastest'], money: null, time: null });
    expect(rows[1]).toMatchObject({ selected: false, parts: 'Fuel $420 · Tolls none', total: '$420', badges: ['Cheapest', 'No tolls'] });
  });
  it('marks the route with the best weather when there is one', () => {
    expect(compareRows(rk(0), 0, 'imperial', 0)[0]!.badges).toEqual(['Fastest', 'Best weather']);
    expect(compareRows(rk(0), 0, 'imperial', 1)[1]!.badges).toEqual(['Cheapest', 'No tolls', 'Best weather']);
    expect(compareRows(rk(0), 0, 'imperial', null).flatMap((x) => x.badges)).not.toContain('Best weather');
  });
  it('says the difference from the selected route in money and time', () => {
    const rows = compareRows(rk(0), 0, 'imperial');
    expect(rows[1]!.money).toEqual({ text: '$170 less', tone: 'ok' });
    expect(rows[1]!.time).toEqual({ text: '45 min longer', tone: 'bad' });
    const other = compareRows(rk(1), 1, 'imperial');
    expect(other[0]!.money).toEqual({ text: '$170 more', tone: 'bad' });
    expect(other[0]!.time).toEqual({ text: '45 min shorter', tone: 'ok' });
    expect(other[1]!.money).toBeNull();
  });
  it('an unpriced toll is "at least", never a made-up saving', () => {
    const rkU = rankCandidates([r(800, 12), r(770, 11.5)], [priced(null), none], [null, checked], 0, f);
    const rows = compareRows(rkU, 0, 'imperial');
    expect(rows[0]!.total).toBe('$400+');
    expect(rows[1]!.money).toEqual({ text: 'at least $15 less', tone: 'ok' });
    const both = compareRows(rankCandidates([r(800, 12), r(830, 12)], [priced(null), priced(null)], [null, null], 0, f), 0, 'imperial');
    expect(both[1]!.money).toBeNull();
    expect(both[1]!.time).toEqual({ text: 'Same time', tone: 'muted' });
  });
  it('one route has no badges', () => {
    const one = compareRows(rankCandidates([routes[0]!], [priced(190)], [null], 0, f), 0, 'imperial');
    expect(one[0]!.badges).toEqual([]);
  });
});

describe('short figures', () => {
  const row = (over: Partial<CandidateRow>): CandidateRow =>
    ({ index: 1, route: r(10, 1), tollKind: 'priced', tolls: 94.15, tollsMax: 94.15, unpriced: 0, estimated: 0, fuel: 100, trip: 194.15, ...over }) as CandidateRow;
  it('tolls', () => {
    expect(tollShort(row({}))).toBe('$94');
    expect(tollShort(row({ estimated: 1 }))).toBe('≈ $94');
    expect(tollShort(row({ tollKind: 'range', tollsMax: 120 }))).toBe('$94–$120');
    expect(tollShort(row({ tollKind: 'partial' }))).toBe('$94+');
    expect(tollShort(row({ tollKind: 'free' }))).toBe('None');
    expect(tollShort(row({ tollKind: 'unknown' }))).toBe('—');
  });
  it('totals', () => {
    expect(totalShort(row({}))).toBe('$194');
    expect(totalShort(row({ tollKind: 'range', tollsMax: 120, trip: null }))).toBe('$194–$220');
    expect(totalShort(row({ tollKind: 'partial', trip: null }))).toBe('$194+');
  });
  it('titles fall back to a number', () => {
    expect(routeTitle(row({}))).toBe('Route 2');
    expect(routeTitle(row({ route: r(10, 1, { summary: 'I-70', candidate: 'avoid-tolls' }) }))).toBe('I-70 · avoids tolls');
  });
});
