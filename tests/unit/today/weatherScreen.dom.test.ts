// @vitest-environment jsdom
// The Weather screen, hazards first: driven by made-up services (the weather here, the route forecast) and a fake
// compass sensor.
import { describe, expect, it, vi } from 'vitest';
import { weatherScreen, type StopAhead } from '../../../src/today/weatherScreen';
import { createWindCompass } from '../../../src/today/windCompass';
import { parseWeatherNow } from '../../../src/weather/now';
import type { WeatherNowState } from '../../../src/weather/nowService';
import type { RouteWeatherRow, RouteWeatherState } from '../../../src/weather/routeForecastService';
import type { ForecastHour } from '../../../src/weather/routeForecast';
import type { LiveCompass } from '../../../src/weather/compassLive';

const T0 = Date.UTC(2026, 11, 18, 15), H = 3_600_000, MI = 1609.344;
const W = parseWeatherNow({ latitude: 41, longitude: -95, current: { time: '2026-12-18T15:00', temperature_2m: -1, weather_code: 71, wind_speed_10m: 10.7, wind_direction_10m: 270, wind_gusts_10m: 18.3, is_day: 1 } })!;
const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: T0, tempC: -2, precipPct: 0, precipMm: 0, code: 3, windMps: 5, windFromDeg: 270, gustMps: 8, visibilityM: 20_000, isDay: true, dewC: -5, surfaceC: -2, cloudPct: 80, ...p });
const row = (i: number, p: Partial<RouteWeatherRow> = {}, hr: Partial<ForecastHour> = {}): RouteWeatherRow => ({
  cp: { kind: i === 0 ? 'here' : i === 4 ? 'end' : 'way', alongM: i * 60 * MI, aheadM: i * 60 * MI, lngLat: [-100 + i, 41], arriveTs: T0 + i * 1.2 * H },
  place: `Town ${i}`, hour: hour({ ts: T0 + i * H, ...hr }), timezone: 'America/Denver', hazards: [], ice: { level: 0, why: '' }, ...p,
});

function svc<S>(state: S) {
  let s = state;
  const subs = new Set<() => void>();
  return { get: () => s, subscribe: (f: () => void) => { subs.add(f); return () => subs.delete(f); }, refresh: vi.fn(async () => {}), set(p: Partial<S>) { s = { ...s, ...p }; for (const f of subs) f(); } };
}

function setup(rows: RouteWeatherRow[], o: { heading?: number | null; stop?: StopAhead | null; status?: RouteWeatherState['status'] } = {}) {
  const nowSvc = svc<WeatherNowState>({ weather: W, fetchedAt: T0, problem: null, loading: false });
  const routeSvc = svc<RouteWeatherState>({ status: o.status ?? 'ready', rows, live: true, fetchedAt: T0, problem: null });
  const live: LiveCompass = { needsPermission: () => false, requestPermission: vi.fn(async () => true), start: vi.fn(), stop: vi.fn() };
  const along = { start: vi.fn(), stop: vi.fn() };
  const openPlaces = vi.fn(), showMap = vi.fn();
  const s = weatherScreen({
    nowSvc, routeSvc, along, openPlaces, showMap, clock: () => T0, compass: createWindCompass(() => live),
    heading: () => (o.heading === undefined ? 0 : o.heading), stopBefore: () => o.stop ?? null,
  });
  document.body.replaceChildren(s.el);
  s.start();
  return { s, nowSvc, routeSvc, along, live, openPlaces, showMap };
}

const q = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;

