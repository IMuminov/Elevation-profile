// Weather on each route, side by side: the summary of each route and which has the best weather. Made-up forecasts.
import { describe, expect, it } from 'vitest';
import type { ForecastHour, Hazard } from '../../../src/weather/routeForecast';
import type { RouteWeatherRow } from '../../../src/weather/routeForecastService';
import { bestWeather, dayClock, placesToShow, summarizeWeather } from '../../../src/weather/routesCompare';

const H = 3_600_000, T0 = Date.UTC(2026, 11, 22, 15), MI = 1609.344; // a Tuesday, 08:00 in Denver
const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: T0, tempC: 5, precipPct: 0, precipMm: 0, code: 1, windMps: 4, windFromDeg: 270, gustMps: 6, visibilityM: 20_000, isDay: true, dewC: 2, surfaceC: 5, cloudPct: 20, ...p });
const row = (i: number, p: { hazards?: Hazard[]; tempC?: number; known?: boolean } = {}): RouteWeatherRow => ({
  cp: { kind: i === 0 ? 'start' : 'way', alongM: i * 50 * MI, aheadM: i * 50 * MI, lngLat: [-110 + i, 41], arriveTs: T0 + i * H },
  place: `Town ${i}`, hour: p.known === false ? null : hour({ ts: T0 + i * H, tempC: p.tempC ?? 5 }), timezone: 'America/Denver',
  hazards: p.hazards ?? [], ice: { level: p.hazards?.includes('ice') ? 2 : 0, why: '' },
});
const clear = (n: number): RouteWeatherRow[] => Array.from({ length: n }, (_, i) => row(i));

describe('weather on each route', () => {
  it('a clear route says so, with its temperatures', () => {
    const s = summarizeWeather([row(0, { tempC: -4 }), row(1, { tempC: 12 }), row(2)]);
    expect(s).toMatchObject({ worst: null, score: 0, covered: 1, headline: 'Clear the whole way', detail: '−4° to 12°' });
  });

  it('the worst hazard leads, with the place and the time there; each hazard counted by places', () => {
    const s = summarizeWeather([row(0), row(1, { hazards: ['wind'] }), row(2, { hazards: ['snow'] }), row(3, { hazards: ['snow', 'wind'] })]);
    expect(s.headline).toBe('Snow · Town 2 · Tue 10:00');
    expect(s.counts).toEqual({ snow: 2, wind: 2 });
    expect(s.score).toBe(2 * 4 + 2 * 2);
    expect(s.detail).toBe('Snow at 2 places · strong wind at 2 places · 5°');
    expect(summarizeWeather([row(0, { hazards: ['ice'] })]).detail).toMatch(/^Black ice at 1 place/);
  });

  it('beyond the forecast: says how far it goes, and nothing at all before it loads', () => {
    expect(summarizeWeather([row(0), row(1, { known: false })]).headline).toBe('Clear as far as the forecast goes');
    expect(summarizeWeather([row(0, { known: false })])).toMatchObject({ headline: 'No forecast yet', covered: 0, detail: '' });
  });

  it('"Best weather" only for a route clearly better than every other, and only when all can be judged', () => {
    const snowy = summarizeWeather([row(0), row(1, { hazards: ['snow'] }), row(2, { hazards: ['snow'] })]);
    const windy = summarizeWeather([row(0), row(1, { hazards: ['wind'] }), row(2)]);
    const fine = summarizeWeather(clear(3));
    expect(bestWeather([snowy, fine])).toBe(1);
    expect(bestWeather([snowy, windy, fine])).toBeNull(); // windy is only 2 worse than clear
    expect(bestWeather([snowy, windy])).toBe(1);
    expect(bestWeather([fine, fine])).toBeNull();
    expect(bestWeather([fine])).toBeNull();
    expect(bestWeather([snowy, summarizeWeather([row(0), row(1, { known: false })])])).toBeNull();
  });

  it('lists the start, the end and where the weather changes, at most the number asked', () => {
    const rows = Array.from({ length: 20 }, (_, i) => row(i, { hazards: i === 7 || i === 8 ? ['snow'] : [] }));
    const shown = placesToShow(rows, 6);
    expect(shown).toHaveLength(6);
    expect(shown[0]).toBe(rows[0]);
    expect(shown.at(-1)).toBe(rows[19]);
    expect(shown).toContain(rows[7]);
    expect(placesToShow(rows.slice(0, 4), 6)).toHaveLength(4);
  });

  it('the day and time in the place\'s own zone', () => {
    expect(dayClock(T0, 'America/Denver')).toBe('Tue 08:00');
    expect(dayClock(T0, 'America/Chicago')).toBe('Tue 09:00');
  });
});
