// Everything a screen shows, and the facts: made-up data.
import { describe, expect, it } from 'vitest';
import { clockText, fact, localClock } from '../../../src/driver/facts/kit';
import { longestRunS } from '../../../src/driver/facts/driving';
import { mostIn24h } from '../../../src/driver/facts/pace';
import { computeDriving } from '../../../src/driver/view';
import { labelText } from '../../../src/driver/words';
import { track } from './kit';
import { history } from './made';

const quiet = async (): Promise<void> => {};

describe('a fact', () => {
  const spec = { id: 'x', label: 'X', unit: 's' as const, value: 60, say: () => 'A minute.' };
  it('says how many loads it is from, or that it is not learned yet', () => {
    expect(fact({ ...spec, count: 4 })).toMatchObject({ text: 'A minute. From 4 loads.', value: 60, learned: true });
    expect(fact({ ...spec, count: 1 })).toMatchObject({ text: 'Not learned yet (1 of 3).', value: null, learned: false });
    expect(fact({ ...spec, value: null, count: 5 }).text).toBe('Not learned yet.');
  });
  it('does its own arithmetic', () => {
    expect(mostIn24h(track([[60, 60]]))).toBeCloseTo(60 * 1609.344, 0);
    expect(longestRunS(track([[60, 60], [20, 0], [30, 60]]), [{ startTs: track([[60, 60]])[59]!.t1, endTs: track([[60, 60]])[59]!.t1 + 20 * 60_000, lng: 0, lat: 0 }])).toBe(3600);
    expect(clockText(13 * 3600 + 300)).toBe('1:05 PM');
    expect(localClock()(Date.parse('2026-03-02T14:30:00Z'), 'America/Chicago')).toBe(8.5 * 3600);
  });
});

describe('computeDriving', () => {
  it('gives every group, plain words and no judgments below the minimum', async () => {
    const d = await computeDriving({ ...history(6), yieldFn: quiet });
    expect(d.facts.map((g) => g.id)).toEqual(['tightness', 'pace', 'speed', 'driving', 'stops', 'facility', 'onTime', 'spare', 'between', 'idle', 'fuel']);
    const all = d.facts.flatMap((g) => g.facts);
    expect(all.find((f) => f.id === 'moving')).toMatchObject({ learned: true, count: 6 });
    expect(all.find((f) => f.id === 'gapHours')!.text).toBe('Not learned yet (0 of 3).');
    expect(d.onTime.size).toBe(6);
    expect(d.weekOnTime.get('w0')).toBeDefined();
    const words = [...all.map((f) => `${f.label} ${f.text}`), ...[...d.onTime.values()].map((r) => r.text), ...[...d.labels.values()].map((l) => labelText(l, 'imperial').detail)].join(' ');
    expect(words).not.toMatch(/percentile|backtest|\bmodel\b|\bbias\b|NaN|undefined|null|Infinity/i);
  });
  it('predicts loads not finished, and copes with nothing', async () => {
    const i = history(6);
    const booked = { ...i.model.trips[5]!, id: 'next', status: 'booked' as const, pickup: { arrive: null, depart: null }, delivery: { arrive: null, depart: null }, load: { ...i.model.trips[5]!.load, id: 'next' } };
    const d = await computeDriving({ ...i, model: { ...i.model, trips: [...i.model.trips, booked] }, yieldFn: quiet });
    expect(d.predictions.get('next')!.earliestTs).not.toBeNull();
    const empty = await computeDriving({ ...i, model: { trips: [], gaps: [], profiles: {}, track: null }, bands: null, yieldFn: quiet });
    expect(empty.facts.flatMap((g) => g.facts).filter((f) => f.learned)).toEqual([]);
  });
});
