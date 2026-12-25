// The app's own data for the Driving habits screen, read from what this device already keeps: no new requests for
// routes or anything else (the truck stops and state outlines are files that come with the app).
import type { InputParts, LoadRoute } from '../driver/appInput';
import { createBandStore } from '../driver/bands';
import { readPrefs } from '../driver/prefs';
import { sharedFillups } from '../fuel/fillupStore';
import { createStateShapesLoader } from '../live/stateLinesLoad';
import { sharedMileage } from '../loads/mileage';
import type { LoadsService } from '../loads/service';
import { createStopsLoader } from '../stops/load';
import { MPS_PER_MPH } from '../truck/config';
import { resolveProfile } from '../truck/state/resolveProfile';
import { sharedSettings } from '../truck/state/sharedSettings';
import { sharedCalibStore } from '../trip/calibStore';
import type { Units } from '../util/units';
import type { AppPipeline } from '../work/appPipeline';
import { sharedEnrichStore } from '../work/enrichStore';
import type { WorkService } from '../work/service';
import { factsOnPlace } from '../work/zones';

export interface HabitsAppDeps {
  loads(): Promise<LoadsService>;
  work(): Promise<WorkService>;
  pipeline(): Promise<AppPipeline>;
  /** The route on the map when it is a load's. */ route(): LoadRoute | null;
  units(): Units;
  /** Where the login is (Weeks). */ showLogin(): void;
}

const stops = createStopsLoader(), shapes = createStateShapesLoader();

export async function gatherInput(deps: HabitsAppDeps, now: number = Date.now()): Promise<InputParts> {
  const [loads, work, pipe] = await Promise.all([deps.loads(), deps.work(), deps.pipeline()]);
  await loads.ready();
  // without the lists the stops have no truck-stop names and the speeds no states; the rest is the same
  const [truckStops, states] = await Promise.all([stops().catch(() => []), shapes().catch(() => null)]);
  const model = work.get(), mileage = sharedMileage().get(), settings = sharedSettings();
  return {
    model: { trips: model.trips, gaps: model.gaps, track: model.track, profiles: model.profiles, seen: model.seen, engine: model.engine },
    facts: factsOnPlace(pipe.facts.current()), offTruck: mileage.offTruck, swaps: mileage.swaps.map((s) => s.ts),
    enrich: sharedEnrichStore().all(), truckStops, states, fillups: sharedFillups().all(),
    bands: createBandStore().get(), prefs: readPrefs(localStorage),
    cruiseSettingMps: settings.get().cruiseMph * MPS_PER_MPH,
    idleGalPerH: resolveProfile(settings.get(), sharedCalibStore()).effective.idleFuelGalPerH,
    units: deps.units(), route: deps.route(), now,
  };
}
