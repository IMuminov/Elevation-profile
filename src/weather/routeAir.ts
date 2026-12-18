// The weather the fuel forecast drives through (pure): the route forecast's own places (every WEATHER.route.spacingM,
// the same places and the same one call as Today → Weather) turned into spans of the route, each with one wind,
// temperature and wet/dry road. The places already passed keep the weather they had when the truck went by, so a trip
// started mid-route is modelled with the weather behind, where the truck is, and ahead. Plus the road's own heading
// every few hundred metres, so a span's one wind is a headwind or a crosswind as the road bends.
import { WEATHER } from '../config';
import type { LngLat } from '../types';
import { bearing, haversine } from '../util/geo';
import type { ForecastHour } from './routeForecast';
import type { RouteCheckpoint } from './routePlan';
import { blendUv, fromUv, toUv } from './vector';

/** One place's weather (10 m wind as the forecast gives it). */
export interface WeatherPoint {
  alongM: number;
  windMps: number;
  /** Where the wind comes from (degrees). */
  windFromDeg: number;
  tempC: number | null;
  precipMm: number | null;
}

/** One stretch of the route with one weather. Metres along the route; wind at 10 m. */
export interface RouteWeatherSpan {
  fromM: number;
  toM: number;
  windMps: number;
  windFromDeg: number;
  tempC: number | null;
  wet: boolean;
}

const r1 = (x: number): number => Math.round(x * 10) / 10;

/** A forecast hour as a point; null when it has no wind (the span then falls back to still air). */
export function pointOf(alongM: number, hour: ForecastHour | null): WeatherPoint | null {
  if (!hour || hour.windMps === null || hour.windFromDeg === null) return null;
  return { alongM, windMps: r1(hour.windMps), windFromDeg: Math.round(hour.windFromDeg), tempC: hour.tempC === null ? null : r1(hour.tempC), precipMm: hour.precipMm };
}

/** Spans between neighbouring points (wind vector-averaged, temperature and rain averaged); none before the first. */
export function spansOf(points: readonly WeatherPoint[], totalM: number): RouteWeatherSpan[] {
  const ps = [...points].sort((a, b) => a.alongM - b.alongM);
  const out: RouteWeatherSpan[] = [];
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i]!, b = ps[i + 1];
    const toM = b ? b.alongM : totalM;
    if (!(toM - a.alongM >= 1)) continue;
    const both = b ? [a, b] : [a];
    const uv = blendUv(both.map((p) => ({ ...toUv(p.windMps, p.windFromDeg), w: 1 })));
    const w = fromUv(uv.u, uv.v);
    const temps = both.map((p) => p.tempC).filter((t): t is number => t !== null);
    const rain = both.map((p) => p.precipMm ?? 0);
    out.push({
      fromM: a.alongM, toM, windMps: r1(w.speedMps), windFromDeg: Math.round(w.dirDeg),
      tempC: temps.length ? r1(temps.reduce((s, t) => s + t, 0) / temps.length) : null,
      wet: rain.reduce((s, x) => s + x, 0) / rain.length >= WEATHER.wetMm,
    });
  }
  return out;
}

/** A row of the route forecast: where, and the hour the truck is there. */
export interface PlacedHour { cp: RouteCheckpoint; hour: ForecastHour | null }

/**
 * The places' weather kept for one route: each fixed place (start, way, end) takes its newest forecast for the hour the
 * truck gets there, and keeps it once passed (the forecast then no longer asks for it). Where the truck is now counts
 * at the fixed place just behind it, only while nothing is known there, so the spans do not move every minute.
 */
export function createWeatherMemory(spacingM: number = WEATHER.route.spacingM): {
  update(routeKey: string, rows: readonly PlacedHour[], totalM: number): RouteWeatherSpan[];
} {
  let key = '';
  const points = new Map<number, WeatherPoint>();
  return {
    update(routeKey, rows, totalM) {
      if (routeKey !== key) { key = routeKey; points.clear(); }
      for (const r of rows) {
        const at = r.cp.kind === 'here' ? Math.floor(r.cp.alongM / spacingM) * spacingM : r.cp.alongM;
        const k = Math.round(at);
        if (r.cp.kind === 'here' && points.has(k)) continue;
        const p = pointOf(at, r.hour);
        if (p) points.set(k, p);
      }
      return spansOf([...points.values()], totalM);
    },
  };
}

/** Text that changes only when the spans do (for cache keys). */
export const spansKey = (spans: readonly RouteWeatherSpan[]): string =>
  spans.map((s) => `${Math.round(s.fromM)}-${Math.round(s.toM)}:${s.windMps}@${s.windFromDeg}:${s.tempC ?? '-'}:${s.wet ? 1 : 0}`).join('|');

/**
 * The road's heading (degrees) every `stepM` from the route's start, over ±stepM/2 around each place. NaN where the
 * road is too short to tell. `points` are the elevation profile's (d metres along the route, lng, lat), d ascending.
 */
export function routeHeadings(points: ReadonlyArray<{ d: number; lng: number; lat: number }>, stepM: number = WEATHER.route.headingStepM): Float64Array {
  const n = points.length;
  if (n < 2) return new Float64Array(0);
  const total = points[n - 1]!.d;
  const count = Math.floor(total / stepM) + 1;
  const out = new Float64Array(count);
  let j = 0;
  const at = (d: number): LngLat => {
    const x = Math.min(Math.max(d, 0), total);
    while (j > 0 && points[j]!.d > x) j--;
    while (j < n - 2 && points[j + 1]!.d < x) j++;
    const a = points[j]!, b = points[j + 1]!;
    const t = b.d > a.d ? (x - a.d) / (b.d - a.d) : 0;
    return [a.lng + (b.lng - a.lng) * t, a.lat + (b.lat - a.lat) * t];
  };
  for (let i = 0; i < count; i++) {
    const a = at(i * stepM - stepM / 2), b = at(i * stepM + stepM / 2);
    out[i] = haversine(a, b) < stepM / 10 ? NaN : bearing(a, b);
  }
  return out;
}
