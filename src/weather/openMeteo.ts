// Open-Meteo (primary weather source; CC BY 4.0, no key). Several points go in one call; the answer is one object per point.
import { WEATHER } from '../config';
import { fetchJson } from '../util/http';
import type { LngLat } from '../types';
import type { WeatherSample, WeatherSeries, WeatherSource, WeatherSourceName } from './types';

const day = (ts: number): string => new Date(ts).toISOString().slice(0, 10);

export function openMeteoUrl(base: string, points: readonly LngLat[], fromTs: number, toTs: number): string {
  const lat = points.map((c) => c[1].toFixed(3)).join(','), lng = points.map((c) => c[0].toFixed(3)).join(',');
  return `${base}?latitude=${lat}&longitude=${lng}&start_date=${day(fromTs)}&end_date=${day(toTs)}&hourly=${WEATHER.openMeteo.hourly}&wind_speed_unit=ms&timezone=GMT`;
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** One point's object → a series (hours with no wind reading are dropped). Anything unexpected → an empty series. */
function parsePoint(o: unknown, source: WeatherSourceName): WeatherSeries | null {
  if (typeof o !== 'object' || o === null) return null;
  const r = o as { latitude?: unknown; longitude?: unknown; hourly?: Record<string, unknown> };
  const lat = num(r.latitude), lng = num(r.longitude), hr = r.hourly;
  if (lat === null || lng === null || !hr) return null;
  const times = arr(hr['time']), speed = arr(hr['wind_speed_10m']), dir = arr(hr['wind_direction_10m']);
  const gust = arr(hr['wind_gusts_10m']), temp = arr(hr['temperature_2m']), rain = arr(hr['precipitation']), pres = arr(hr['surface_pressure']);
  const samples: WeatherSample[] = [];
  times.forEach((t, i) => {
    const ts = typeof t === 'string' ? Date.parse(`${t}Z`) : NaN;
    const s = num(speed[i]), d = num(dir[i]);
    if (!Number.isFinite(ts) || s === null || d === null) return;
    samples.push({ ts, speedMps: s, dirDeg: d, gustMps: num(gust[i]), tempC: num(temp[i]), precipMm: num(rain[i]), pressureHpa: num(pres[i]) });
  });
  // Open-Meteo snaps to its grid: the answer's own place is the truth, not the one asked for.
  return samples.length ? { lngLat: [lng, lat], samples, source } : null;
}

/** The response of a call: an array (several points) or one object (one point). */
export function parseOpenMeteo(json: unknown, source: WeatherSourceName): WeatherSeries[] {
  return (Array.isArray(json) ? json : [json]).map((o) => parsePoint(o, source)).filter((s): s is WeatherSeries => s !== null);
}

export function openMeteoSource(name: 'open-meteo' | 'open-meteo-archive', fetchJ: typeof fetchJson = fetchJson): WeatherSource {
  const base = name === 'open-meteo' ? WEATHER.openMeteo.historical : WEATHER.openMeteo.archive;
  return {
    name,
    async hourly(points, fromTs, toTs, signal) {
      const out: WeatherSeries[] = [];
      for (let i = 0; i < points.length; i += WEATHER.openMeteo.maxPointsPerCall) {
        const chunk = points.slice(i, i + WEATHER.openMeteo.maxPointsPerCall);
        out.push(...parseOpenMeteo(await fetchJ<unknown>(openMeteoUrl(base, chunk, fromTs, toTs), { timeoutMs: WEATHER.requestTimeoutMs, signal }), name));
      }
      return out;
    },
  };
}
