import { describe, expect, it } from 'vitest';
import { calibrateMeasuredFlat } from '../../../src/truck/physics/calibration';
import { defaultProfile, type TruckProfile } from '../../../src/truck/physics/profile';
import { defaultDrivetrain } from '../../../src/truck/physics/transmissionModel';
import { lbToKg, mphToMps, M_PER_MILE } from '../../../src/truck/physics/units';
import { airHere, headingAtM, segmentAir, segmentWeatherAir, simulateRoute, spanAt, type SimWeather } from '../../../src/truck/simulation';
import { handleScenarioRequest } from '../../../src/truck/worker/handler';
import { initialLiveState, updateLive } from '../../../src/truck/live/livePrediction';
import { buildTruckTerrain } from '../../../src/truck/terrain';
import type { RouteWeatherSpan } from '../../../src/weather/routeAir';

const dt = defaultDrivetrain();
const profile: TruckProfile = (() => {
  const r = calibrateMeasuredFlat(defaultProfile(), { speedMph: 65, mpg: 7, massKg: lbToKg(60_000) });
  if (!r.ok) throw new Error(r.reason);
  return r.profile;
})();
const L = 100 * M_PER_MILE;
function terrainOf(lengthM: number, f: (d: number) => number = () => 0) {
  const d: number[] = [], e: number[] = [];
  for (let x = 0; x <= lengthM + 1e-9; x += 25) { d.push(x); e.push(f(x)); }
  return buildTruckTerrain({ d, e, lengthM }, { stepM: 25 });
}
const flat = terrainOf(L);
const span = (p: Partial<RouteWeatherSpan> = {}): RouteWeatherSpan => ({ fromM: 0, toM: L, windMps: 8, windFromDeg: 90, tempC: 15, wet: false, ...p });
/** A route straight east: heading 90° everywhere. */
const east = (spans: RouteWeatherSpan[]): SimWeather => ({ spans, headingDeg: new Float64Array(Math.ceil(L / 500) + 1).fill(90), headingStepM: 500 });
const run = (weather?: SimWeather) => simulateRoute(flat, profile, dt, { targetSpeedMps: mphToMps(65), seaLevelTempC: 15, ...(weather ? { weather } : {}) });

describe('air along the route with its weather', () => {
  it('finds the span and the heading at a place', () => {
    const spans = [span({ fromM: 0, toM: 100 }), span({ fromM: 100, toM: 200, windMps: 1 })];
    expect(spanAt(spans, 50)!.windMps).toBe(8);
    expect(spanAt(spans, 100)!.windMps).toBe(1);
    expect(spanAt(spans, 200)!.windMps).toBe(1);
    expect(spanAt(spans, 250)).toBeNull();
    expect(headingAtM({ headingDeg: [10, NaN, 30], headingStepM: 500 }, 600)).toBeNull();
    expect(headingAtM({ headingDeg: [10, NaN, 30], headingStepM: 500 }, 9_000)).toBe(30);
  });
  it('outside every span it is the still-air model, unchanged', () => {
    const t = terrainOf(5_000, (x) => x / 10);
    const still = segmentAir(t, profile, 10);
    const wx = segmentWeatherAir(t, profile, east([span({ fromM: 1e9, toM: 2e9 })]), 10);
    expect([...wx.rho]).toEqual([...still.rho]);
    expect([...wx.crr]).toEqual([...still.crr]);
    expect(wx.weatherM).toBe(0);
  });
  it('a wind from the east on an eastbound road is a headwind; from the north a crosswind from the left', () => {
    const head = airHere(profile, east([span()]), 1000, 0, 15);
    expect(head.headMps).toBeGreaterThan(5);
    expect(Math.abs(head.crossMps)).toBeLessThan(1e-9);
    const cross = airHere(profile, east([span({ windFromDeg: 0 })]), 1000, 0, 15);
    expect(Math.abs(cross.headMps)).toBeLessThan(1e-9);
    expect(cross.crossMps).toBeLessThan(-5);
  });
  it('cold air is denser, a wet road rolls harder, snow harder still', () => {
    const warm = airHere(profile, east([span({ tempC: 25 })]), 0, 0);
    const cold = airHere(profile, east([span({ tempC: -10 })]), 0, 0);
    expect(cold.rho).toBeGreaterThan(warm.rho);
    const dry = airHere(profile, east([span({ tempC: 10 })]), 0, 0).crrFactor;
    const wet = airHere(profile, east([span({ tempC: 10, wet: true })]), 0, 0).crrFactor;
    const snow = airHere(profile, east([span({ tempC: -2, wet: true })]), 0, 0).crrFactor;
    expect(wet).toBeGreaterThan(dry);
    expect(snow / airHere(profile, east([span({ tempC: -2 })]), 0, 0).crrFactor).toBeGreaterThan(wet / dry);
  });
});

