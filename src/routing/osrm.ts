import { OSRM_URL } from '../config';
import type { LngLat, Route } from '../types';
import { HttpError, fetchResponse } from '../util/http';
import { RoutingError, type RouteOptions, type RoutingProvider } from './types';

interface OsrmRoute {
  geometry?: { coordinates?: LngLat[] };
  distance: number;
  duration: number;
  legs?: Array<{ summary?: string }>;
}
interface OsrmResponse {
  code: string;
  message?: string;
  routes?: OsrmRoute[];
}

export function buildOsrmUrl(waypoints: LngLat[], alternatives: boolean, base = OSRM_URL): string {
  const coords = waypoints.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const alt = alternatives && waypoints.length === 2;
  return `${base}/route/v1/driving/${coords}?overview=full&geometries=geojson&alternatives=${alt}&steps=false`;
}

export function parseOsrm(data: OsrmResponse): Route[] {
  if (data.code !== 'Ok') {
    const msg =
      data.code === 'NoRoute'
        ? 'No driving route found between those points'
        : (data.message ?? 'Routing failed');
    throw new RoutingError(data.code, msg, data.message);
  }
  return (data.routes ?? []).map((r) => ({
    coordinates: r.geometry?.coordinates ?? [],
    distance: r.distance,
    duration: r.duration,
    provider: 'osrm' as const,
    summary: (r.legs ?? [])
      .map((l) => l.summary)
      .filter(Boolean)
      .join(', '),
  }));
}

export const osrmProvider: RoutingProvider = {
  id: 'osrm',
  async route(waypoints, opts: RouteOptions) {
    const url = buildOsrmUrl(waypoints, opts.alternatives);
    let data: OsrmResponse;
    try {
      const res = await fetchResponse(url, { signal: opts.signal, timeoutMs: 30000 });
      data = (await res.json()) as OsrmResponse;
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status === 429) {
          throw new RoutingError('RATE_LIMIT', 'Routing server busy, try again in a few seconds');
        }
        // OSRM returns JSON bodies with 4xx for NoRoute etc.
        if (err.status === 400)
          throw new RoutingError('BAD_REQUEST', 'No driving route found between those points');
        throw new RoutingError('HTTP', `Routing server error (${err.status})`);
      }
      throw err;
    }
    return parseOsrm(data);
  },
};
