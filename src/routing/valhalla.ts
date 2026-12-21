import { DRY_VAN, ROUTE_NAME, TRUCK_MAX_LEG_M, VALHALLA_URL } from '../config';
import type { Vehicle } from '../state/store';
import type { LngLat, Route } from '../types';
import { fetchJson, HttpError, TimeoutError } from '../util/http';
import { parseTrip, type TruckTrip } from './trip';
import { cumulativeDistances, haversine } from '../util/geo';
import { pickViaPoints } from './autoVia';
import { osrmProvider } from './osrm';
import { RoutingError, type RoutingProvider } from './types';

/** Inserts stops so that no consecutive pair is longer than TRUCK_MAX_LEG_M, using an OSRM driving route for geometry. */
async function withAutoStops(waypoints: LngLat[], signal?: AbortSignal): Promise<LngLat[]> {
  const out: LngLat[] = [waypoints[0]!];
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1]!;
    const b = waypoints[i]!;
    if (haversine(a, b) > TRUCK_MAX_LEG_M * 0.5) {
      try {
        const [guide] = await osrmProvider.route([a, b], { alternatives: false, signal });
        if (guide) out.push(...pickViaPoints(guide.coordinates, TRUCK_MAX_LEG_M));
      } catch (err) {
        if (signal?.aborted) throw err;
        throw new RoutingError(
          'DISTANCE',
          'This trip exceeds the public truck router’s limit and could not be split automatically. Add an intermediate stop along your preferred corridor.',
        );
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * The stops for a trip from `a` to `b` by way of `via`: a driving route through `via` gives the road, the point of it
 * nearest `via` becomes a stop (so the truck route goes that way), and each side is split like any long trip.
 */
async function corridorStops(a: LngLat, via: LngLat, b: LngLat, signal?: AbortSignal): Promise<LngLat[]> {
  const [guide] = await osrmProvider.route([a, via, b], { alternatives: false, signal });
  const coords = guide?.coordinates ?? [];
  if (coords.length < 3) throw new RoutingError('NO_ROUTE', 'No route found');
  let k = 1;
  for (let i = 1; i < coords.length - 1; i++)
    if (haversine(coords[i]!, via) < haversine(coords[k]!, via)) k = i;
  return [
    a,
    ...pickViaPoints(coords.slice(0, k + 1), TRUCK_MAX_LEG_M),
    coords[k]!,
    ...pickViaPoints(coords.slice(k), TRUCK_MAX_LEG_M),
    b,
  ];
}

export function truckProvider(vehicle?: Vehicle): RoutingProvider {
  return {
    id: 'valhalla',
    async route(waypoints, { signal, alternatives, avoidTolls, startHeading, corridorVia }) {
      const truck = {
        height: vehicle?.height ?? DRY_VAN.height,
        width: vehicle?.width ?? DRY_VAN.width,
        length: vehicle?.length ?? DRY_VAN.length,
        weight: vehicle?.weight ?? DRY_VAN.weight,
      };
      async function request(points: LngLat[], fromStart = true): Promise<Route[]> {
        const url = new URL(VALHALLA_URL);
        url.searchParams.set(
          'json',
          JSON.stringify({
            locations: points.map(([lon, lat], i) =>
              i === 0 && fromStart && startHeading !== undefined
                ? { lon, lat, heading: Math.round(startHeading), heading_tolerance: 45 }
                : { lon, lat },
            ),
            // alternates are only offered for two-stop trips; long trips get up to two
            alternates:
              alternatives && points.length === 2 ? (haversine(points[0]!, points[1]!) < 50000 ? 1 : 2) : 0,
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
          const data = await fetchJson<{ trip?: TruckTrip; alternates?: Array<{ trip: TruckTrip }> }>(
            url.href,
            {
              signal,
              retries: 0,
              timeoutMs: 45000,
            },
          );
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
          if (signal?.aborted) throw err;
          if (err instanceof TimeoutError)
            throw new RoutingError('TIMEOUT', 'The truck router is too slow right now (public service). Try again in a minute.');
          // fetch() rejects with a TypeError when offline, blocked, or the server's reply could not be read
          if (err instanceof TypeError)
            throw new RoutingError('NETWORK', 'Could not reach the truck router. Check your connection, or it may be busy.');
          throw err;
        }
      }
      // another way to go: through a hub city, leg by leg (the hub is not one of the driver's stops)
      if (corridorVia && waypoints.length === 2)
        return byLegs(await corridorStops(waypoints[0]!, corridorVia, waypoints[1]!, signal));
      try {
        return await request(waypoints);
      } catch (err) {
        if (!(err instanceof RoutingError && err.code === 'DISTANCE')) throw err;
      }
      // Too long for the public server (1500 km per request): add intermediate stops along a driving route and
      // route the trip leg by leg. Stops the driver chose stay in place.
      return byLegs(await withAutoStops(waypoints, signal));

      async function byLegs(points: LngLat[]): Promise<Route[]> {
        const combined: Route = {
          provider: 'valhalla',
          coordinates: [],
          distance: 0,
          duration: 0,
          summary: 'Via selected stops',
        };
        const roads: string[] = [];
        let offset = 0;
        combined.elevations = [];
        combined.tollRuns = [];
        for (let i = 1; i < points.length; i++) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
          signal?.throwIfAborted();
          const [leg] = await request(points.slice(i - 1, i + 1), i === 1);
          if (!leg) return [];
          for (const road of leg.summary?.split(', ') ?? []) if (!roads.includes(road)) roads.push(road);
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
            for (const r of leg.tollRuns)
              combined.tollRuns.push({ ...r, from: r.from + base, to: r.to + base });
          } else delete combined.tollRuns;
          combined.coordinates = combined.coordinates.concat(
            last ? leg.coordinates.slice(1) : leg.coordinates,
          );
          if (combined.elevations && leg.elevations) {
            for (const [d, e] of leg.elevations)
              if (!last || d > 0) combined.elevations.push([offset + d, e]);
          } else delete combined.elevations;
          offset += cumulativeDistances(leg.coordinates).at(-1)!;
          combined.distance += leg.distance;
          combined.duration += leg.duration;
        }
        // the biggest roads of the legs, in order; without any the route keeps its plain name
        if (roads.length) combined.summary = roads.slice(0, ROUTE_NAME.maxRoads + 1).join(', ');
        combined.candidate = avoidTolls ? 'avoid-tolls' : 'standard';
        return [combined];
      }
    },
  };
}
