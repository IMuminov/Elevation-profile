import { describe, expect, it } from 'vitest';
import { FINANCE, TRIP } from '../../../src/config';
import { parseFillups } from '../../../src/fuel/fillups';
import { planningFuel, planningText } from '../../../src/fuel/measuredMpg';

// The owner's fill-ups up to 2026-12-12 (the bot's backup), as the website receives them.
const loc = (lat: number | null, lng: number | null, label: string | null = null) => ({ lat, lng, label });
const REAL = [
  { id: 'F1797055798395', gallons: 77.88, pricePerGal: 4.18, odometer: 492, engineMinutes: 1058, when: '2026-12-12T06:09:56.078Z', whenIsNow: true, tz: 'America/Denver', location: loc(40.727057, -111.915941) },
  { id: 'F1797052041215', gallons: 19.95, pricePerGal: 4.99, odometer: null, when: '2026-12-06T07:36', whenIsNow: false, tz: 'America/New_York', location: loc(41.0076205, -76.4904864, 'Bloomsburg, PA') },
  { id: 'S006218-20261206', gallons: 167.69, pricePerGal: 3.9785, odometer: null, when: '2026-12-06', whenIsNow: false, tz: 'America/New_York', location: loc(41.1564626, -80.5689493, 'Hubbard, OH') },
  { id: 'F1796977647289', gallons: 77.56, pricePerGal: 3.954, odometer: 514, when: '2026-12-11T08:27:23.587Z', whenIsNow: true, tz: 'America/Denver', location: loc(41.098238, -104.853692) },
  { id: 'R6851639', gallons: 139.48, pricePerGal: 4.3933, odometer: null, when: '2026-12-04', whenIsNow: false, tz: 'America/New_York', location: loc(41.1704092, -80.568905, 'Hubbard, OH') },
  { id: 'F1796907143367', gallons: 127.08, pricePerGal: 4.2, odometer: null, when: '2026-12-09T03:16', whenIsNow: false, tz: 'America/New_York', location: loc(41.1564626, -80.5689493, 'Hubbard, OH') },
  { id: 'F1796903241521', gallons: 149, pricePerGal: 3.87, odometer: 1024, when: '2026-12-10T03:00', whenIsNow: false, tz: 'America/Chicago', location: loc(null, null, 'Grand island, ne') },
].map((r) => ({ totalUsd: 0, addedAt: '', ...r }));
const k = TRIP.link.groundMilesPerDashMile;

describe('planning fuel economy learned from the fill-ups', () => {
  it('the owner\'s fill-ups: 1,024 map miles as they are, the dash readings × 33/34.5, over the three tanks', () => {
    const p = planningFuel(parseFillups(REAL), 0.7);
    expect(p.source).toBe('measured');
    expect(p.intervals).toBe(3);
    expect(p.miles).toBeCloseTo(1024 + (514 + 492) * k, 6);
    expect(p.gallons).toBeCloseTo(149 + 77.56 + 77.88, 6);
    expect(p.mpg).toBeCloseTo((1024 + 1006 * k) / 304.44, 6); // ≈ 6.52
    // idle from the 17:38 engine hours on the 470.6 ground miles to Salt Lake City (55 mph running speed without track)
    expect(p.idleIntervals).toBe(1);
    expect(p.idleGalPerMile).toBeCloseTo(((1058 / 60 - (492 * k) / 55) * 0.7) / (492 * k), 9);
    expect(planningText(p)).toBe('6.52 mpg measured over your last 3 fill-ups (1,986 mi)');
  });
  it('works the idle out at the truck\'s own running speed when one is remembered (model audit M10)', () => {
    const p = planningFuel(parseFillups(REAL), 0.7, 62);
    expect(p.idleGalPerMile).toBeCloseTo(((1058 / 60 - (492 * k) / 62) * 0.7) / (492 * k), 9);
    expect(p.idleGalPerMile).toBeGreaterThan(planningFuel(parseFillups(REAL), 0.7).idleGalPerMile);
  });
  it('before any trip miles: the old guess, and says so', () => {
    const p = planningFuel(parseFillups(REAL.map((r) => ({ ...r, odometer: null }))));
    expect([p.source, p.mpg, p.idleGalPerMile]).toEqual(['assumed', FINANCE.deadheadMpg, 0]);
    expect(planningText(p)).toMatch(/assumed/);
  });
});
