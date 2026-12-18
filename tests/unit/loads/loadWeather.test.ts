import { describe, expect, it } from 'vitest';
import { WEATHER } from '../../../src/config';
import { loadPlanInput, loadRouteWeather } from '../../../src/loads/loadWeather';
import type { Profile, Route } from '../../../src/types';

// A made-up 300 km road due east (test data, not a real trip), driven in 3 h 20 min.
const N = 31;
const coords = Array.from({ length: N }, (_, i) => [-90 + i * 0.12, 40] as [number, number]);
const ROUTE = { distance: 300_000, duration: 12_000, coordinates: coords } as unknown as Route;
const PROFILE = { points: coords.map(([lng, lat], i) => ({ d: (i * 300_000) / (N - 1), lng, lat })) } as unknown as Profile;
const NOW = Date.UTC(2026, 11, 18, 12);

/** The forecast for every place asked: 15 m/s from the west, 2 °C, dry, for 48 hours from now. */
const fetchJ = (async (url: string) => {
  const places = new URL(url).searchParams.get('latitude')!.split(',').length;
  return Array.from({ length: places }, () => ({ timezone: 'America/Chicago', hourly: {
    time: Array.from({ length: 48 }, (_, i) => NOW / 1000 + i * 3600),
    wind_speed_10m: Array(48).fill(15), wind_direction_10m: Array(48).fill(270), temperature_2m: Array(48).fill(2), precipitation: Array(48).fill(0),
  } }));
}) as unknown as Parameters<typeof loadRouteWeather>[3]['fetchJ'];

describe('loadRouteWeather', () => {
  it('leaves at the pickup time, or now once that has passed', () => {
    expect(loadPlanInput(ROUTE, NOW + 3_600_000, NOW, false).startTs).toBe(NOW + 3_600_000);
    expect(loadPlanInput(ROUTE, NOW - 3_600_000, NOW, false).startTs).toBe(NOW);
    expect(loadPlanInput(ROUTE, null, NOW, false).startTs).toBe(NOW);
  });

  it('gives the route spans of the forecast wind and the road headings', async () => {
    const w = await loadRouteWeather(ROUTE, PROFILE, null, { fetchJ, now: NOW, rests: false });
    expect(w).not.toBeNull();
    expect(w!.spans.length).toBeGreaterThan(0);
    expect(w!.spans[0]).toMatchObject({ fromM: 0, windMps: 15, windFromDeg: 270, tempC: 2, wet: false });
    expect(w!.spans.at(-1)!.toM).toBeGreaterThan(290_000); // to the end of the road
    expect(w!.headingStepM).toBe(WEATHER.route.headingStepM);
    expect(w!.headingDeg[10]).toBeCloseTo(90, 0); // the road runs east
  });

  it('is still air when the forecast fails or the trip starts beyond it', async () => {
    const failing = (async () => { throw new Error('offline'); }) as unknown as typeof fetchJ;
    expect(await loadRouteWeather(ROUTE, PROFILE, null, { fetchJ: failing, now: NOW, rests: false })).toBeNull();
    const far = NOW + (WEATHER.route.maxForecastHours + 24) * 3_600_000;
    let asked = 0;
    const counting = (async (u: string) => { asked++; return fetchJ(u); }) as unknown as typeof fetchJ;
    expect(await loadRouteWeather(ROUTE, PROFILE, far, { fetchJ: counting, now: NOW, rests: false })).toBeNull();
    expect(asked).toBe(0);
  });
});
