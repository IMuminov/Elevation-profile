import { describe, expect, it } from 'vitest';
import { FINANCE, TRIP } from '../../../src/config';
import { parseFillups } from '../../../src/fuel/fillups';
import { planningFuel, planningText } from '../../../src/fuel/measuredMpg';

// Made-up fill-ups shaped like the bot's, as the website receives them. Only the two ids in TRIP.link are real (they
// must match src/config.ts); places, times of day and the other ids are invented.
const loc = (lat: number | null, lng: number | null, label: string | null = null) => ({ lat, lng, label });
const REAL = [
  { id: 'F1700000000007', gallons: 80.5, pricePerGal: 4.18, odometer: 492, engineMinutes: 980, when: '2026-11-27T05:40:00.000Z', whenIsNow: true, tz: 'America/Denver', location: loc(39.06, -108.55) },
  { id: 'F1797052041215', gallons: 21.5, pricePerGal: 4.99, odometer: null, when: '2026-12-06T07:36', whenIsNow: false, tz: 'America/New_York', location: loc(40.27, -76.88, 'Harrisburg, PA') },
  { id: 'S000123-20261206', gallons: 160, pricePerGal: 3.95, odometer: null, when: '2026-12-06', whenIsNow: false, tz: 'America/New_York', location: loc(39.96, -82.99, 'Columbus, OH') },
  { id: 'F1700000000006', gallons: 75, pricePerGal: 3.9, odometer: 514, when: '2026-11-27T09:00:00.000Z', whenIsNow: true, tz: 'America/Denver', location: loc(38.27, -104.61) },
  { id: 'R5550001', gallons: 120, pricePerGal: 4.3, odometer: null, when: '2026-12-04', whenIsNow: false, tz: 'America/New_York', location: loc(39.96, -82.99, 'Columbus, OH') },
  { id: 'F1700000000004', gallons: 130, pricePerGal: 4.2, odometer: null, when: '2026-12-09T03:16', whenIsNow: false, tz: 'America/New_York', location: loc(39.96, -82.99, 'Columbus, OH') },
  { id: 'F1796903241521', gallons: 149, pricePerGal: 3.87, odometer: 1024, when: '2026-12-10T03:00', whenIsNow: false, tz: 'America/Chicago', location: loc(null, null, 'kearney, ne') },
].map((r) => ({ totalUsd: 0, addedAt: '', ...r }));
const k = TRIP.link.groundMilesPerDashMile;

describe('planning fuel economy learned from the fill-ups', () => {
  it('the owner\'s fill-ups: 1,024 map miles as they are, the dash readings × 33/34.5, over the three tanks', () => {
    const p = planningFuel(parseFillups(REAL), 0.7);
    expect(p.source).toBe('measured');
    expect(p.intervals).toBe(3);
    expect(p.miles).toBeCloseTo(1024 + (514 + 492) * k, 6);
    expect(p.gallons).toBeCloseTo(149 + 75 + 80.5, 6);
    expect(p.mpg).toBeCloseTo((1024 + 1006 * k) / 305.5, 6); // ≈ 6.52
    // idle from the 16:20 engine hours on the 470.6 ground miles to the last fill-up (55 mph running speed without track)
    expect(p.idleIntervals).toBe(1);
    expect(p.idleGalPerMile).toBeCloseTo(((980 / 60 - (492 * k) / 55) * 0.7) / (492 * k), 9);
    expect(planningText(p)).toBe('6.52 mpg measured over your last 3 fill-ups (1,986 mi)');
  });
  it('works the idle out at the truck\'s own running speed when one is remembered (model audit M10)', () => {
    const p = planningFuel(parseFillups(REAL), 0.7, 62);
    expect(p.idleGalPerMile).toBeCloseTo(((980 / 60 - (492 * k) / 62) * 0.7) / (492 * k), 9);
    expect(p.idleGalPerMile).toBeGreaterThan(planningFuel(parseFillups(REAL), 0.7).idleGalPerMile);
  });
  it('before any trip miles: the old guess, and says so', () => {
    const p = planningFuel(parseFillups(REAL.map((r) => ({ ...r, odometer: null }))));
    expect([p.source, p.mpg, p.idleGalPerMile]).toEqual(['assumed', FINANCE.deadheadMpg, 0]);
    expect(planningText(p)).toMatch(/assumed/);
  });
});