describe('weatherScreen', () => {
  const ROWS = [
    row(0),
    row(1, { hazards: ['snow'] }, { code: 75, precipMm: 3, precipPct: 90 }),
    row(2, { ice: { level: 1, why: 'Wet road near freezing (1°)' } }),
    row(3, { hazards: ['ice', 'wind'], ice: { level: 2, why: 'Road wet from snow in the last 3 h, road surface at −4°, clear sky' } }, { gustMps: 26 }),
    row(4),
  ];
  it('leads with the worst hazard ahead, then a stop before it', () => {
    const stop: StopAhead = { stop: { alongM: 120 * MI, offM: 100, stop: { ref: '1', brand: 'pilot', name: 'Made-up Travel Center', lngLat: [0, 0], street: '', city: 'Townsville', state: 'WY' } }, arriveTs: T0 + 2.5 * H, timezone: 'America/Denver', restNote: 'your 10-h break is due about 10:30 MST' };
    const t = setup(ROWS, { stop });
    expect(q('.wx2-worst').dataset.tone).toBe('bad');
    expect(q('.wx2-worst-title').textContent).toBe('Black ice likely');
    expect(q('.wx2-worst-where').textContent).toBe('Town 3 · 11:36 MST · in 3 h 36 min');
    expect(q('.wx2-worst-why').textContent).toContain('road surface at −4°');
    expect(q('.wx2-stop').hidden).toBe(false);
    expect(q('.wx2-stop-where').textContent).toBe('Made-up Travel Center, Townsville, WY · 10:30 MST');
    expect(q('.wx2-stop-why').textContent).toBe('60 mi before Town 3 · your 10-h break is due about 10:30 MST');
    q('.wx2-stop-map').click();
    expect(t.showMap).toHaveBeenCalled();
    expect(t.along.start).toHaveBeenCalled();
    expect(t.nowSvc.refresh).toHaveBeenCalled();
  });
  it('rain and snow, black ice and wind, each with now and the worst ahead', () => {
    setup(ROWS);
    expect(q('[aria-label="Rain and snow"] .wx2-now').textContent).toBe('Now: light snow');
    expect(document.querySelectorAll('.wx2-bars span')).toHaveLength(5);
    expect(q('[aria-label="Rain and snow"] .wx2-line').textContent).toBe('Heavy snow near Town 1 · 09:12 MST');
    expect(q('[aria-label="Black ice"]').dataset.level).toBe('2');
    expect(q('.wx2-scale-words').textContent).toBe('LowWatch · Town 2High · 11:36 MST');
    // heading north, wind from the west: from the left, the arrow on the dial's left
    expect(q('.wx2-wind .wx2-now').textContent).toBe('from your left');
    expect(q('.wx2-wind-big').textContent).toBe('24 mph · gusts 41');
    expect(document.querySelector('.wx2-dial-arrow')!.getAttribute('transform')).toBe('rotate(270 48 48)');
    expect(q('.wx2-wind .wx2-line').textContent).toBe('Gusts 58 at Town 3 · 11:36 MST');
    expect(q('.wx2-places').textContent).toContain('All 5 places');
  });
  it('no hazards: says the route is clear; no heading: north up', () => {
    setup([row(0), row(1), row(4)], { heading: null });
    expect(q('.wx2-worst').dataset.tone).toBe('ok');
    expect(q('.wx2-worst-title').textContent).toBe('No driving hazards');
    expect(q('.wx2-worst-where').textContent).toBe('All the way to Town 4 · 12:48 MST');
    expect(q('.wx2-stop').hidden).toBe(true);
    expect(q('.wx2-wind .wx2-now').textContent).toBe('from the W');
    expect(q('.wx2-dial').dataset.northUp).toBe('true');
    expect(q('.wx2-dial-top').textContent).toBe('N');
  });
  it('no route: the weather here, and asks for a route', () => {
    setup([], { status: 'no-route' });
    expect(q('.wx2-worst-title').textContent).toBe('Snow');
    expect(q('.wx2-worst-why').textContent).toContain('Put a route on the map');
    expect(q('.wx2-places').hidden).toBe(true);
  });
  it('the compass runs only while its fold is open, and stops with the screen', () => {
    const t = setup(ROWS);
    expect(t.live.start).not.toHaveBeenCalled();
    const fold = document.querySelectorAll<HTMLDetailsElement>('.wx2-more')[1]!;
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    expect(t.live.start).toHaveBeenCalled();
    t.s.stop();
    expect(t.live.stop).toHaveBeenCalled();
    expect(t.along.stop).toHaveBeenCalled();
  });
});
