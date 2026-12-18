import { describe, expect, it } from 'vitest';
import { FINANCE, TRIP } from '../../../src/config';
import { parseFillups } from '../../../src/fuel/fillups';
import { planningFuel, planningText } from '../../../src/fuel/measuredMpg';

// Made-up fill-ups shaped like the bot's, as the website receives them (every value is invented). One is a partial
// fill and one has map-measured trip miles: the flags the bot serves on such fill-ups.
const loc = (lat: number | null, lng: number | null, label: string | null = null) => ({ lat, lng, label });
const REAL = [
  { id: 'F1700000000007', gallons: 80.5, pricePerGal: 4.05, odometer: 500, engineMinutes: 1000, when: '2026-11-28T05:40:00.000Z', whenIsNow: true, tz: 'America/Denver', location: loc(39.06, -108.55) },
  { id: 'F1700000000002', partial: true, gallons: 21.5, pricePerGal: 4.79, odometer: null, when: '2026-11-22T09:15', whenIsNow: false, tz: 'America/New_York', location: loc(40.27, -76.88, 'Harrisburg, PA') },
  { id: 'S000123-20261122', gallons: 160, pricePerGal: 3.95, odometer: null, when: '2026-11-22', whenIsNow: false, tz: 'America/New_York', location: loc(39.96, -82.99, 'Columbus, OH') },
  { id: 'F1700000000006', gallons: 75, pricePerGal: 3.9, odometer: 520, when: '2026-11-27T09:00:00.000Z', whenIsNow: true, tz: 'America/Denver', location: loc(38.27, -104.61) },
  { id: 'R5550001', gallons: 140, pricePerGal: 4.3, odometer: null, when: '2026-11-20', whenIsNow: false, tz: 'America/New_York', location: loc(39.96, -82.99, 'Columbus, OH') },
  { id: 'F1700000000004', gallons: 125, pricePerGal: 4.1, odometer: null, when: '2026-11-25T04:00', whenIsNow: false, tz: 'America/New_York', location: loc(39.96, -82.99, 'Columbus, OH') },
  { id: 'F1700000000005', groundMiles: true, gallons: 150, pricePerGal: 3.85, odometer: 1000, when: '2026-11-26T02:30', whenIsNow: false, tz: 'America/Chicago', location: loc(null, null, 'kearney, ne') },
].map((r) => ({ totalUsd: 0, addedAt: '', ...r }));
const k = TRIP.link.groundMilesPerDashMile;

describe('planning fuel economy learned from the fill-ups', () => {
  it('1,000 map miles as they are, the dash readings × 33/34.5, over the three tanks', () => {
    const p = planningFuel(parseFillups(REAL), 0.7);
    expect(p.source).toBe('measured');
    expect(p.intervals).toBe(3);
    expect(p.miles).toBeCloseTo(1000 + (520 + 500) * k, 6);
    expect(p.gallons).toBeCloseTo(150 + 75 + 80.5, 6);
    expect(p.mpg).toBeCloseTo((1000 + 1020 * k) / 305.5, 6); // ≈ 6.47
    // idle from the 16:40 engine hours on the last tank's ground miles (55 mph running speed without track)
    expect(p.idleIntervals).toBe(1);
    expect(p.idleGalPerMile).toBeCloseTo(((1000 / 60 - (500 * k) / 55) * 0.7) / (500 * k), 9);
    expect(planningText(p)).toBe('6.47 mpg measured over your last 3 fill-ups (1,976 mi)');
  });
  it('works the idle out at the truck\'s own running speed when one is remembered (model audit M10)', () => {
    const p = planningFuel(parseFillups(REAL), 0.7, 62);
    expect(p.idleGalPerMile).toBeCloseTo(((1000 / 60 - (500 * k) / 62) * 0.7) / (500 * k), 9);
    expect(p.idleGalPerMile).toBeGreaterThan(planningFuel(parseFillups(REAL), 0.7).idleGalPerMile);
  });
  it('before any trip miles: the old guess, and says so', () => {
    const p = planningFuel(parseFillups(REAL.map((r) => ({ ...r, odometer: null }))));
    expect([p.source, p.mpg, p.idleGalPerMile]).toEqual(['assumed', FINANCE.deadheadMpg, 0]);
    expect(planningText(p)).toMatch(/assumed/);
  });
});
