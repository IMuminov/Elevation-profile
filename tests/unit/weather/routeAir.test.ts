import { describe, expect, it } from 'vitest';
import { createWeatherMemory, pointOf, routeHeadings, spansKey, spansOf, type PlacedHour } from '../../../src/weather/routeAir';
import type { ForecastHour } from '../../../src/weather/routeForecast';
import type { RouteCheckpoint } from '../../../src/weather/routePlan';

const MI = 1609.344;
const hour = (p: Partial<ForecastHour> = {}): ForecastHour => ({ ts: 0, tempC: 5, precipPct: 0, precipMm: 0, code: 0, windMps: 4, windFromDeg: 270, gustMps: 6, visibilityM: 20_000, isDay: true, dewC: null, surfaceC: null, cloudPct: null, ...p });
const cp = (kind: RouteCheckpoint['kind'], alongM: number): RouteCheckpoint => ({ kind, alongM, lngLat: [0, 0], aheadM: 0, arriveTs: 0 });

describe('route weather spans', () => {
  it('a point needs a wind; none → still air there', () => {
    expect(pointOf(0, null)).toBeNull();
    expect(pointOf(0, hour({ windMps: null }))).toBeNull();
    expect(pointOf(10, hour())).toMatchObject({ alongM: 10, windMps: 4, windFromDeg: 270, tempC: 5 });
  });
  it('one span per pair of places: the wind vector-averaged, the temperature and rain averaged', () => {
    const spans = spansOf([
      { alongM: 0, windMps: 10, windFromDeg: 0, tempC: 0, precipMm: 0 },
      { alongM: 50 * MI, windMps: 10, windFromDeg: 90, tempC: 10, precipMm: 1 },
      { alongM: 100 * MI, windMps: 6, windFromDeg: 90, tempC: 10, precipMm: 0 },
    ], 100 * MI);
    expect(spans).toHaveLength(2);
    expect(spans[0]!.fromM).toBe(0);
    expect(spans[0]!.toM).toBe(50 * MI);
    expect(spans[0]!.windFromDeg).toBe(45);
    expect(spans[0]!.windMps).toBeCloseTo(7.1, 1);
    expect(spans[0]!.tempC).toBe(5);
    expect(spans[0]!.wet).toBe(true);
    expect(spans[1]!.windMps).toBe(8);
    expect(spans[1]!.wet).toBe(true); // 0.5 mm/h on average
  });
  it('the last place before the end covers the rest of the route alone', () => {
    const spans = spansOf([{ alongM: 0, windMps: 3, windFromDeg: 180, tempC: null, precipMm: null }], 1000);
    expect(spans).toEqual([{ fromM: 0, toM: 1000, windMps: 3, windFromDeg: 180, tempC: null, wet: false }]);
  });
});

describe('weather memory', () => {
  const S = 50 * MI;
  it('keeps the weather of places already passed, and takes the newest forecast for those ahead', () => {
    const m = createWeatherMemory(S);
    const first: PlacedHour[] = [{ cp: cp('start', 0), hour: hour({ windMps: 2 }) }, { cp: cp('way', S), hour: hour({ windMps: 4 }) }, { cp: cp('end', 2 * S), hour: hour({ windMps: 6 }) }];
    expect(m.update('r', first, 2 * S)).toHaveLength(2);
    // driving past the 50-mi place: the forecast now starts where the truck is
    const later: PlacedHour[] = [{ cp: cp('here', 1.2 * S), hour: hour({ windMps: 9 }) }, { cp: cp('end', 2 * S), hour: hour({ windMps: 7 }) }];
    const spans = m.update('r', later, 2 * S);
    expect(spans.map((s) => s.fromM)).toEqual([0, S]);
    expect(spans[0]!.windMps).toBe(3); // the start (2) and the passed place (4): kept
    expect(spans[1]!.windMps).toBe(5.5); // the passed place (4) and the end's new forecast (7)
  });
  it('a trip started mid-route: where the truck is counts at the fixed place behind it, and the spans stay put', () => {
    const m = createWeatherMemory(S);
    const a = m.update('r', [{ cp: cp('here', 1.3 * S), hour: hour({ windMps: 5 }) }, { cp: cp('way', 2 * S), hour: hour() }, { cp: cp('end', 3 * S), hour: hour() }], 3 * S);
    expect(a.map((s) => s.fromM)).toEqual([S, 2 * S]);
    const b = m.update('r', [{ cp: cp('here', 1.5 * S), hour: hour({ windMps: 8 }) }, { cp: cp('way', 2 * S), hour: hour() }, { cp: cp('end', 3 * S), hour: hour() }], 3 * S);
    expect(spansKey(b)).toBe(spansKey(a)); // a minute later: no change, no new run
  });
  it('forgets everything on a new route', () => {
    const m = createWeatherMemory(S);
    m.update('r', [{ cp: cp('start', 0), hour: hour() }, { cp: cp('end', S), hour: hour() }], S);
    expect(m.update('r2', [{ cp: cp('end', S), hour: hour() }], S)).toEqual([]);
  });
});

describe('route headings', () => {
  it('east along a parallel reads about 90°, north about 0°', () => {
    const east = Array.from({ length: 101 }, (_, i) => ({ d: i * 100, lng: -100 + (i * 100) / 85_000, lat: 40 }));
    const h = routeHeadings(east, 500);
    expect(h.length).toBe(21);
    for (const x of h) expect(x).toBeCloseTo(90, 0);
    const north = Array.from({ length: 11 }, (_, i) => ({ d: i * 1000, lng: -100, lat: 40 + (i * 1000) / 111_000 }));
    expect(routeHeadings(north, 500)[5]!).toBeCloseTo(0, 0);
  });
  it('too few points: none', () => {
    expect(routeHeadings([{ d: 0, lng: 0, lat: 0 }])).toHaveLength(0);
  });
});
