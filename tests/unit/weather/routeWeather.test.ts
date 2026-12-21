// Weather along the route: the places and times (rest breaks included), the forecast's parsing and warnings, the words,
// and the service's asking (once, again when due, a failure in words). Made-up route and forecast; no network.
import { describe, expect, it, vi } from 'vitest';
import { WEATHER } from '../../../src/config';
import type { LngLat } from '../../../src/types';
import { checkpointDistances, cumulative, planRoute, pointAlong, routeWeatherInput, withRests, type RoutePlanInput } from '../../../src/weather/routePlan';
import { arrivalText, hazardsOf, hourAt, inText, parseRouteForecast, routeForecastUrl, skyText, windText, type ForecastHour } from '../../../src/weather/routeForecast';
import { createRouteWeatherService } from '../../../src/weather/routeForecastService';

const H = 3_600_000;
const MI = 1609.344;
// a made-up straight route east along 40° N, about 853 km
const COORDS: LngLat[] = Array.from({ length: 11 }, (_, i) => [-100 + i, 40]);
const T0 = Date.UTC(2026, 11, 18, 15, 0); // 09:00 in Chicago

const input = (p: Partial<RoutePlanInput> = {}): RoutePlanInput => ({ coords: COORDS, doneFraction: null, startTs: T0, paceMps: 25, rests: false, routeKey: 'r1', ...p });

const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: T0, tempC: 5, precipPct: 0, precipMm: 0, code: 0, windMps: 4, windFromDeg: 270, gustMps: 6, visibilityM: 20_000, isDay: true, dewC: null, surfaceC: null, cloudPct: null, ...p });

describe('route places and times', () => {
  it('cuts the route every 50 mi from its start, with the start and the end', () => {
    const ds = checkpointDistances(300 * MI, 0, 50 * MI, 20);
    expect(ds.map((d) => Math.round(d / MI))).toEqual([0, 50, 100, 150, 200, 250, 300]);
  });
  it('keeps the places put as the truck drives (none right next to it), and thins a long route', () => {
    expect(checkpointDistances(300 * MI, 60 * MI, 50 * MI, 20).map((d) => Math.round(d / MI))).toEqual([60, 100, 150, 200, 250, 300]);
    const long = checkpointDistances(2_000 * MI, 0, 50 * MI, 10);
    expect(long.length).toBeLessThanOrEqual(10);
    expect(long[0]).toBe(0);
    expect(long[long.length - 1]).toBe(2_000 * MI);
  });
  it('a point along the route is interpolated', () => {
    const cum = cumulative(COORDS);
    const p = pointAlong(COORDS, cum, cum[1]! / 2);
    expect(p[0]).toBeCloseTo(-99.5, 5);
    expect(pointAlong(COORDS, cum, 1e9)).toEqual([-90, 40]);
  });
  it('counts a 30-min break after 8 h of driving and 10 h off after 11 h', () => {
    expect(withRests(7 * 3600)).toBe(7 * 3600);
    expect(withRests(9 * 3600)).toBe(9.5 * 3600);
    expect(withRests(11 * 3600)).toBe(11.5 * 3600);
    expect(withRests(12 * 3600)).toBe((12 + 10 + 0.5) * 3600);
    expect(withRests(20 * 3600)).toBe((20 + 10 + 0.5 + 0.5) * 3600);
  });
  it('arrival times at the pace, from the truck while driving', () => {
    const cps = planRoute(input());
    expect(cps[0]!.kind).toBe('start');
    expect(cps[cps.length - 1]!.kind).toBe('end');
    const end = cps[cps.length - 1]!;
    expect(end.arriveTs - T0).toBeCloseTo((end.aheadM / 25) * 1000, -1);
    const live = planRoute(input({ doneFraction: 0.5 }));
    expect(live[0]!.kind).toBe('here');
    expect(live[0]!.arriveTs).toBe(T0);
    expect(live[live.length - 1]!.aheadM).toBeCloseTo(end.aheadM / 2, -1);
    const rested = planRoute(input({ rests: true, paceMps: 10 }));
    expect(rested[rested.length - 1]!.arriveTs - T0).toBeGreaterThan((end.aheadM / 10) * 1000 + 10 * H);
  });
  it('reads the route, the truck and the pace off the app state', () => {
    const route = { coordinates: COORDS, distance: 853_000, duration: 853_000 / 25, provider: 'valhalla' as const };
    const s = { routes: [route], activeRouteIndex: 0, liveMode: 'off' as const, progress: null, profile: null };
    const a = routeWeatherInput(s, { now: T0, leaveAt: T0 + H, rests: true })!;
    expect(a.doneFraction).toBeNull();
    expect(a.startTs).toBe(T0 + H);
    expect(a.paceMps).toBeCloseTo(25);
    expect(routeWeatherInput({ ...s, routes: [] }, { now: T0, leaveAt: null, rests: true })).toBeNull();
    const profile = { stats: { totalDistance: 850_000 } } as never;
    const b = routeWeatherInput({ ...s, liveMode: 'gps', profile, progress: { distanceAlong: 425_000, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [0, 0] } }, { now: T0, leaveAt: T0 + H, rests: true })!;
    expect(b.doneFraction).toBeCloseTo(0.5);
    expect(b.startTs).toBe(T0); // driving: from now, whatever "Leaving" says
    const far = routeWeatherInput({ ...s, liveMode: 'gps', profile, progress: { distanceAlong: 850_000, offsetMeters: 400_000, segmentIndex: 0, offRoute: true, snapped: [0, 0] } }, { now: T0, leaveAt: null, rests: true })!;
    expect(far.doneFraction).toBeNull(); // hundreds of miles off the route: not driving it yet
  });
});

