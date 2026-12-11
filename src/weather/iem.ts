// Iowa Environmental Mesonet ASOS airport observations (measured cross-check and fallback; PLAN Part 7.1). CSV in
// knots, °F, in/h and inHg (sea-level altimeter), out in SI with station pressure.
import { WEATHER } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import { fetchJson, fetchResponse } from '../util/http';
import { statesNear } from './states';
import type { WeatherSample, WeatherSeries, WeatherSource } from './types';
import { standardPressureHpa } from './vector';

const KT = 0.514444, IN_HG = 33.8639, IN = 25.4;

export interface Station { id: string; lngLat: LngLat; elevationM: number }

/** The altimeter setting is sea-level pressure; the pressure at the station's height follows the standard atmosphere. */
export const stationPressureHpa = (altimeterInHg: number, elevationM: number): number =>
  altimeterInHg * IN_HG * (standardPressureHpa(elevationM) / 1013.25);

const field = (cols: readonly string[], head: Record<string, number>, name: string): number | null => {
  const raw = cols[head[name] ?? -1];
  if (raw === undefined || raw === '' || raw === 'M') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** The IEM CSV (`format=onlycomma`, `missing=empty`) → series per station. `stations` gives each id's place and height. */
export function parseAsosCsv(csv: string, stations: ReadonlyMap<string, Station>): WeatherSeries[] {
  const lines = csv.split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  const header = lines.shift()?.split(',');
  if (!header) return [];
  const head = Object.fromEntries(header.map((n, i) => [n, i]));
  const by = new Map<string, WeatherSample[]>();
  for (const line of lines) {
    const c = line.split(',');
    const id = c[head['station'] ?? 0] ?? '';
    const st = stations.get(id);
    const ts = Date.parse(`${(c[head['valid'] ?? 1] ?? '').replace(' ', 'T')}:00Z`);
    const sknt = field(c, head, 'sknt');
    if (!st || !Number.isFinite(ts) || sknt === null) continue;
    const alti = field(c, head, 'alti'), tmpf = field(c, head, 'tmpf'), p01i = field(c, head, 'p01i'), gust = field(c, head, 'gust');
    const sample: WeatherSample = {
      ts, speedMps: sknt * KT, dirDeg: field(c, head, 'drct') ?? 0, gustMps: gust === null ? null : gust * KT,
      tempC: tmpf === null ? null : (tmpf - 32) / 1.8, precipMm: p01i === null ? null : p01i * IN,
      pressureHpa: alti === null ? null : stationPressureHpa(alti, st.elevationM),
    };
    const list = by.get(id) ?? [];
    list.push(sample);
    by.set(id, list);
  }
  return [...by.entries()].map(([id, samples]) => ({ lngLat: stations.get(id)!.lngLat, samples: samples.sort((a, b) => a.ts - b.ts), source: 'iem' as const }));
}

interface NetworkGeo { features?: Array<{ id?: string; properties?: { elevation?: number; online?: boolean }; geometry?: { coordinates?: number[] } }> }

export function parseNetwork(json: unknown): Station[] {
  const out: Station[] = [];
  for (const f of (json as NetworkGeo).features ?? []) {
    const c = f.geometry?.coordinates;
    if (f.id && c && typeof c[0] === 'number' && typeof c[1] === 'number' && f.properties?.online !== false) out.push({ id: f.id, lngLat: [c[0], c[1]], elevationM: f.properties?.elevation ?? 0 });
  }
  return out;
}

/** For each point, the nearest station within `maxStationKm` (stations may repeat). */
export function nearestStations(points: readonly LngLat[], stations: readonly Station[]): Station[] {
  const chosen = new Map<string, Station>();
  for (const p of points) {
    let best: Station | null = null, bestD = WEATHER.iem.maxStationKm * 1000;
    for (const s of stations) { const d = haversine(p, s.lngLat); if (d < bestD) { bestD = d; best = s; } }
    if (best) chosen.set(best.id, best);
  }
  return [...chosen.values()];
}

export function asosUrl(ids: readonly string[], fromTs: number, toTs: number): string {
  const a = new Date(fromTs), b = new Date(toTs + 86_400_000); // the end day is exclusive
  const q = ids.map((s) => `station=${encodeURIComponent(s)}`).join('&');
  const d = (x: Date, n: 1 | 2) => `year${n}=${x.getUTCFullYear()}&month${n}=${x.getUTCMonth() + 1}&day${n}=${x.getUTCDate()}`;
  return `${WEATHER.iem.asos}?${q}&data=sknt&data=drct&data=gust&data=tmpf&data=p01i&data=alti&${d(a, 1)}&${d(b, 2)}&tz=Etc/UTC&format=onlycomma&latlon=yes&missing=empty&trace=0.0001&report_type=3&report_type=4`;
}

export interface IemDeps { json: typeof fetchJson; text: (url: string, signal?: AbortSignal) => Promise<string> }
export const iemDeps: IemDeps = {
  json: fetchJson,
  text: async (url, signal) => (await fetchResponse(url, { timeoutMs: WEATHER.requestTimeoutMs, signal })).text(),
};

export function iemSource(deps: IemDeps = iemDeps): WeatherSource {
  return {
    name: 'iem',
    async hourly(points, fromTs, toTs, signal) {
      const states = [...new Set(points.flatMap((p) => statesNear(p)))];
      const lists = await Promise.all(states.map((s) => deps.json<unknown>(WEATHER.iem.network(s), { timeoutMs: WEATHER.requestTimeoutMs, signal }).then(parseNetwork)));
      const chosen = nearestStations(points, lists.flat());
      if (!chosen.length) return [];
      const csv = await deps.text(asosUrl(chosen.map((s) => s.id), fromTs, toTs), signal);
      return parseAsosCsv(csv, new Map(chosen.map((s) => [s.id, s])));
    },
  };
}
