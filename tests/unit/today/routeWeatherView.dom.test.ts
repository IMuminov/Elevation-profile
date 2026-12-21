// @vitest-environment jsdom
// "Along the route" on the Weather screen: driven by a made-up service state.
import { describe, expect, it, vi } from 'vitest';
import { routeWeatherSection, warningText } from '../../../src/today/routeWeatherView';
import type { RouteWeatherRow, RouteWeatherState } from '../../../src/weather/routeForecastService';
import type { ForecastHour } from '../../../src/weather/routeForecast';

const T0 = Date.UTC(2026, 11, 18, 15, 0);
const H = 3_600_000;
const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: T0, tempC: 5, precipPct: 0, precipMm: 0, code: 3, windMps: 6.26, windFromDeg: 315, gustMps: 12, visibilityM: 20_000, isDay: true, dewC: null, surfaceC: null, cloudPct: null, ...p });
const row = (p: Partial<RouteWeatherRow> & { kind: RouteWeatherRow['cp']['kind']; at: number; mi: number }): RouteWeatherRow => ({
  cp: { kind: p.kind, alongM: p.mi * 1609.344, aheadM: p.mi * 1609.344, lngLat: [-95, 41], arriveTs: T0 + p.at },
  place: p.place ?? null, hour: p.hour === undefined ? hour() : p.hour, timezone: 'America/Chicago', hazards: p.hazards ?? [], ice: { level: 0, why: '' },
});

function service(state: RouteWeatherState) {
  let s = state;
  const subs = new Set<() => void>();
  return { get: () => s, subscribe: (f: () => void) => { subs.add(f); return () => subs.delete(f); }, set(p: Partial<RouteWeatherState>) { s = { ...s, ...p }; for (const f of subs) f(); } };
}

const ROWS = [
  row({ kind: 'here', at: 0, mi: 0, place: 'Where you are' }),
  row({ kind: 'way', at: 2 * H, mi: 100, place: 'Lincoln, NE', hour: hour({ code: 73, precipPct: 80, tempC: -3 }), hazards: ['snow'] }),
  row({ kind: 'end', at: 30 * H, mi: 300, place: 'Denver, CO', hour: null }),
];

describe('routeWeatherSection', () => {
  it('lists each place with its time, sky, wind and warning', () => {
    const svc = service({ status: 'ready', rows: ROWS, live: true, fetchedAt: T0, problem: null });
    const s = routeWeatherSection({ svc, now: () => T0, rests: true, setRests: vi.fn(), setLeaveAt: vi.fn() });
    s.draw();
    const items = [...s.el.querySelectorAll('.rw-row')];
    expect(items).toHaveLength(3);
    expect(items[0]!.querySelector('.rw-time')!.textContent).toBe('Now');
    expect(items[1]!.textContent).toContain('11:00 CST');
    expect(items[1]!.textContent).toContain('in 2 h · 100 mi');
    expect(items[1]!.textContent).toContain('Snow · 80%');
    expect(items[1]!.textContent).toContain('Wind NW 14 mph, gusts 27');
    expect(items[1]!.querySelector('.rw-temp')!.textContent).toBe('−3°');
    expect((items[1] as HTMLElement).dataset.hazard).toBe('snow');
    expect(items[2]!.textContent).toContain('Too far ahead for a forecast');
    expect(s.el.querySelector('.rw-warn')!.textContent).toBe('⚠️ Snow at Lincoln, NE · 11:00 CST');
    // driving: the times run from the truck, no "Leaving"
    expect(s.el.querySelector<HTMLElement>('.rw-leave')!.hidden).toBe(true);
  });
  it('a reload keeps the rows on screen, so the page never shrinks under the reader', () => {
    const svc = service({ status: 'ready', rows: ROWS, live: true, fetchedAt: T0, problem: null });
    const s = routeWeatherSection({ svc, now: () => T0, rests: true, setRests: vi.fn(), setLeaveAt: vi.fn() });
    s.draw();
    svc.set({ status: 'loading' });
    s.draw();
    expect(s.el.querySelectorAll('.rw-row')).toHaveLength(3);
    svc.set({ status: 'error', problem: 'could not load' });
    s.draw();
    expect(s.el.querySelectorAll('.rw-row')).toHaveLength(3);
    expect(s.el.querySelector('.rw-foot')!.textContent).toBe('could not load');
  });
  it('not driving: "Leaving" and the rest breaks change the plan', () => {
    const svc = service({ status: 'ready', rows: ROWS.slice(1), live: false, fetchedAt: T0, problem: null });
    const setLeaveAt = vi.fn(), setRests = vi.fn();
    const s = routeWeatherSection({ svc, now: () => T0, rests: true, setRests, setLeaveAt });
    document.body.append(s.el);
    s.draw();
    expect(s.el.querySelector<HTMLElement>('.rw-leave')!.hidden).toBe(false);
    const input = s.el.querySelector<HTMLInputElement>('#rw-leave')!;
    input.value = '2026-12-19T06:30';
    input.dispatchEvent(new Event('change'));
    expect(setLeaveAt).toHaveBeenCalledWith(new Date('2026-12-19T06:30').getTime());
    expect(s.el.querySelector('.rw-now-btn')!.getAttribute('aria-pressed')).toBe('false');
    s.el.querySelector<HTMLButtonElement>('.rw-now-btn')!.click();
    expect(setLeaveAt).toHaveBeenLastCalledWith(null);
    const box = s.el.querySelector<HTMLInputElement>('#rw-rests')!;
    expect(box.checked).toBe(true);
    box.click();
    expect(setRests).toHaveBeenCalledWith(false);
  });
  it('no route, loading and a failure are said in words', () => {
    const svc = service({ status: 'no-route', rows: [], live: false, fetchedAt: 0, problem: null });
    const s = routeWeatherSection({ svc, now: () => T0, rests: true, setRests: vi.fn(), setLeaveAt: vi.fn() });
    svc.subscribe(s.draw);
    expect(s.el.textContent).toContain('No route on the map');
    expect(s.el.querySelector<HTMLElement>('.rw-rests')!.hidden).toBe(true);
    svc.set({ status: 'loading' });
    expect(s.el.textContent).toContain('Loading the forecast');
    svc.set({ status: 'error', problem: 'The forecast along the route could not load.' });
    expect(s.el.textContent).toContain('could not load');
    expect(s.el.querySelectorAll('.rw-row')).toHaveLength(0);
  });
  it('the warning counts the other places', () => {
    const more = [...ROWS, row({ kind: 'way', at: 3 * H, mi: 150, place: 'Ogallala, NE', hazards: ['wind'] })];
    expect(warningText(more, T0)).toBe('Snow at Lincoln, NE · 11:00 CST (and 1 more place)');
    expect(warningText(ROWS.slice(0, 1), T0)).toBeNull();
  });
});
