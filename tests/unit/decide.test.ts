import { describe, expect, it } from 'vitest';
import { compareFactors, duel, pickRival, rankRoutes, type RouteFacts } from '../../src/routing/decide';
import { cellText, diffText, verdict } from '../../src/routing/verdict';

const H = 3600;
const MI = 1609.344;
// made-up routes, loosely shaped like three ways from southern California to Chicago
const base = (over: Partial<RouteFacts>): RouteFacts => ({
  index: 0, title: 'Route', weather: { score: 0, covered: 1, worst: null, where: null, when: null },
  cost: 640, tolls: 40, fuel: 600, seconds: 31 * H, arrive: null, meters: 2000 * MI, climbM: 12_000, ...over,
  tripS: over.tripS ?? over.seconds ?? 31 * H,
});
const north = base({ index: 0, title: 'I-80', weather: { score: 12, covered: 1, worst: 'Snow', where: 'Vail, CO', when: 'Mon 22:00' }, cost: 637, tolls: 54, fuel: 583, seconds: 31.3 * H, meters: 2001 * MI, climbM: 14_300 });
const south = base({ index: 1, title: 'I-40', cost: 650, tolls: 38, fuel: 612, seconds: 32.9 * H, meters: 2103 * MI, climbM: 11_600 });
const middle = base({ index: 2, title: 'I-35', weather: { score: 2, covered: 1, worst: 'Gusts 45 mph', where: 'Salina, KS', when: 'Tue 14:00' }, cost: 636, tolls: 21, fuel: 615, seconds: 32.87 * H, meters: 2110 * MI, climbM: 12_500 });

describe('picking the best route', () => {
  it('bad weather decides first, even against a faster, shorter route', () => {
    expect(duel(north, south)).toEqual({ winner: 1, by: 'weather' });
  });

  it('a small weather difference passes the decision on to time, then money', () => {
    // wind (2) against clear (0) is below the margin; $14 is above it
    expect(duel(south, middle)).toEqual({ winner: 2, by: 'cost' });
  });

  it('time comes before tolls and fuel: an hour sooner beats $150 less', () => {
    const quick = base({ index: 0, cost: 750 });
    expect(duel(quick, base({ index: 1, cost: 600, seconds: 32 * H }))).toEqual({ winner: 0, by: 'time' });
    // twenty minutes do not count: the money decides
    expect(duel(quick, base({ index: 1, cost: 600, seconds: 31 * H + 1200 }))).toEqual({ winner: 1, by: 'cost' });
  });

  it('the time is until it gets there: a rest break counts, not only the driving', () => {
    const a = base({ index: 0, seconds: 10.9 * H, tripS: 11.4 * H });
    expect(duel(a, base({ index: 1, cost: 500, seconds: 11.1 * H, tripS: 21.6 * H }))).toEqual({ winner: 0, by: 'time' });
  });

  it('then money, distance and climb, each only past its margin', () => {
    const a = base({ index: 0, cost: 600 });
    expect(duel(a, base({ index: 1, cost: 605, seconds: 31 * H + 1200 }))).toEqual({ winner: null, by: null });
    expect(duel(a, base({ index: 1, cost: 605, seconds: 32 * H }))).toEqual({ winner: 0, by: 'time' });
    expect(duel(a, base({ index: 1, cost: 600, meters: 2030 * MI }))).toEqual({ winner: 0, by: 'miles' });
    expect(duel(a, base({ index: 1, cost: 600, climbM: 13_000 }))).toEqual({ winner: 0, by: 'climb' });
  });

  it('skips what is not known yet: no forecast, tolls not priced, climb not measured', () => {
    const a = base({ index: 0, weather: null, cost: null, climbM: null });
    expect(duel(a, base({ index: 1, weather: { score: 20, covered: 1, worst: 'Snow', where: null, when: null }, seconds: 33 * H }))).toEqual({ winner: 0, by: 'time' });
    // a forecast that covers too little of the trip is not judged
    const short = base({ index: 1, weather: { score: 20, covered: 0.5, worst: 'Snow', where: null, when: null } });
    expect(duel(base({ index: 0 }), short)).toEqual({ winner: null, by: null });
  });

  it('ranks by routes beaten, ties in the router order', () => {
    // I-35's wind at one place is a small difference, and it costs $14 less than I-40: it beats both
    expect(rankRoutes([north, south, middle])).toEqual([2, 1, 0]);
    expect(rankRoutes([base({ index: 0 }), base({ index: 1 })])).toEqual([0, 1]);
  });

  it('compares with the route picked, else the selected one, else the runner-up', () => {
    expect(pickRival([1, 2, 0], 1, null)).toBe(2);
    expect(pickRival([1, 2, 0], 0, null)).toBe(0);
    expect(pickRival([1, 2, 0], 1, 0)).toBe(0);
    expect(pickRival([1, 2, 0], 1, 1)).toBe(2);
    expect(pickRival([1], 1, null)).toBeNull();
  });
});

