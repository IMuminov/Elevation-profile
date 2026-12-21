// Each truck's dash → ground factor (made-up fill-ups).
import { describe, expect, it } from 'vitest';
import { dashFactorAt } from '../../../src/fuel/dashMiles';
import { parseFillups, type Fillup } from '../../../src/fuel/fillups';
import { fillupIntervals, groundMiles } from '../../../src/trip/intervals';

const OLD = 33 / 34.5, NEW = 106 / 105.1;
const fill = (id: string, when: string, odometer: number, over: Record<string, unknown> = {}): Fillup =>
  parseFillups([{ id, gallons: 100, pricePerGal: 4, totalUsd: 400, odometer, when, whenIsNow: false, tz: 'America/Chicago', location: {}, addedAt: when, ...over }])[0]!;

describe('dash miles → ground miles', () => {
  it('changes with the truck, at 1 PM on Dec 19', () => {
    expect(dashFactorAt('2026-12-19T12:59')).toBe(OLD);
    expect(dashFactorAt('2026-12-19T13:00')).toBe(NEW);
    expect(dashFactorAt(null)).toBe(OLD);
  });
  it('the milepost check: 105.1 on the new dash is 106 miles', () => {
    expect(groundMiles(fill('n', '2026-12-20T09:00', 105.1))).toBeCloseTo(106, 9);
    expect(groundMiles(fill('o', '2026-12-18T09:00', 345))).toBeCloseTo(330, 9);
  });
  it('a fill-up saved with Now is read on the clock where it was filled', () => {
    // 18:30 UTC is 12:30 in Chicago (the truck before) and 13:30 in New York
    const now = (tz: string) => groundMiles(fill('w', '2026-12-19T18:30:00Z', 100, { whenIsNow: true, tz }));
    expect(now('America/Chicago')).toBeCloseTo(100 * OLD, 9);
    expect(now('America/New_York')).toBeCloseTo(100 * NEW, 9);
  });
  it('the measured MPG uses it', () => {
    const [i] = fillupIntervals([fill('a', '2026-12-20T09:00', 50), fill('b', '2026-12-21T09:00', 700)], [], 'America/Chicago', []);
    expect(i!.mpg).toBeCloseTo((700 * NEW) / 100, 9);
  });
});
