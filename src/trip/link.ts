// Part 5 entry (pure): stops of one or more recorded days + the bot's fill-ups and loads → linked stops, flags,
// detention blocks and fill-up intervals. The parts live in joinStops / fillupLink / loadLink / intervals.
import type { Fillup } from '../fuel/fillups';
import type { LngLat } from '../types';
import { linkFillups, type LinkFlag, type ZoneOf } from './fillupLink';
import { fillupIntervals, type FillupInterval } from './intervals';
import { joinStops } from './joinStops';
import { linkLoads, type Detention, type LoadPlaces } from './loadLink';
import type { Step } from './steps';
import type { Stop } from './types';

export { fillupInstant } from './fillupLink';
export type { LinkFlag } from './fillupLink';
export type { Detention, LoadPlaces, LoadPlace } from './loadLink';
export type { FillupInterval, IntervalFlag } from './intervals';
export { detentionText } from './loadLink';

export interface TripLinkInput {
  /** Stops of the days, any order (each from `analyzeDay`). */
  stops: readonly Stop[];
  /** Steps of the same days (`buildSteps` over their points, concatenated). */
  steps: readonly Step[];
  fillups: readonly Fillup[];
  loads: readonly LoadPlaces[];
  /** Zone the bot's fill-up times are in: one zone, a zone per local date, or null = this device's zone. */
  tz: ZoneOf;
  /** Known fuel places (OSM amenity=fuel with HGV), optional. */
  fuelPlaces?: readonly LngLat[];
}
export interface TripLinks {
  stops: Stop[]; flags: LinkFlag[]; detentions: Detention[]; intervals: FillupInterval[];
  unmatchedLoads: { loadId: string; kind: 'pickup' | 'delivery' }[];
}

export function linkTrip(i: TripLinkInput): TripLinks {
  const joined = joinStops(i.stops);
  const fuel = linkFillups(joined, i.fillups, i.steps, i.tz, i.fuelPlaces ?? []);
  const loads = linkLoads(fuel.stops, i.loads);
  return {
    stops: loads.stops, flags: fuel.flags, detentions: loads.detentions, unmatchedLoads: loads.unmatched,
    intervals: fillupIntervals(i.fillups, i.steps, i.tz),
  };
}