describe('the forecast', () => {
  it('asks once for all places, on the grid, with the hours it needs', () => {
    const url = routeForecastUrl([[-95.875, 41.125], [-93.125, 40.875]], 30.2);
    expect(url).toContain('latitude=41.125,40.875');
    expect(url).toContain('longitude=-95.875,-93.125');
    expect(url).toContain('forecast_hours=31');
    expect(url).toContain('timezone=auto');
    expect(routeForecastUrl([[-95, 41]], 10_000)).toContain(`forecast_hours=${WEATHER.route.maxForecastHours}`);
  });
  it('parses each place in the asked order, and picks the nearest hour', () => {
    const one = (tz: string, temp: number) => ({ timezone: tz, hourly: { time: [T0 / 1000, T0 / 1000 + 3600], temperature_2m: [temp, temp + 1], weather_code: [3, 71], is_day: [1, 1] } });
    const cells: LngLat[] = [[-95.875, 41.125], [-93.125, 40.875]];
    const m = parseRouteForecast([one('America/Chicago', 2), one('America/Denver', -4)], cells);
    expect(m.size).toBe(2);
    const s = m.get('-93.125,40.875')!;
    expect(s.timezone).toBe('America/Denver');
    expect(hourAt(s, T0 + 50 * 60_000)!.code).toBe(71);
    expect(hourAt(s, T0 + 5 * H)).toBeNull(); // past the forecast
    expect(parseRouteForecast({ nope: 1 }, cells).size).toBe(0);
  });
  it('warns of snow, ice, storms, wind and fog', () => {
    expect(hazardsOf(hour())).toEqual([]);
    expect(hazardsOf(hour({ code: 73 }))).toEqual(['snow']);
    expect(hazardsOf(hour({ code: 61, tempC: 0 }))).toEqual(['ice']);
    expect(hazardsOf(hour({ code: 66, tempC: 3 }))).toEqual(['ice']);
    expect(hazardsOf(hour({ code: 95 }))).toEqual(['storm']);
    expect(hazardsOf(hour({ gustMps: 20 }))).toEqual(['wind']);
    expect(hazardsOf(hour({ code: 45 }))).toEqual(['fog']);
    expect(hazardsOf(hour({ visibilityM: 800 }))).toEqual(['fog']);
  });
  it('says it in words', () => {
    expect(skyText(hour({ code: 73, precipPct: 80 }))).toBe('Snow · 80%');
    expect(skyText(hour({ code: 0, precipPct: 5 }))).toBe('Clear');
    expect(windText(hour({ windMps: 6.26, windFromDeg: 315, gustMps: 12 }))).toBe('NW 14 mph, gusts 27');
    expect(windText(hour({ windMps: 0 }))).toBe('Calm');
    expect(arrivalText(T0 + 2 * H, T0, 'America/Chicago')).toBe('11:00 CST');
    expect(arrivalText(T0 + 24 * H, T0, 'America/Denver')).toBe('Sat 08:00 MST');
    expect(inText(3 * H + 20 * 60_000)).toBe('in 3 h 20 min');
    expect(inText(52 * H)).toBe('in 2 days 4 h');
    expect(inText(60_000)).toBe('now');
  });
});

