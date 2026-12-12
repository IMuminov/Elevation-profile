import { describe, expect, it } from 'vitest';
import { TRIP } from '../../../src/config';
import { parseFillups } from '../../../src/fuel/fillups';
import { mpgSeries, pricePairs } from '../../../src/fuel/fillupSeries';

const rec = (id: string, when: string, odometer: number | null, gallons = 100, over: Record<string, unknown> = {}) => ({
  id, gallons, pricePerGal: 3.4, odometer, when, whenIsNow: false, location: { lat: null, lng: null, label: `P${id}` }, addedAt: '', ...over,
});
const k = TRIP.link.groundMilesPerDashMile;

describe('mpgSeries', () => {
  it('one point per interval with trip miles, oldest first, on ground miles over the later fill-up', () => {
    // trip counter: each reading is the dash miles since the fill-up before it
    const f = parseFillups([rec('a', '2026-12-01T08:00', 1000), rec('b', '2026-12-03T08:00', 700, 100), rec('c', '2026-12-06T08:00', 600, 80)]);
    const s = mpgSeries(f);
    expect(s.map((p) => p.id)).toEqual(['b', 'c']);
    expect(s[0]!.mpg).toBeCloseTo((700 * k) / 100, 6);
    expect(s[1]!.mpg).toBeCloseTo((600 * k) / 80, 6);
    expect(s[1]!.span).toBe('Dec 3 → Dec 6');
  });
  it('leaves out intervals without trip miles, with a 0 or a total-odometer reading, or implausible', () => {
    const f = parseFillups([
      rec('a', '2026-12-01T08:00', 1000), rec('b', '2026-12-02T08:00', null), rec('c', '2026-12-03T08:00', 0),
      rec('d', '2026-12-04T08:00', 812_345), rec('e', '2026-12-05T08:00', 50, 100), rec('f', '2026-12-06T08:00', 650, 100),
    ]);
    // a→b no reading; b→c 0; c→d a total odometer; d→e 50 mi on 100 gal (too low); e→f fine
    expect(mpgSeries(f).map((p) => p.id)).toEqual(['f']);
  });
  it('is empty for fewer than two fill-ups', () => {
    expect(mpgSeries(parseFillups([rec('a', '2026-12-01', 1000)]))).toEqual([]);
  });
});

describe('pricePairs', () => {
  it('only fill-ups with a pump price, newest first, with what the discount saved', () => {
    const f = parseFillups([
      rec('a', '2026-12-01T08:00', null, 100, { retailPerGal: 3.9 }), rec('b', '2026-12-03T08:00', null),
      rec('c', '2026-12-05T08:00', null, 50, { retailPerGal: 3.3 }),
    ]);
    const p = pricePairs(f);
    expect(p.map((x) => x.id)).toEqual(['c', 'a']);
    expect(p[1]!.savedUsd).toBeCloseTo(50, 6);
    expect(p[0]!.savedUsd).toBeCloseTo(-5, 6); // the pump was cheaper
    expect(p[1]!.place).toBe('Pa');
  });
});
