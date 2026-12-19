import { describe, expect, it, vi } from 'vitest';
import { WEATHER } from '../../../src/config';
import { alternativeWeather } from '../../../src/fuel/alternatives';
import type { LngLat } from '../../../src/types';
import type { ForecastSeries } from '../../../src/weather/routeForecast';
import { forecastCell } from '../../../src/weather/routeForecast';
import { planRoute, type RoutePlanInput } from '../../../src/weather/routePlan';
import { createRoutesForecast } from '../../../src/weather/routesForecast';
import { cellKey } from '../../../src/weather/samplePoints';

const T0 = Date.UTC(2026, 11, 18, 15);
const north: LngLat[] = Array.from({ length: 11 }, (_, i) => [-100 + i, 40]);
const south: LngLat[] = Array.from({ length: 11 }, (_, i) => [-100 + i, 39]);
const input = (coords: LngLat[], routeKey: string): RoutePlanInput => ({ coords, doneFraction: null, startTs: T0, paceMps: 25, rests: false, routeKey });

const answer = (url: string, wind = 6): unknown => {
  const lats = new URL(url).searchParams.get('latitude')!.split(',');
  const one = { timezone: 'America/Chicago', hourly: {
    time: Array.from({ length: 48 }, (_, i) => T0 / 1000 - 3600 + i * 3600),
    temperature_2m: Array.from({ length: 48 }, () => 3), wind_speed_10m: Array.from({ length: 48 }, () => wind),
    wind_direction_10m: Array.from({ length: 48 }, () => 90), precipitation: Array.from({ length: 48 }, () => 0),
  } };
  return lats.length > 1 ? lats.map(() => one) : one;
};

describe('forecast along several routes', () => {
  it('one call for every alternative\'s places; kept until due; a failure gives no weather and is not retried at once', async () => {
    let t = T0;
    const fetchJ = vi.fn(async (url: string) => answer(url));
    const f = createRoutesForecast({ fetchJ: fetchJ as never, now: () => t });
    const [a, b] = await f.hoursFor([input(north, 'a'), input(south, 'b')]);
    expect(fetchJ).toHaveBeenCalledTimes(1);
    expect(a!.length).toBeGreaterThan(5);
    expect(a!.every((r) => r.hour?.windMps === 6)).toBe(true);
    expect(b!.every((r) => r.hour !== null)).toBe(true);
    await f.hoursFor([input(north, 'a')]);
    expect(fetchJ).toHaveBeenCalledTimes(1);
    t += WEATHER.route.refreshMs;
    fetchJ.mockRejectedValueOnce(new Error('down'));
    const failed = await f.hoursFor([input(north, 'a')]);
    expect(fetchJ).toHaveBeenCalledTimes(2);
    expect(failed[0]!.length).toBeGreaterThan(0); // the old forecast still answers
    await f.hoursFor([input(north, 'a')]);
    expect(fetchJ).toHaveBeenCalledTimes(2);
  });
  it('places the active route\'s forecast already has are not asked again', async () => {
    const fetchJ = vi.fn(async (url: string) => answer(url));
    const cps = planRoute(input(north, 'a'));
    const shared = new Map<string, ForecastSeries>();
    const series = (answer('https://x/?latitude=1', 2) as { hourly: Record<string, number[]> }).hourly;
    // the active route's forecast has the first half of these places (wind 2 m/s)
    for (const cp of cps.slice(0, 6)) {
      const k = cellKey(forecastCell(cp.lngLat));
      shared.set(k, { cell: k, timezone: null, hours: series['time']!.map((t, i) => ({ ts: t * 1000, tempC: 3, precipPct: null, precipMm: 0, code: null, windMps: series['wind_speed_10m']![i]!, windFromDeg: 90, gustMps: null, visibilityM: null, isDay: true, dewC: null, surfaceC: null, cloudPct: null })) });
    }
    const f = createRoutesForecast({ fetchJ: fetchJ as never, now: () => T0, shared: { known: (c) => (shared.has(c) ? { series: shared.get(c)!, fetchedAt: T0 } : null) } });
    const [a] = await f.hoursFor([input(north, 'a')]);
    expect(fetchJ).toHaveBeenCalledTimes(1);
    const asked = new URL(fetchJ.mock.calls[0]![0]).searchParams.get('latitude')!.split(',').length;
    expect(asked).toBe(new Set(cps.slice(6).map((cp) => cellKey(forecastCell(cp.lngLat)))).size);
    expect(a![0]!.hour!.windMps).toBe(2);
    expect(a![a!.length - 1]!.hour!.windMps).toBe(6);
  });
});

describe('an alternative\'s weather', () => {
  it('spans from its own places and headings from its own road; none known → still air', () => {
    const rows = planRoute(input(north, 'a')).map((cp) => ({ cp, hour: { ts: T0, tempC: 3, precipPct: null, precipMm: 0, code: null, windMps: 6, windFromDeg: 90, gustMps: null, visibilityM: null, isDay: true, dewC: null, surfaceC: null, cloudPct: null } }));
    const points = north.map((c, i) => ({ d: i * 85_000, lng: c[0], lat: c[1] }));
    const wx = alternativeWeather(rows, { points } as never);
    expect(wx!.spans.length).toBe(rows.length - 1);
    expect(wx!.headingDeg[100]).toBeCloseTo(90, 0);
    expect(alternativeWeather(rows.map((r) => ({ ...r, hour: null })), { points } as never)).toBeNull();
  });
});