describe('createRouteWeatherService', () => {
  const answerFor = (url: string): unknown => {
    const lats = new URL(url).searchParams.get('latitude')!.split(',');
    return lats.map(() => ({ timezone: 'America/Chicago', hourly: {
      time: Array.from({ length: 48 }, (_, i) => T0 / 1000 + i * 3600),
      temperature_2m: Array.from({ length: 48 }, () => -2),
      weather_code: Array.from({ length: 48 }, (_, i) => (i === 3 ? 73 : 3)),
      is_day: Array.from({ length: 48 }, () => 1),
    } }));
  };
  function setup() {
    let t = T0;
    const fetchJ = vi.fn(async (url: string) => answerFor(url));
    const name = vi.fn(async (p: LngLat) => `Place ${p[0].toFixed(1)}`);
    const svc = createRouteWeatherService({ fetchJ: fetchJ as never, name, now: () => t });
    return { svc, fetchJ, name, tick: (ms: number) => { t += ms; } };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('no route: says so, asks nothing', () => {
    const s = setup();
    s.svc.update(null);
    expect(s.svc.get().status).toBe('no-route');
    expect(s.fetchJ).not.toHaveBeenCalled();
  });
  it('asks once for the whole route, gives each place its hour, names the places, and asks again when due', async () => {
    const s = setup();
    s.svc.update(input(), { start: 'Start town', end: 'End town' });
    expect(s.svc.get().status).toBe('loading');
    await settle();
    const st = s.svc.get();
    expect(st.status).toBe('ready');
    expect(st.rows.length).toBeGreaterThan(5);
    expect(st.rows[0]!.place).toBe('Start town');
    expect(st.rows[st.rows.length - 1]!.place).toBe('End town');
    expect(st.rows.every((r) => r.hour !== null)).toBe(true);
    // the place reached about 3 h out has the snow hour
    expect(st.rows.some((r) => r.hazards.includes('snow'))).toBe(true);
    for (let i = 0; i < 20; i++) await settle();
    expect(s.svc.get().rows[1]!.place).toMatch(/^Place /);
    s.svc.update(input());
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    s.tick(WEATHER.route.refreshMs);
    s.svc.update(input());
    await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(2);
  });
  it('a failure is said in words and not retried at once', async () => {
    const s = setup();
    s.fetchJ.mockRejectedValueOnce(new Error('down'));
    s.svc.update(input());
    await settle();
    expect(s.svc.get().status).toBe('error');
    expect(s.svc.get().problem).toMatch(/could not load/);
    s.svc.update(input());
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    s.tick(3 * 60_000);
    s.svc.update(input());
    await settle();
    expect(s.svc.get().status).toBe('ready');
  });
  it('an answer that lacks a place is not asked for again at once (it looped over 100 times a second)', async () => {
    const s = setup();
    s.fetchJ.mockImplementation(async (url: string) => (answerFor(url) as unknown[]).map((x, i) => (i === 1 ? {} : x)));
    s.svc.subscribe(() => { if (s.fetchJ.mock.calls.length < 10) s.svc.ensure(input()); }); // as the fuel forecast does
    s.svc.update(input());
    for (let i = 0; i < 20; i++) await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    // another route is asked at once; the same one again after the wait
    s.svc.ensure(input({ routeKey: 'r2' }));
    await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(2);
    s.tick(WEATHER.route.retryMs);
    s.svc.ensure(input({ routeKey: 'r2' }));
    await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(3);
  });
  it('an answer too short, or from other days, is not asked for again at once', async () => {
    const s = setup();
    s.fetchJ.mockImplementation(async (url: string) => (answerFor(url) as Array<{ hourly: { time: number[] } }>).map((x) => ({ ...x, hourly: { ...x.hourly, time: x.hourly.time.map((v) => v - 12 * 86_400) } })));
    s.svc.subscribe(() => { if (s.fetchJ.mock.calls.length < 10) s.svc.ensure(input()); });
    s.svc.update(input());
    for (let i = 0; i < 20; i++) await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
  });
  it('another reader (the fuel forecast) shares the same call: asks only when due, never touches the screen', async () => {
    const s = setup();
    s.svc.update(null);
    s.svc.ensure(input());
    await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    expect(s.svc.get().rows).toEqual([]); // the Weather screen was never opened: nothing shown, nothing named
    expect(s.name).not.toHaveBeenCalled();
    const hours = s.svc.hoursFor(input());
    expect(hours.length).toBeGreaterThan(5);
    expect(hours.every((x) => x.hour !== null)).toBe(true);
    // the screen opens: the forecast is already there, and says so
    s.svc.update(input());
    expect(s.svc.get().status).toBe('ready');
    expect(s.svc.get().rows.length).toBeGreaterThan(5);
    s.svc.ensure(input());
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    // a new route: asked again
    s.svc.ensure(input({ routeKey: 'r2' }));
    await settle();
    expect(s.fetchJ).toHaveBeenCalledTimes(2);
  });
});