describe('head to head in words', () => {
  it('says which to take, why, and the catch', () => {
    const v = verdict(south, north, 'imperial');
    expect(v.take).toBe(1);
    expect(v.lead).toBe('Take I-40 to miss the snow near Vail, CO (Mon 22:00).');
    expect(v.cost).toBe('The catch: arriving 1 h 36 m later, $13 more in tolls and fuel and 102 mi more.');
    expect(v.plus).toBe('Also: 8,858 ft less climbing.');
  });

  it('says when two routes are about the same', () => {
    expect(verdict(base({ index: 0 }), base({ index: 1, cost: 645 }), 'imperial')).toEqual({
      take: null, lead: 'These two are about the same. Either one is a good choice.', cost: '', plus: '',
    });
  });

  it('cells and differences', () => {
    const rows = compareFactors(south, north);
    expect(rows.map((r) => r.better)).toEqual(['a', 'b', 'b', 'b', 'a']);
    expect(cellText(north, 'weather', 'imperial')).toEqual({ main: 'Snow', sub: 'Vail, CO · Mon 22:00' });
    expect(cellText(south, 'weather', 'imperial')).toEqual({ main: 'Clear', sub: 'the whole way' });
    expect(cellText(base({ weather: null }), 'weather', 'imperial', true).main).toBe('Checking…');
    expect(cellText(south, 'cost', 'imperial')).toEqual({ main: '$650', sub: 'tolls $38 · fuel $612' });
    expect(cellText(base({ cost: null, tolls: null }), 'cost', 'imperial')).toEqual({ main: '$600 + tolls', sub: 'tolls not priced' });
    expect(cellText(base({ climbM: null }), 'climb', 'imperial').main).toBe('Measuring…');
    expect(cellText(base({ seconds: 14 * H, tripS: 24.5 * H, arrive: 'Tue 14:30' }), 'time', 'imperial')).toEqual({ main: '24 h 30 m', sub: 'there Tue 14:30' });
    expect(diffText(rows[1]!, 'a', 'imperial')).toBe('+1 h 36 m');
    expect(diffText(rows[1]!, 'b', 'imperial')).toBe('');
    expect(diffText(rows[0]!, 'b', 'imperial')).toBe('');
  });
});

describe('audit fixes, 2026-12-26 (made-up routes)', () => {
  it('a route trucks may not drive is never the best one, however fast', () => {
    const fast = base({ index: 0, title: 'I-95', seconds: 20 * H, banned: 'Example Tunnel' }), slow = base({ index: 1, title: 'I-81' });
    expect(duel(fast, slow)).toEqual({ winner: 1, by: 'banned' });
    expect(rankRoutes([fast, slow, base({ index: 2, seconds: 40 * H })]).at(-1)).toBe(0);
    expect(verdict(slow, fast, 'imperial').lead).toBe('Take I-81: trucks are not allowed on Example Tunnel on the other route.');
  });
  it('does not say "to miss the snow" when the better route has snow too', () => {
    const some = base({ index: 1, title: 'I-70', weather: { score: 4, covered: 1, worst: 'Snow', where: 'Limon, CO', when: 'Mon 20:00' } });
    expect(verdict(some, north, 'imperial').lead).toBe('Take I-70 for better weather.');
  });
  it('one toll without a price does not hide the ones that have one', () => {
    const c = cellText(base({ cost: null, tolls: null, partTolls: { usd: 60, unpriced: 1 } }), 'cost', 'imperial');
    expect(c).toEqual({ main: '$660 or more', sub: 'tolls $60 + 1 not priced · fuel $600' });
  });
});
