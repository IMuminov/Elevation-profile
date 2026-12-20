import type { LngLat, Route, TollRun } from '../types';
import { cumulativeDistances } from '../util/geo';
import { mainRoads, type RoadPiece } from './mainRoads';
import { RoutingError } from './types';

export interface TruckTrip {
  legs: Array<{
    shape: string;
    elevation_interval?: number;
    elevation?: number[];
    summary: { length: number; time: number; has_toll?: boolean };
    maneuvers?: TripManeuver[];
  }>;
}

export interface TripManeuver {
  begin_shape_index: number;
  end_shape_index: number;
  toll?: boolean;
  /** length of the maneuver (the request's units; only its share of the route is used) */
  length?: number;
  street_names?: string[];
  type?: number;
  sign?: { exit_number_elements?: Array<{ text: string }> };
}

const exitNumber = (m?: TripManeuver) => m?.sign?.exit_number_elements?.[0]?.text;
/**
 * A tolled maneuver that carries an exit sign but stays on the road of the tolled maneuver before it (same street
 * name) is a fork, not an exit: the router signs "exit 41" where the Atlantic City Expressway mainline splits at
 * Cross Keys and the maneuver then runs 66 km on the Expressway.
 */
const staysOn = (m: TripManeuver, prev?: TripManeuver) =>
  !!prev?.toll && (m.street_names ?? []).some((n) => (prev.street_names ?? []).includes(n));
/** The exit a tolled maneuver signs, unless it is a fork that stays on the same road. */
const signedExit = (m: TripManeuver | undefined, prev?: TripManeuver) => (m && !staysOn(m, prev) ? exitNumber(m) : undefined);

/** Continuous toll-flagged stretches of one leg, as coordinate index ranges offset into the whole route. */
export function tollRunsOf(maneuvers: TripManeuver[], offset: number): TollRun[] {
  const runs: TollRun[] = [];
  let cur: TollRun | null = null;
  // the road the run is on (last named tolled maneuver that is not a ramp) and how many ramps the run had then
  let road: string[] = [];
  let rampsAtRoad = 0;
  maneuvers.forEach((m, i) => {
    if (m.toll) {
      if (cur && m.begin_shape_index + offset <= cur.to) {
        cur.to = m.end_shape_index + offset;
        for (const n of m.street_names ?? []) if (!cur.names.includes(n)) cur.names.push(n);
        // a tolled maneuver that takes a signed exit off the tolled road before it (see TollRun.ramps)
        const ex = i > 0 && maneuvers[i - 1]!.toll ? signedExit(m, maneuvers[i - 1]) : undefined;
        if (ex) (cur.ramps ??= []).push({ from: m.begin_shape_index + offset, to: m.end_shape_index + offset, exit: ex });
        else if (m.street_names?.length) {
          // back on the same road after signed ramps: they were a pass-through (off and straight back on, as the
          // router does at Indiana Toll Road exit 144 and Kansas Turnpike 202/204), not the exit
          if (cur.ramps && cur.ramps.length > rampsAtRoad && m.street_names.some((n) => road.includes(n))) {
            cur.ramps.splice(rampsAtRoad);
            if (!cur.ramps.length) delete cur.ramps;
          }
          road = m.street_names;
          rampsAtRoad = cur.ramps?.length ?? 0;
        }
      } else {
        cur = {
          from: m.begin_shape_index + offset,
          to: m.end_shape_index + offset,
          names: [...(m.street_names ?? [])],
        };
        road = m.street_names ?? [];
        rampsAtRoad = 0;
        runs.push(cur);
      }
      return;
    }
    if (cur && i > 0 && maneuvers[i - 1]!.toll) {
      // the exit signed where the route leaves the tolled road (on the ramp, or the last tolled maneuver)
      const ex = exitNumber(m) ?? signedExit(maneuvers[i - 1], maneuvers[i - 2]);
      if (ex) cur.exit = ex;
      cur = null;
    }
  });
  return runs;
}

function decodeShape(shape: string): LngLat[] {
  let pos = 0;
  function delta() {
    let value = 0;
    for (let shift = 0; shift <= 30 && pos < shape.length; shift += 5) {
      const byte = shape.charCodeAt(pos++) - 63;
      if (byte < 0 || byte > 63) break;
      value |= (byte & 31) << shift;
      if (byte < 32) return value & 1 ? ~(value >>> 1) : value >>> 1;
    }
    throw new Error('Invalid truck route shape');
  }
  const coords: LngLat[] = [];
  let lat = 0;
  let lon = 0;
  while (pos < shape.length) {
    lat += delta();
    lon += delta();
    coords.push([lon / 1e6, lat / 1e6]);
  }
  return coords;
}

/**
 * Append a leg's toll runs. A stop on a tolled road ends one leg's run and starts the next leg's at the shared
 * coordinate `base`; the truck drives straight on, so the two are one run (one ticket, not an exit and a re-entry).
 */
export function joinRuns(runs: TollRun[], next: TollRun[], base: number): void {
  const prev = runs.at(-1);
  const first = next[0];
  if (prev && first && prev.to === base && first.from === base) {
    prev.to = first.to;
    for (const n of first.names) if (!prev.names.includes(n)) prev.names.push(n);
    if (first.ramps) (prev.ramps ??= []).push(...first.ramps);
    if (first.exit) prev.exit = first.exit;
    else delete prev.exit;
    next = next.slice(1);
  }
  runs.push(...next);
}

export function parseTrip(trip?: TruckTrip): Route {
  if (!trip?.legs.length) throw new RoutingError('NO_ROUTE', 'No driving route found between those points');
  const route: Route = { coordinates: [], distance: 0, duration: 0, provider: 'valhalla' };
  const samples: Array<[number, number]> = [];
  let offset = 0;
  let complete = true;
  let tollData = true;
  const runs: TollRun[] = [];
  const pieces: RoadPiece[] = [];
  for (const leg of trip.legs) {
    for (const m of leg.maneuvers ?? []) pieces.push({ names: m.street_names ?? [], length: m.length ?? 0 });
    const base = route.coordinates.length ? route.coordinates.length - 1 : 0;
    if (leg.maneuvers) joinRuns(runs, tollRunsOf(leg.maneuvers, base), base);
    else tollData = false;
    const coords = decodeShape(leg.shape);
    if (coords.length < 2) throw new Error('Incomplete truck route');
    const length = cumulativeDistances(coords).at(-1)!;
    const elevations = leg.elevation;
    const interval = leg.elevation_interval;
    const reportedLength = leg.summary.length * 1000;
    if (
      elevations &&
      interval &&
      reportedLength > 0 &&
      elevations.length >= 2 &&
      Math.abs((elevations.length - 1) * interval - reportedLength) <= interval * 2 &&
      elevations.every((e) => Number.isFinite(e) && e > -500 && e < 9000)
    ) {
      elevations.forEach((e, i) => {
        const d =
          i === elevations.length - 1 ? length : Math.min((i * interval) / reportedLength, 1) * length;
        if (!samples.length || offset + d > samples[samples.length - 1]![0]) samples.push([offset + d, e]);
      });
    } else complete = false;
    route.coordinates = route.coordinates.concat(route.coordinates.length ? coords.slice(1) : coords);
    route.distance += reportedLength;
    route.duration += leg.summary.time;
    offset += length;
  }
  if (complete) route.elevations = samples;
  if (tollData) route.tollRuns = runs;
  const roads = mainRoads(pieces);
  if (roads.length) route.summary = roads.join(', ');
  return route;
}
