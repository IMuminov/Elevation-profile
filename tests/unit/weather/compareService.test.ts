// The weather on every route: one forecast for all routes, the departure from the route settings, the best route, and
// the places named one at a time. Made-up routes and forecasts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore, defaultState } from '../../../src/state/store';
import { createTollStore } from '../../../src/tolls/state';
import type { LngLat, Route } from '../../../src/types';
import type { ForecastHour } from '../../../src/weather/routeForecast';
import type { RoutePlanInput } from '../../../src/weather/routePlan';
import type { RouteWeatherRow } from '../../../src/weather/routeForecastService';
import { createWeatherCompare } from '../../../src/weather/compareService';

const T0 = Date.UTC(2026, 11, 22, 15);
const line = (lat: number): LngLat[] => Array.from({ length: 101 }, (_, i): LngLat => [-110 + i / 5, lat]);
const route = (lat: number): Route => ({ coordinates: line(lat), distance: 1_700_000, duration: 64_000, provider: 'valhalla' });
const hour = (ts: number, code: number): ForecastHour => ({ ts, tempC: -2, precipPct: 80, precipMm: 1, code, windMps: 3, windFromDeg: 0, gustMps: 5, visibilityM: 20_000, isDay: true, dewC: -4, surfaceC: -1, cloudPct: 90 });
/** The northern route (lat 42) has snow at every place; the southern one is clear. */
const fakeForecast = () => {
  const calls: RoutePlanInput[][] = [];
  return {
    calls,
    hoursFor: async () => [],
    rowsFor: async (inputs: readonly RoutePlanInput[]): Promise<RouteWeatherRow[][]> => {
      calls.push([...inputs]);
      return inputs.map((inp) => [0, 0.5, 1].map((f, i): RouteWeatherRow => {
        const p = inp.coords[Math.round(f * (inp.coords.length - 1))]!;
        const snowy = p[1] > 41;
        return {
          cp: { kind: i === 0 ? 'start' : i === 2 ? 'end' : 'way', alongM: f * 1_700_000, aheadM: f * 1_700_000, lngLat: p, arriveTs: inp.startTs + f * 64_000_000 },
          place: null, hour: hour(inp.startTs, snowy ? 73 : 1), timezone: 'America/Denver', hazards: snowy ? ['snow'] : [], ice: { level: 0, why: '' },
        };
      }));
    },
  };
};

afterEach(() => vi.useRealTimers());

describe('weather on every route', () => {
  it('asks once for all routes, finds the best, names the places, and follows the departure', async () => {
    vi.useFakeTimers({ now: T0 });
    const store = createStore(defaultState());
    const tolls = createTollStore(null);
    const fc = fakeForecast();
    const asked: LngLat[] = [];
    const wx = createWeatherCompare({ store, tolls, forecast: fc, now: () => Date.now(), rests: () => true, nameGapMs: 10, name: async (p) => { asked.push(p); return `Town at ${p[0].toFixed(0)}`; } });
    expect(wx.get().status).toBe('idle');
    store.set({ routes: [route(42), route(38)], routeStatus: 'ready' });
    await vi.advanceTimersByTimeAsync(500);
    expect(fc.calls).toHaveLength(1);
    expect(fc.calls[0]).toHaveLength(2); // one call, both routes
    const st = wx.get();
    expect(st.status).toBe('ready');
    expect(st.leaveTs).toBe(T0 + 400); // leaving now, when it was worked out
    expect(st.routes.map((r) => r.summary.counts)).toEqual([{ snow: 3 }, {}]);
    expect(st.best).toBe(1);
    expect(st.routes[1]!.summary.headline).toBe('Clear the whole way');
    // the places are named, one at a time
    await vi.advanceTimersByTimeAsync(200);
    expect(asked.length).toBeGreaterThanOrEqual(4);
    expect(wx.get().routes[0]!.summary.headline).toMatch(/^Snow · Town at -110 · /);

    // the same routes again soon: no new call; a planned departure: asked again, leaving then
    store.set({ routes: [...store.get().routes] });
    await vi.advanceTimersByTimeAsync(500);
    expect(fc.calls).toHaveLength(1);
    const leave = T0 + 24 * 3_600_000;
    tolls.set({ settings: { ...tolls.get().settings, departure: leave } });
    await vi.advanceTimersByTimeAsync(500);
    expect(fc.calls).toHaveLength(2);
    expect(fc.calls[1]![0]!.startTs).toBe(leave);
    expect(wx.get().leaveTs).toBe(leave);

    // no route: nothing
    store.set({ routes: [], routeStatus: 'idle' });
    await vi.advanceTimersByTimeAsync(500);
    expect(wx.get()).toMatchObject({ status: 'idle', routes: [], best: null });
  });
});
