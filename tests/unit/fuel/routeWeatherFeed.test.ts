import { describe, expect, it, vi } from 'vitest';
import { createRouteWeatherFeed } from '../../../src/fuel/routeWeatherFeed';
import { createStore, defaultState } from '../../../src/state/store';
import { defaultProfile } from '../../../src/truck/physics/profile';
import type { Profile, Route } from '../../../src/types';
import type { ForecastHour } from '../../../src/weather/routeForecast';
import type { RouteWeatherService } from '../../../src/weather/routeForecastService';
import { planRoute, type RoutePlanInput } from '../../../src/weather/routePlan';

const T0 = Date.UTC(2026, 11, 18, 15);
const coords: Array<[number, number]> = Array.from({ length: 11 }, (_, i) => [-100 + i * 0.5, 40]);
const route = { coordinates: coords, distance: 425_000, duration: 17_000, provider: 'osrm' } as unknown as Route;
const profile = { points: coords.map((c, i) => ({ d: i * 42_500, lng: c[0], lat: c[1], e: 0, eRaw: 0, grade: 0 })), step: 42_500, stats: { totalDistance: 425_000 } } as unknown as Profile;
const hour = (windMps: number): ForecastHour => ({ ts: T0, tempC: 5, precipPct: 0, precipMm: 0, code: 0, windMps, windFromDeg: 90, gustMps: null, visibilityM: null, isDay: true, dewC: null, surfaceC: null, cloudPct: null });

function fakeSvc(wind: () => number | null) {
  const subs = new Set<() => void>();
  const ensure = vi.fn();
  const svc = {
    ensure,
    hoursFor: (input: RoutePlanInput) => planRoute(input).map((cp) => ({ cp, hour: wind() === null ? null : hour(wind()!) })),
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
  } as unknown as RouteWeatherService;
  return { svc, ensure, fire: () => { for (const f of subs) f(); } };
}

describe('route weather feed', () => {
  it('no route: still air, nothing asked; a route: spans and headings, the same call asked for', () => {
    let w: number | null = 6;
    const f = fakeSvc(() => w);
    const store = createStore(defaultState());
    let tick: () => void = () => undefined;
    const feed = createRouteWeatherFeed({ store, svc: f.svc, now: () => T0, setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => undefined, visible: () => true });
    expect(feed.get()).toBeNull();
    expect(f.ensure).not.toHaveBeenCalled();
    const heard = vi.fn();
    feed.subscribe(heard);
    store.set({ routes: [route], activeRouteIndex: 0, profile });
    const wx = feed.get();
    expect(wx).not.toBeNull();
    expect(f.ensure).toHaveBeenCalled();
    expect(wx!.spans.length).toBeGreaterThan(3);
    expect(wx!.headingDeg[10]).toBeCloseTo(90, 0);
    expect(heard).toHaveBeenCalledTimes(1);
    // a minute later, nothing new: nobody is told (the truck model does not run again)
    tick();
    expect(heard).toHaveBeenCalledTimes(1);
    // a new forecast with another wind: told once
    w = 9;
    f.fire();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(feed.get()!.spans[0]!.windMps).toBe(9);
    // the air where the truck is: an eastbound road into an east wind is a headwind
    const air = feed.airAt(10_000, 200, defaultProfile(), 5);
    expect(air!.headMps).toBeGreaterThan(5);
    store.set({ routes: [] });
    expect(feed.get()).toBeNull();
    expect(feed.airAt(10_000, 200, defaultProfile(), 5)).toBeNull();
    feed.dispose();
  });

  it('follows the leave time: the forecast is read for the hours of the later trip', () => {
    const f = fakeSvc(() => 6);
    const asked: number[] = [];
    const plain = f.svc.hoursFor.bind(f.svc);
    // the wind is stronger for a trip that starts later
    f.svc.hoursFor = (input) => { asked.push(input.startTs); return plain(input).map((r) => ({ cp: r.cp, hour: hour(input.startTs > T0 ? 12 : 6) })); };
    const store = createStore(defaultState());
    let leaveAt: number | null = null, changed: () => void = () => undefined;
    const leave = { get: () => leaveAt, subscribe: (fn: () => void) => { changed = fn; return () => undefined; } };
    const feed = createRouteWeatherFeed({ store, leave, svc: f.svc, now: () => T0, setInterval: () => 1, clearInterval: () => undefined, visible: () => true });
    store.set({ routes: [route], activeRouteIndex: 0, profile });
    expect(feed.get()!.spans[0]!.windMps).toBe(6);
    leaveAt = T0 + 8 * 3_600_000;
    changed();
    expect(asked.at(-1)).toBe(leaveAt);
    expect(feed.get()!.spans.every((x) => x.windMps === 12)).toBe(true);
    feed.dispose();
  });
});
