import { describe, expect, it } from 'vitest';
import { WeatherField } from '../../../src/weather/field';
import { combinedWeather, hourlyPrecip, liveAt, liveCovers, liveReadings } from '../../../src/weather/live';
import { summarizeWeather, weatherForSegment } from '../../../src/weather/segmentWeather';
import type { LiveWeather, Segment } from '../../../src/trip/types';
import type { Step } from '../../../src/trip/steps';

const MIN = 60_000, H = 60 * MIN, T0 = Date.UTC(2026, 11, 9, 12);
const live = (min: number, windMps: number, windDirDeg: number, extra: Partial<LiveWeather> = {}): LiveWeather => ({
  ts: T0 + min * MIN, validTs: T0 + min * MIN - 5 * MIN, intervalS: 900, lng: -101.85, lat: 35.25,
  tempC: 0, rhPct: 60, pressureHpa: 890, windMps, windDirDeg, gustMps: null, precipMm: 0, rainMm: 0, snowCm: 0, code: 0, ...extra,
});
const backfill = new WeatherField([{ lngLat: [-101.85, 35.25], source: 'open-meteo', samples: [
  { ts: T0 - H, speedMps: 3, dirDeg: 180, gustMps: null, tempC: 20, precipMm: 0, pressureHpa: 900 },
  { ts: T0 + 3 * H, speedMps: 3, dirDeg: 180, gustMps: null, tempC: 20, precipMm: 0, pressureHpa: 900 },
] }]);

describe('live weather from the phone', () => {
  it('interpolates between two readings as vectors, and marks the source', () => {
    const r = liveReadings([live(0, 10, 90), live(15, 10, 270)]);
    const mid = liveAt(r, -101.85, 35.25, T0 + 7.5 * MIN)!;
    expect(mid.speedMps).toBeCloseTo(0, 5); // east turning west passes through calm
    expect(mid.source).toBe('phone');
    const q = liveAt(r, -101.85, 35.25, T0 + 3.75 * MIN)!;
    expect(q.speedMps).toBeCloseTo(5, 3);
    expect(q.dirDeg).toBeCloseTo(90, 3);
  });

  it('reaches 20 min from a lone reading, bridges 40 min at most, and only within 40 km', () => {
    const one = liveReadings([live(0, 5, 0)]);
    expect(liveAt(one, -101.85, 35.25, T0 + 19 * MIN)).not.toBeNull();
    expect(liveAt(one, -101.85, 35.25, T0 + 21 * MIN)).toBeNull();
    expect(liveAt(one, -101.85, 35.25, T0 - 19 * MIN)).not.toBeNull();
    expect(liveAt(one, -101.0, 35.25, T0)).toBeNull(); // ~77 km east
    const gap = liveReadings([live(0, 5, 0), live(60, 5, 0)]); // an hour without signal
    expect(liveAt(gap, -101.85, 35.25, T0 + 30 * MIN)).toBeNull();
    expect(liveAt(gap, -101.85, 35.25, T0 + 10 * MIN)).not.toBeNull(); // still near the first one
  });

  it('turns the 15-minute rain into mm per hour', () => {
    expect(hourlyPrecip(live(0, 1, 0, { precipMm: 0.2 }))).toBeCloseTo(0.8, 9);
    expect(hourlyPrecip(live(0, 1, 0, { precipMm: 0.2, intervalS: null }))).toBeCloseTo(0.8, 9);
    expect(hourlyPrecip(live(0, 1, 0, { precipMm: null }))).toBeNull();
  });

  it('drops readings without wind and repeated times', () => {
    const r = liveReadings([live(15, 1, 0), live(0, 2, 0), live(0, 3, 0), live(5, 1, 0, { windMps: null })]);
    expect(r.map((x) => [x.ts - T0, x.windMps])).toEqual([[0, 3], [15 * MIN, 1]]);
  });

  it('combined: the phone first, the backfill in the gaps', () => {
    const f = combinedWeather([live(0, 10, 0), live(15, 10, 0)], backfill);
    expect(f.source).toBe('phone');
    expect(f.at(-101.85, 35.25, T0 + 5 * MIN)!.source).toBe('phone');
    const gap = f.at(-101.85, 35.25, T0 + 2 * H)!;
    expect(gap.source).toBe('open-meteo');
    expect(gap.tempC).toBe(20);
    expect(combinedWeather([], backfill).source).toBe('open-meteo');
    expect(combinedWeather([], null).at(-101.85, 35.25, T0)).toBeNull();
  });

  it('covers: every moment of the track has a reading near it', () => {
    const rows = [live(0, 5, 0), live(15, 5, 0), live(30, 5, 0)];
    expect(liveCovers(rows, [[-101.85, 35.25, T0], [-101.8, 35.2, T0 + 25 * MIN]])).toBe(true);
    expect(liveCovers(rows, [[-101.85, 35.25, T0 + 2 * H]])).toBe(false);
    expect(liveCovers([], [[-101.85, 35.25, T0]])).toBe(false);
    expect(liveCovers([], [])).toBe(true);
  });

  it('segments: a headwind from the phone, and the live share in the summary', () => {
    // driving north the whole hour; the phone has wind from the north for the first half, the backfill (south) after
    const steps: Step[] = Array.from({ length: 61 }, (_, i) => ({ t0: T0 + (i - 1) * MIN, t1: T0 + i * MIN, lng: -101.85, lat: 35.2 + i * 0.0015, driveM: 160, speedMps: 2.7 } as unknown as Step));
    const seg = (a: number, b: number): Segment => ({ startTs: T0 + a * MIN, endTs: T0 + b * MIN, mode: 'cruise', distanceM: 1000 } as unknown as Segment);
    const f = combinedWeather([live(0, 10, 0), live(15, 10, 0), live(30, 10, 0)], backfill);
    const a = weatherForSegment(seg(0, 20), steps, f), b = weatherForSegment(seg(50, 60), steps, f);
    expect(a.source).toBe('phone');
    expect(a.headMps).toBeGreaterThan(5); // wind from the north, truck heading north
    expect(b.source).toBe('open-meteo');
    expect(b.headMps).toBeLessThan(0); // a south wind is a tailwind
    const sum = summarizeWeather([a, b], [1000, 1000]);
    expect(sum.liveShare).toBeCloseTo(20 / 30, 6);
  });
});
