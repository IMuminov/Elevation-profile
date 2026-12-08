import { DRY_VAN, VALHALLA_URL } from '../config';
import type { Vehicle } from '../state/store';
import type { LngLat, Route } from '../types';
import { fetchJson, HttpError } from '../util/http';
import { parseTrip, type TruckTrip } from './trip';
import { cumulativeDistances, haversine } from '../util/geo';
import { RoutingError, type RoutingProvider } from './types';

export function truckProvider(vehicle?: Vehicle): RoutingProvider {
  return {
    id: 'valhalla',
    async route(waypoints, { signal, alternatives, avoidTolls }) {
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
            // alternates are only offered for two-stop trips; long trips get up to two
            alternates: alternatives && points.length === 2 ? (haversine(points[0]!, points[1]!) < 50000 ? 1 : 2) : 0,
            costing: 'truck',
            // `use_tolls` has no effect on this server's truck costing; `exclude_tolls` does (see DECISIONS)
            costing_options: { truck: avoidTolls ? { ...truck, exclude_tolls: true } : truck },
            units: 'kilometers',
            elevation_interval: 50,
            shape_format: 'polyline6',
            // maneuvers carry the per-segment toll flags and exit numbers used for toll matching
            directions_type: 'maneuvers',
          }),
        );
        try {
          const data = await fetchJson<{ trip?: TruckTrip; alternates?: Array<{ trip: TruckTrip }> }>(url.href, {
            signal,
            retries: 0,
            timeoutMs: 45000,
          });
          const routes = [parseTrip(data.trip), ...(data.alternates ?? []).map((alt) => parseTrip(alt.trip))];
          for (const r of routes) r.candidate = avoidTolls ? 'avoid-tolls' : 'standard';
          return routes;
        } catch (err) {
          if (err instanceof HttpError) {
            if (err.status === 400) {
              const detail = await err.response?.json().catch(() => null);
              if (detail?.error_code === 154 || detail?.code === 'DistanceExceeded') {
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
      let offset = 0;
      combined.elevations = [];
      combined.tollRuns = [];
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
        const base = last ? combined.coordinates.length - 1 : 0;
        if (combined.tollRuns && leg.tollRuns) {
          for (const r of leg.tollRuns) combined.tollRuns.push({ ...r, from: r.from + base, to: r.to + base });
        } else delete combined.tollRuns;
        combined.coordinates = combined.coordinates.concat(last ? leg.coordinates.slice(1) : leg.coordinates);
        if (combined.elevations && leg.elevations) {
          for (const [d, e] of leg.elevations) if (!last || d > 0) combined.elevations.push([offset + d, e]);
        } else delete combined.elevations;
        offset += cumulativeDistances(leg.coordinates).at(-1)!;
        combined.distance += leg.distance;
        combined.duration += leg.duration;
      }
      return [combined];
    },
  };
}
