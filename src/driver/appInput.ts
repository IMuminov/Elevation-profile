// What the app keeps, put together as the input of `computeDriving`: times not in the truck cut out of the day facts,
// the fill-up intervals, and the planned route of the load on the map. Plain data in and out, so it runs in a worker. Pure.
import type { Fillup } from '../fuel/fillups';
import type { StateShape } from '../live/stateLines';
import { exactPinOf } from '../loads/pin';
import type { TruckStop } from '../stops/truckStops';
import { fillupIntervals } from '../trip/intervals';
import type { LngLat } from '../types';
import type { Units } from '../util/units';
import { factsByDate, stepsOf, type DayFacts } from '../work/dayFacts';
import type { EnrichRecord } from '../work/enrich';
import { withoutOffTruck, type Span } from '../work/offTruck';
import type { TerrainProfile } from '../work/terrainOf';
import { zoneOfFacts } from '../work/trackTrip';
import type { WorkModel } from '../work/types';
import { learnFromTs, type DriverPrefs } from './prefs';
import { plannedRoute, type RouteSplit } from './route';
import type { BandLimits } from './types';
import type { DrivingInput } from './view';

/** A route the app already has for a load (the one on the map), with its elevation when it has been sampled. */
export interface LoadRoute { loadId: string; coords: LngLat[]; profile: TerrainProfile | null }

export interface InputParts {
  model: Pick<WorkModel, 'trips' | 'gaps' | 'track' | 'profiles' | 'seen' | 'engine'>;
  facts: readonly DayFacts[]; offTruck: readonly Span[]; swaps: readonly number[];
  enrich: Readonly<Record<string, EnrichRecord>>; truckStops: readonly TruckStop[]; states: StateShape[] | null;
  fillups: readonly Fillup[]; bands: BandLimits | null; prefs: DriverPrefs;
  cruiseSettingMps: number; idleGalPerH: number; units: Units; route: LoadRoute | null; now: number;
}

export function assembleInput(p: InputParts): DrivingInput {
  const facts = withoutOffTruck(p.facts, p.offTruck);
  const steps = stepsOf(p.model.track?.samples ?? []);
  const routes = new Map<string, RouteSplit>();
  const trip = p.route ? p.model.trips.find((t) => t.id === p.route!.loadId && t.status !== 'closed') : undefined;
  if (trip && p.route && p.route.coords.length > 1) {
    const pins = [exactPinOf(trip.load.pickup)?.at, exactPinOf(trip.load.delivery)?.at].filter((x): x is LngLat => !!x);
    routes.set(trip.id, plannedRoute(p.route.coords, p.route.profile, { pins }));
  }
  return {
    model: p.model, facts, enrich: p.enrich, truckStops: p.truckStops, states: p.states, fillups: p.fillups,
    bands: p.bands, learnFromTs: learnFromTs(p.prefs.learnFrom), now: p.now, units: p.units,
    cruiseSettingMps: p.cruiseSettingMps, idleGalPerH: p.idleGalPerH, routes,
    intervals: fillupIntervals(p.fillups, steps, zoneOfFacts(factsByDate(facts)), p.swaps),
  };
}
