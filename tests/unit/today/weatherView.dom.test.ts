// @vitest-environment jsdom
// Today's weather tile and the Weather screen with its compass: driven by a made-up service and a fake compass sensor.
import { describe, expect, it, vi } from 'vitest';
import type { Heading } from '../../../src/weather/compass';
import type { LiveCompass } from '../../../src/weather/compassLive';
import { parseWeatherNow } from '../../../src/weather/now';
import type { WeatherNowState } from '../../../src/weather/nowService';
import { weatherScreen, weatherTile } from '../../../src/today/weatherView';
import { createWindCompass } from '../../../src/today/windCompass';

const W = parseWeatherNow({ latitude: 41, longitude: -95, current: { time: '2026-12-17T15:00', temperature_2m: 5, weather_code: 3, wind_speed_10m: 6.26, wind_direction_10m: 90, is_day: 1 } })!;

function service(state: WeatherNowState) {
  let s = state;
  const subs = new Set<() => void>();
  return {
    get: () => s,
    subscribe: (f: () => void) => { subs.add(f); return () => subs.delete(f); },
    refresh: vi.fn(async () => {}),
    set(p: Partial<WeatherNowState>) { s = { ...s, ...p }; for (const f of subs) f(); },
  };
}

function fakeCompass(permission = false) {
  let cb: { heading(h: Heading): void; none(): void } | null = null;
  const live: LiveCompass = { needsPermission: () => permission, requestPermission: vi.fn(async () => true), start: vi.fn(), stop: vi.fn() };
  const compass = createWindCompass((on) => { cb = on; return live; });
  return { compass, live, turn: (deg: number, accuracyDeg: number | null = null) => cb!.heading({ deg, accuracyDeg }), none: () => cb!.none() };
}

describe('weatherTile', () => {
  it('loading, then the brief summary; tapping opens', () => {
    const svc = service({ weather: null, fetchedAt: 0, problem: null, loading: true });
    const open = vi.fn();
    const t = weatherTile(svc, open, () => 0);
    expect(t.el.textContent).toContain('Loading');
    svc.set({ weather: W, fetchedAt: 0, loading: false });
    expect(t.el.querySelector('.td-wx-temp')!.textContent).toBe('41°');
    expect(t.el.querySelector('.td-wx-cond')!.textContent).toBe('Cloudy');
    expect(t.el.querySelector('.td-wx-wind')!.textContent).toBe('Wind E 14 mph');
    (t.el as HTMLButtonElement).click();
    expect(open).toHaveBeenCalled();
  });
  it('says how old an old reading is', () => {
    const svc = service({ weather: W, fetchedAt: 0, problem: null, loading: false });
    const t = weatherTile(svc, () => {}, () => 2 * 3_600_000);
    expect(t.el.querySelector('.td-wx-cond')!.textContent).toBe('Cloudy · 2 h ago');
  });
  it('a problem shows in place of the wind', () => {
    const svc = service({ weather: null, fetchedAt: 0, problem: 'The weather could not load.', loading: false });
    expect(weatherTile(svc, () => {}, () => 0).el.textContent).toContain('could not load');
  });
});

describe('weatherScreen and the compass', () => {
  it('shows the details, asks for fresh weather and starts the compass', () => {
    const svc = service({ weather: W, fetchedAt: 0, problem: null, loading: false });
    const c = fakeCompass();
    const s = weatherScreen(svc, () => 60_000, c.compass);
    s.start();
    expect(svc.refresh).toHaveBeenCalled();
    expect(c.live.start).toHaveBeenCalled();
    expect(s.el.querySelector('.wx-temp')!.textContent).toBe('41°F');
    expect(s.el.querySelector('.wx-rows')!.textContent).toContain('14 mph from the E (90°)');
    expect(s.el.querySelector('.wx-when')!.textContent).toContain('updated 1 min ago');
    s.stop();
    expect(c.live.stop).toHaveBeenCalled();
  });
  it('the dial turns against the heading and the wind arrow sits at its bearing', () => {
    const c = fakeCompass();
    c.compass.setWind(90);
    c.turn(90);
    const el = c.compass.el;
    expect(el.querySelector('.wc-turn')!.getAttribute('transform')).toBe('rotate(-90.0 150 150)');
    expect(el.querySelector('.wc-wind')!.getAttribute('transform')).toBe('rotate(90.0 150 150)');
    expect(el.querySelector('.wc-side')!.textContent).toBe('Wind straight ahead');
    expect(el.querySelector('.wc-heading')!.textContent).toBe('Facing E · 90°');
    c.turn(0);
    expect(el.querySelector('.wc-side')!.textContent).toBe('Wind from the right');
  });
  it('asks to calibrate when the device says so', () => {
    const c = fakeCompass();
    c.turn(10, -1);
    expect(c.compass.el.querySelector('.wc-hint')!.textContent).toContain('figure 8 a few times');
  });
  it('no compass: north up, wind by its bearing', () => {
    const c = fakeCompass();
    c.compass.setWind(270);
    c.none();
    expect(c.compass.el.querySelector('.wc-heading')!.textContent).toBe('North is up');
    expect(c.compass.el.querySelector('.wc-side')!.textContent).toBe('Wind from the W');
  });
  it('iPhone/iPad: a button asks permission before the compass starts', async () => {
    const c = fakeCompass(true);
    c.compass.start();
    const btn = c.compass.el.querySelector<HTMLButtonElement>('.wc-allow')!;
    expect(btn.hidden).toBe(false);
    expect(c.live.start).not.toHaveBeenCalled();
    btn.click();
    await vi.waitFor(() => expect(c.live.start).toHaveBeenCalled());
    expect(btn.hidden).toBe(true);
  });
});
