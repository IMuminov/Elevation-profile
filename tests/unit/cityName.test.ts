import { describe, expect, it } from 'vitest';
import { stateCode } from '../../src/geocode/states';
import { createCityTracker, fitPlace, shortPlace } from '../../src/live/cityName';
import type { LngLat } from '../../src/types';

describe('stateCode', () => {
  it('maps names and keeps codes', () => {
    expect(stateCode('Ohio')).toBe('OH');
    expect(stateCode('New Jersey')).toBe('NJ');
    expect(stateCode('wi')).toBe('WI');
    expect(stateCode('Ontario')).toBeNull();
    expect(stateCode(null)).toBeNull();
  });
});

describe('shortPlace', () => {
  it('is City, ST', () => expect(shortPlace({ city: 'Toledo', state: 'Ohio' })).toBe('Toledo, OH'));
  it('falls back to locality, district, then county', () => {
    expect(shortPlace({ locality: 'Elm Grove', state: 'Wisconsin' })).toBe('Elm Grove, WI');
    expect(shortPlace({ county: 'Lorain County', state: 'Ohio' })).toBe('Lorain Co., OH');
  });
  it('drops an unknown state and is null with nothing to name', () => {
    expect(shortPlace({ city: 'Windsor', state: 'Ontario' })).toBe('Windsor');
    expect(shortPlace({ state: 'Ohio' })).toBeNull();
  });
});

describe('createCityTracker', () => {
  const MI = 0.0145; // ≈ 1.6 km of latitude
  function setup(names: Array<string | null>) {
    let t = 0;
    const shown: string[] = [];
    const asked: LngLat[] = [];
    const tracker = createCityTracker({
      lookup: async (at) => { asked.push(at); return names.shift() ?? null; },
      onChange: (n) => shown.push(n),
      minMoveM: 1500, minGapMs: 15_000, now: () => t,
    });
    return { tracker, shown, asked, tick: (ms: number) => { t += ms; } };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('asks at once, then only after moving far enough and long enough', async () => {
    const { tracker, asked, tick } = setup(['A, OH', 'A, OH', 'B, OH']);
    tracker.update([-83, 41]); await flush();
    expect(asked).toHaveLength(1);
    tick(60_000); tracker.update([-83, 41 + MI / 4]); await flush(); // long enough, too close
    expect(asked).toHaveLength(1);
    tick(1_000); tracker.update([-83, 41 + MI]); await flush(); // far enough, long enough: asks
    expect(asked).toHaveLength(2);
    tick(2_000); tracker.update([-83, 41 + 2 * MI]); await flush(); // far, but asked a moment ago
    expect(asked).toHaveLength(2);
    tick(20_000); tracker.update([-83, 41 + 2 * MI]); await flush();
    expect(asked).toHaveLength(3);
  });
  it('announces a name only when it is new, and keeps the old one when nothing is found', async () => {
    const { tracker, shown, tick } = setup(['A, OH', 'A, OH', null, 'B, OH']);
    for (let i = 0; i < 4; i++) { tracker.update([-83, 41 + i * MI]); await flush(); tick(20_000); }
    expect(shown).toEqual(['A, OH', 'B, OH']);
    expect(tracker.current()).toBe('B, OH');
  });
  it('does not ask while an answer is pending, and reset forgets the place', async () => {
    let release: (v: string) => void = () => undefined;
    const asked: LngLat[] = [];
    const shown: string[] = [];
    const tr = createCityTracker({ lookup: (at) => { asked.push(at); return new Promise<string>((r) => { release = r; }); }, onChange: (n) => shown.push(n), minMoveM: 0, minGapMs: 0, now: () => 0 });
    tr.update([-83, 41]); tr.update([-82, 42]);
    expect(asked).toHaveLength(1);
    tr.reset(); release('Late, OH'); await flush();
    expect(shown).toEqual([]); // an answer for a stopped drive is dropped
    expect(tr.current()).toBeNull();
  });
});

describe('fitPlace', () => {
  const width = (t: string) => t.length * 10;
  it('keeps a name that fits', () => expect(fitPlace('Toledo, OH', 100, width)).toBe('Toledo, OH'));
  it('cuts the city and keeps the state', () => {
    expect(fitPlace('Elizabethtown, PA', 100, width)).toBe('Eliza…, PA');
    expect(fitPlace('Elizabethtown, PA', 100, width).length * 10).toBeLessThanOrEqual(100);
  });
  it('drops the state only when even a short city cannot fit with it', () => {
    expect(fitPlace('Elizabethtown, PA', 60, width)).toBe('Eliza…');
    expect(fitPlace('Elizabethtown, PA', 20, width)).toBe('Eli…');
  });
  it('handles a name without a state', () => expect(fitPlace('Windsor Heights', 80, width)).toBe('Windsor…'));
});
