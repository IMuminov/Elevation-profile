import { describe, expect, it } from 'vitest';
import { WeatherField } from '../../../src/weather/field';
import { samplePoints } from '../../../src/weather/samplePoints';
import { weatherForSegment, summarizeWeather } from '../../../src/weather/segmentWeather';
import type { WeatherSample, WeatherSeries } from '../../../src/weather/types';
import type { Step } from '../../../src/trip/steps';
import type { Segment } from '../../../src/trip/types';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 9, 12);
const s = (h: number, speed: number, dir: number, extra: Partial<WeatherSample> = {}): WeatherSample =>
  ({ ts: T0 + h * H, speedMps: speed, dirDeg: dir, gustMps: null, tempC: 10, precipMm: 0, pressureHpa: 900, ...extra });
const series = (lng: number, lat: number, samples: WeatherSample[]): WeatherSeries => ({ lngLat: [lng, lat], samples, source: 'open-meteo' });

describe('WeatherField', () => {
  it('interpolates in time as vectors', () => {
    const f = new WeatherField([series(-101, 35, [s(0, 10, 90), s(1, 10, 270)])]);
    const mid = f.at(-101, 35, T0 + H / 2)!;
    expect(mid.speedMps).toBeCloseTo(0, 5); // an east wind turning to west passes through calm
    const q = f.at(-101, 35, T0 + H / 4)!;
    expect(q.speedMps).toBeCloseTo(5, 3);
    expect(q.dirDeg).toBeCloseTo(90, 3);
  });
  it('blends places by inverse distance, nearest wins', () => {
    const f = new WeatherField([series(-101, 35, [s(0, 10, 0), s(2, 10, 0)]), series(-100, 35, [s(0, 0, 0), s(2, 0, 0)])]);
    const near = f.at(-100.95, 35, T0 + H)!;
    expect(near.speedMps).toBeGreaterThan(8);
  });
  it('returns null with no series, too far away, or a long gap in time', () => {
    expect(new WeatherField([]).at(-101, 35, T0)).toBeNull();
    const f = new WeatherField([series(-101, 35, [s(0, 5, 0), s(1, 5, 0)])]);
    expect(f.at(-90, 35, T0)).toBeNull();
    expect(f.at(-101, 35, T0 + 10 * H)).toBeNull();
    expect(f.at(-101, 35, T0 + 0.5 * H)).not.toBeNull();
  });
  it('takes the rain of the hour that contains the time', () => {
    const f = new WeatherField([series(-101, 35, [s(0, 1, 0, { precipMm: 0 }), s(1, 1, 0, { precipMm: 1.2 }), s(2, 1, 0, { precipMm: 0 })])]);
    expect(f.at(-101, 35, T0 + 0.5 * H)!.precipMm).toBe(1.2);
    expect(f.at(-101, 35, T0 + 1.5 * H)!.precipMm).toBe(0);
  });
});

const step = (min: number, lng: number, lat: number, driveM = 1000): Step =>
  ({ t0: T0 + (min - 1) * 60_000, t1: T0 + min * 60_000, dt: 60, distM: driveM, speedMps: 20, moving: true, driveM, lng, lat });

describe('samplePoints', () => {
  it('takes the first point, one per 25 km and the last, on a 0.25° grid, without repeats', () => {
    const steps = Array.from({ length: 60 }, (_, i) => step(i + 1, -101.9 + i * 0.02, 35.1));
    const pts = samplePoints(steps);
    expect(pts.length).toBeGreaterThanOrEqual(3);
    for (const p of pts) { expect(((p[0] / 0.25) - 0.5) % 1).toBeCloseTo(0, 6); expect(((p[1] / 0.25) - 0.5) % 1).toBeCloseTo(0, 6); }
    expect(new Set(pts.map((p) => p.join())).size).toBe(pts.length);
  });
  it('a track of no steps has no points', () => { expect(samplePoints([])).toEqual([]); });
});

describe('segment weather', () => {
  const seg: Segment = { startTs: T0 + 60_000, endTs: T0 + 11 * 60_000, mode: 'cruise', distanceM: 10_000, movingS: 600, windows: 10, meanSpeedMps: 20, posAccelJPerKg: 0, harshEvents: 0 };
  // driving east along 35°N
  const steps = Array.from({ length: 12 }, (_, i) => step(i + 1, -101 + i * 0.01, 35, 1000));
  it('a west wind on an eastbound truck is a tailwind; density from pressure and temperature', () => {
    const f = new WeatherField([series(-101, 35, [s(0, 10, 270, { tempC: 15, pressureHpa: 1013.25 }), s(2, 10, 270, { tempC: 15, pressureHpa: 1013.25 })])]);
    const w = weatherForSegment(seg, steps, f);
    expect(w.noWeather).toBe(false);
    expect(w.headingDeg).toBeCloseTo(90, 0);
    expect(w.windMps).toBeCloseTo(7.386, 2);
    expect(w.headMps).toBeCloseTo(-7.386, 1);
    expect(Math.abs(w.crossMps)).toBeLessThan(0.2);
    expect(w.rho).toBeCloseTo(1.225, 2);
    expect(w.wet).toBe(false);
  });
  it('rain wets the road; a headwind is positive', () => {
    const f = new WeatherField([series(-101, 35, [s(0, 10, 90, { precipMm: 2 }), s(2, 10, 90, { precipMm: 2 })])]);
    const w = weatherForSegment(seg, steps, f);
    expect(w.wet).toBe(true);
    expect(w.headMps).toBeGreaterThan(7);
  });
  it('no weather means still air and standard density, flagged', () => {
    const w = weatherForSegment(seg, steps, new WeatherField([]));
    expect(w).toMatchObject({ noWeather: true, windMps: null, headMps: 0, crossMps: 0, rho: 1.225, wet: false });
  });
  it('summary weights by distance and counts the share without weather', () => {
    const f = new WeatherField([series(-101, 35, [s(0, 10, 90, { tempC: 5 }), s(2, 10, 90, { tempC: 9 })])]);
    const a = weatherForSegment(seg, steps, f);
    const none = weatherForSegment(seg, steps, new WeatherField([]));
    const sum = summarizeWeather([a, none], [10_000, 10_000]);
    expect(sum.noWeatherShare).toBeCloseTo(0.5);
    expect(sum.headMps).toBeCloseTo(a.headMps);
    expect(sum.tempMinC).not.toBeNull();
    expect(summarizeWeather([], []).headMps).toBeNull();
  });
});