describe('the route simulation with the weather', () => {
  const still = run();
  it('a headwind burns more, a tailwind less, a wet road more; the whole route counts as covered', () => {
    const head = run(east([span({ windFromDeg: 90 })]));
    const tail = run(east([span({ windFromDeg: 270 })]));
    const wet = run(east([span({ windMps: 0, wet: true })]));
    expect(head.totals.fuelGal).toBeGreaterThan(still.totals.fuelGal * 1.05);
    expect(tail.totals.fuelGal).toBeLessThan(still.totals.fuelGal * 0.95);
    expect(wet.totals.fuelGal).toBeGreaterThan(still.totals.fuelGal);
    expect(head.coverage.weatherFraction).toBeCloseTo(1, 3);
    expect(still.coverage.weatherFraction).toBe(0);
  });
  it('weather on half the route changes only that half', () => {
    const half = run(east([span({ toM: L / 2 })]));
    const whole = run(east([span()]));
    const d = (s: typeof still) => s.totals.fuelGal - still.totals.fuelGal;
    expect(d(half) / d(whole)).toBeCloseTo(0.5, 1);
    expect(half.coverage.weatherFraction).toBeCloseTo(0.5, 2);
  });
  it('the worker runs it, and a stretch run on its own looks the weather up at its place on the route', () => {
    const hilly = terrainOf(20_000, (x) => (x > 5_000 && x < 9_000 ? (x - 5_000) * 0.05 : x >= 9_000 ? 200 : 0));
    const w: SimWeather = { spans: [span({ fromM: 0, toM: 10_000, windMps: 0 }), span({ fromM: 10_000, toM: 20_000, windMps: 15 })], headingDeg: new Float64Array(41).fill(90), headingStepM: 500 };
    const res = handleScenarioRequest({ kind: 'scenarios', version: 1, terrain: hilly, profile, drivetrain: dt, base: { weather: w }, speedsMph: [60] });
    expect(res.ok).toBe(true);
    // offset: 12 km along a stretch starting at 2 km is 14 km along the route (the windy span)
    const shifted = segmentWeatherAir(terrainOf(1_000), profile, { ...w, offsetM: 13_000 });
    expect(shifted.head[0]).toBeGreaterThan(10);
    expect(segmentWeatherAir(terrainOf(1_000), profile, w).head[0]).toBe(0);
  });
});

describe('the live estimate with the weather where the truck is', () => {
  it('a headwind raises the fuel rate; no air given keeps the still-air figure', () => {
    const rate = (air?: { rho: number; crrFactor: number; headMps: number; crossMps: number }) => {
      let st = initialLiveState();
      let out = 0;
      for (let i = 0; i < 5; i++) {
        const r = updateLive(st, { timestampMs: i * 1000, nowMs: i * 1000, speedMps: 29, distanceAlongM: i * 29, gradeFraction: 0, ...(air ? { air } : {}) }, profile);
        st = r.state; out = r.result.fuelGalPerH ?? NaN;
      }
      return out;
    };
    const base = rate();
    expect(rate({ rho: profile.airDensity, crrFactor: 1, headMps: 0, crossMps: 0 })).toBeCloseTo(base, 6);
    expect(rate({ rho: profile.airDensity, crrFactor: 1, headMps: 8, crossMps: 0 })).toBeGreaterThan(base * 1.1);
  });
});
