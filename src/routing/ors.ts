import { ORS_URL } from '../config';
import type { Vehicle } from '../state/store';
import type { LngLat, Route } from '../types';
import { HttpError, fetchResponse } from '../util/http';
import { RoutingError, type RouteOptions, type RoutingProvider } from './types';

interface OrsFeature {
  geometry?: { coordinates?: LngLat[] };
  properties?: { summary?: { distance: number; duration: number } };
}
interface OrsResponse {
  features?: OrsFeature[];
}

export function buildOrsBody(
  waypoints: LngLat[],
  alternatives: boolean,
  vehicle?: Vehicle,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    coordinates: waypoints,
    instructions: false,
    preference: 'recommended',
    units: 'm',
  };
  if (alternatives && waypoints.length === 2) {
    body.alternative_routes = { target_count: 2, weight_factor: 1.4, share_factor: 0.6 };
  }
  const restrictions: Record<string, number> = {};
  if (vehicle?.height) restrictions.height = vehicle.height;
  if (vehicle?.weight) restrictions.weight = vehicle.weight;
  if (vehicle?.length) restrictions.length = vehicle.length;
  if (vehicle?.width) restrictions.width = vehicle.width;
  if (Object.keys(restrictions).length > 0) body.options = { profile_params: { restrictions } };
  return body;
}

export function parseOrs(data: OrsResponse): Route[] {
  return (data.features ?? []).map((f) => ({
    coordinates: f.geometry?.coordinates ?? [],
    distance: f.properties?.summary?.distance ?? 0,
    duration: f.properties?.summary?.duration ?? 0,
    provider: 'ors-hgv' as const,
    summary: 'Truck route',
  }));
}

export function orsProvider(apiKey: string, vehicle?: Vehicle): RoutingProvider {
  const url = `${ORS_URL}/v2/directions/driving-hgv/geojson`;
  const call = async (
    waypoints: LngLat[],
    alternatives: boolean,
    signal?: AbortSignal,
  ): Promise<OrsResponse> => {
    const res = await fetchResponse(url, {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildOrsBody(waypoints, alternatives, vehicle)),
      signal,
      timeoutMs: 30000,
    });
    return (await res.json()) as OrsResponse;
  };
  return {
    id: 'ors-hgv',
    async route(waypoints, opts: RouteOptions) {
      const wantAlt = opts.alternatives && waypoints.length === 2;
      try {
        try {
          return parseOrs(await call(waypoints, wantAlt, opts.signal));
        } catch (err) {
          if (wantAlt && err instanceof HttpError && err.status === 400) {
            return parseOrs(await call(waypoints, false, opts.signal));
          }
          throw err;
        }
      } catch (err) {
        if (err instanceof HttpError) {
          if (err.status === 401 || err.status === 403) {
            throw new RoutingError('BAD_KEY', 'Invalid OpenRouteService key');
          }
          if (err.status === 429) {
            throw new RoutingError('RATE_LIMIT', 'OpenRouteService quota reached, try again later');
          }
          if (err.status === 404 || err.status === 400) {
            throw new RoutingError('NO_ROUTE', 'No truck route found between those points');
          }
          throw new RoutingError('HTTP', `Routing server error (${err.status})`);
        }
        throw err;
      }
    },
  };
}
