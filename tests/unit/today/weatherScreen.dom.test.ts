// @vitest-environment jsdom
// The Weather screen, adaptive: driven by made-up services (the weather here, the route forecast) and a fake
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
    row(3, { hazards: ['ice', 'wind'], ice: { level: 2, why: 'Road wet from snow in the last 3 h, road surface at −4°, clear sky' } }, { gustMps: 26, surfaceC: -4 }),
    row(4),
  ];
  it('black ice ahead takes the big card, then the other hazards small, then a stop before it', () => {
    const stop: StopAhead = { stop: { alongM: 120 * MI, offM: 100, stop: { ref: '1', brand: 'pilot', name: 'Made-up Travel Center', lngLat: [0, 0], street: '', city: 'Townsville', state: 'WY' } }, arriveTs: T0 + 2.5 * H, timezone: 'America/Denver', restNote: 'your 10-h break is due about 10:30 MST' };
    const t = setup(ROWS, { stop });
    expect(q('.wxh').dataset.kind).toBe('ice');
    expect(q('.wxh-cap').textContent).toBe('Black ice · in 3 h 36 min');
    expect(q('.wxh-title').textContent).toBe('Black icelikely');
    expect(q('.wxh-big').textContent).toBe('−4°');
    expect(q('.wxh-sub').textContent).toContain('Town 3 · 11:36 MST');
    expect(q('.wxh-sub').textContent).toContain('road surface at −4°');
    expect(document.querySelector('.wxa-ice')).not.toBeNull();
    const tiles = [...document.querySelectorAll<HTMLElement>('.wxh-tile')];
    expect(tiles.map((x) => `${x.textContent}:${x.dataset.level}`)).toEqual(['SnowFrom 09:12:2', 'WindGusts 58:2', 'RainNone:0']);
    expect(q('.wx2-stop').hidden).toBe(false);
    expect(q('.wx2-stop-where').textContent).toBe('Made-up Travel Center, Townsville, WY · 10:30 MST');
    expect(q('.wx2-stop-why').textContent).toBe('60 mi before Town 3 · your 10-h break is due about 10:30 MST');
    q('.wx2-stop-map').click();
    expect(t.showMap).toHaveBeenCalled();
    expect(t.along.start).toHaveBeenCalled();
    expect(t.nowSvc.refresh).toHaveBeenCalled();
  });
  it('the road line: here, where the weather turns, the end; all places one tap away', () => {
    const t = setup(ROWS);
    const li = [...document.querySelectorAll<HTMLElement>('.wxr li')];
    expect(li.map((x) => x.dataset.h)).toEqual(['none', 'snow', 'none', 'ice', 'none']);
    expect(li[0]!.querySelector('.wxr-place')!.textContent).toBe('Now You are here');
    expect(li[3]!.querySelector('.wxr-chip')!.textContent).toBe('Black ice');
    expect(li[4]!.querySelector('.wxr-place')!.textContent).toBe('12:48 Town 4');
    q('.wxr-all').click();
    expect(t.openPlaces).toHaveBeenCalled();
    expect(q('.wxr-all').textContent).toBe('All 5 places');
  });
  it('only wind on the way: the wind card, against the truck', () => {
    // the road runs east (west to east), the wind from the north: from the truck's left
    setup([row(0), row(1), row(2, { hazards: ['wind'] }, { gustMps: 23.2, windMps: 13.9, windFromDeg: 0 }), row(4)]);
    expect(q('.wxh').dataset.kind).toBe('wind');
    expect(q('.wxh-big').textContent).toBe('52 mph');
    expect(q('.wxh-side').textContent).toBe('Wind from your left');
    expect(q('.wxa-windpic').getAttribute('aria-label')).toBe('Seen from above: the wind from your left');
    expect(document.querySelectorAll('.wxh .wxa-bar')).toHaveLength(4);
  });
  it('nothing on the way: a clear card, with the moon at night', () => {
    const t = setup([row(0, {}, { tempC: 18 }), row(1, {}, { tempC: 22 }), row(4, {}, { tempC: 15 })], { heading: null });
    expect(q('.wxh').dataset.kind).toBe('clear');
    expect(q('.wxh-title').textContent).toBe('Clear allthe way');
    expect(q('.wxh-sub').textContent).toBe('Light snow here, dry roads to Town 4 · 12:48 MST');
    expect([...document.querySelectorAll('.wxh-stat')].map((x) => x.textContent)).toEqual(['22°', '15°', '18 mph']);
    expect(document.querySelector('.wxa-sun')).not.toBeNull();
    expect(q('.wx2-stop').hidden).toBe(true);
    t.nowSvc.set({ weather: { ...W, isDay: false } });
    expect(q('.wxh').dataset.night).toBe('true');
    expect(document.querySelector('.wxa-moon')).not.toBeNull();
  });
  it('the big card is rebuilt only when what it says changes', () => {
    const t = setup(ROWS);
    const card = q('.wxh');
    t.routeSvc.set({ fetchedAt: T0 + 1 });
    expect(q('.wxh')).toBe(card);
    t.routeSvc.set({ rows: [row(0), row(4)] });
    expect(q('.wxh')).not.toBe(card);
  });
  it('no route: the weather here, and asks for a route', () => {
    setup([], { status: 'no-route' });
    // light snow at −1° here: the snow leads, the ice under it is a watch
    expect(q('.wxh').dataset.kind).toBe('snow');
    expect(q('.wxh-cap').textContent).toBe('Snow ahead · now');
    expect(q('.wxh-title').textContent).toBe('Snownow');
    expect(q('.wxh-sub').textContent).toBe('Where you are, now. Put a route on the map to see what is ahead.');
    expect([...document.querySelectorAll('.wxh-tile')].map((x) => x.textContent)).toEqual(['WindGusts 41', 'Black iceWatch', 'RainNone']);
    expect(q('.wxr-card').hidden).toBe(true);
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
