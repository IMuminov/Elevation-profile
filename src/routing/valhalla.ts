import { DRY_VAN, VALHALLA_URL } from '../config';
import type { Vehicle } from '../state/store';
import type { LngLat, Route } from '../types';
import { fetchJson, HttpError } from '../util/http';
import { parseOsrm } from './osrm';
import { RoutingError, type RoutingProvider } from './types';

export function truckProvider(vehicle?: Vehicle): RoutingProvider {
  return {
    id: 'valhalla',
    async route(waypoints, { signal }) {
      const truck = {
        height: vehicle?.height ?? DRY_VAN.height,
        width: vehicle?.width ?? DRY_VAN.width,
        length: vehicle?.length ?? DRY_VAN.length,
        weight: vehicle?.weight ?? DRY_VAN.weight,
      };
      async function request(points: LngLat[]): Promise<Route[]> {
        const url = new URL(VALHALLA_URL);
        url.searchParams.set(
          'json',
          JSON.stringify({
            locations: points.map(([lon, lat]) => ({ lon, lat })),
            costing: 'truck',
            costing_options: { truck },
            format: 'osrm',
            shape_format: 'geojson',
            directions_type: 'none',
          }),
        );
        try {
          const data = await fetchJson<Parameters<typeof parseOsrm>[0]>(url.href, {
            signal,
            retries: 0,
            timeoutMs: 45000,
          });
          return parseOsrm(data)
            .filter((r) => r.coordinates.length >= 2)
            .map((r) => ({ ...r, provider: 'valhalla' }));
        } catch (err) {
          if (err instanceof HttpError) {
            if (err.status === 400) {
              const detail = await err.response?.json().catch(() => null);
              if (detail?.code === 'DistanceExceeded') {
                throw new RoutingError(
                  'DISTANCE',
                  'This trip exceeds the public truck router’s limit. Add an intermediate stop along your preferred corridor.',
                );
              }
            }
            throw new RoutingError(
              'TRUCK_ROUTE',
              err.status === 429
                ? 'Truck routing service busy. Try again shortly.'
                : 'Truck route unavailable. Check the stops and vehicle profile, then retry.',
            );
          }
          throw err;
        }
      }
      try {
        return await request(waypoints);
      } catch (err) {
        if (!(err instanceof RoutingError && err.code === 'DISTANCE') || waypoints.length < 3) throw err;
      }
      const combined: Route = {
        provider: 'valhalla',
        coordinates: [],
        distance: 0,
        duration: 0,
        summary: 'Via selected stops',
      };
      for (let i = 1; i < waypoints.length; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1100));
        signal?.throwIfAborted();
        const [leg] = await request(waypoints.slice(i - 1, i + 1));
        if (!leg) return [];
        const last = combined.coordinates.at(-1);
        const first = leg.coordinates[0]!;
        if (last && (last[0] !== first[0] || last[1] !== first[1])) {
          throw new RoutingError(
            'STOP',
            'Truck routes reach different sides of this stop. Choose a stop on a connecting road.',
          );
        }
        combined.coordinates = combined.coordinates.concat(last ? leg.coordinates.slice(1) : leg.coordinates);
        combined.distance += leg.distance;
        combined.duration += leg.duration;
      }
      return [combined];
    },
  };
}
