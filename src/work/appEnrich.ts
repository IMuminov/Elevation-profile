// The enrichment job (Part 9) wired to the app: the raw days kept on this device, the day facts and the loads' places
// of the pipeline, the weather (the phone's own readings, then Open-Meteo and airports for the gaps), the DEM and the
// fuel model in its worker with the profile in force (the calibrated one when it is switched on), and the calibration
// store, which keeps collecting fill-up intervals. It runs `WORK.enrich.delayMs` after the work model changes.
import { WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import { saveIntervals } from '../trip/calibLink';
import { sharedCalibStore } from '../trip/calibStore';
import { demSampler } from '../trip/trackGrade';
import { prepareDay, type TripResult } from '../trip/tripData';
import { newSegmentCache } from '../trip/tripModel';
import { sharedTripStore } from '../trip/tripStore';
import { computeTripWeather, type TripWeather } from '../trip/tripWeather';
import type { TruckProfile } from '../truck/physics/profile';
import { sharedSettings } from '../truck/state/sharedSettings';
import { truckAt } from '../truck/trucks';
import { resolveProfile } from '../truck/state/resolveProfile';
import { createRouteWorker } from '../truck/worker/createWorker';
import { TripModelClient } from '../truck/worker/tripModelClient';
import { combinedWeather, liveCovers } from '../weather/live';
import { loadWeather } from '../weather/service';
import type { AppPipeline } from './appPipeline';
import { createEnrichJob, type EnrichJob } from './enrichJob';
import type { EnrichStore } from './enrichStore';
import type { WorkService } from './service';

/** The weather of the days: the phone's readings where they cover the track, a backfill for the rest; null with none. */
async function weatherOf(r: TripResult, signal: AbortSignal): Promise<TripWeather | null> {
  const live = r.days.flatMap((d) => d.day.weather ?? []);
  const steps = r.days.flatMap((d) => d.steps);
  if (!steps.length) return null;
  let backfill = null;
  if (!(live.length && liveCovers(live, steps.map((s) => [s.lng, s.lat, s.t1] as const)))) {
    try { backfill = await loadWeather(steps, undefined, signal); } catch { if (!live.length) return null; }
  }
  return computeTripWeather(r, combinedWeather(live, backfill), live.length ? backfill?.source ?? null : null);
}

const saveData = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

export interface AppEnrichDeps { work: WorkService; pipe: AppPipeline; store: EnrichStore; fillups: { all(): readonly Fillup[] } }

export async function startEnrich({ work, pipe, store, fillups }: AppEnrichDeps): Promise<EnrichJob> {
  const trips = await sharedTripStore();
  const calib = sharedCalibStore();
  const resolved = (atTs?: number) =>
    resolveProfile(atTs === undefined ? sharedSettings().get() : { ...sharedSettings().get(), truck: truckAt(atTs) }, calib);
  const prior = (atTs?: number): TruckProfile => resolved(atTs).prior;
  let client: TripModelClient | null = null;
  const job = createEnrichJob({
    work: () => work.get(),
    facts: () => pipe.facts.current(),
    raw: { list: () => trips.list(), get: (d, date) => trips.get(d, date) },
    prepare: prepareDay,
    fillups: () => fillups.all(),
    places: () => pipe.pipeline.places(),
    weather: weatherOf,
    model: {
      sampler: demSampler,
      get client() { return (client ??= new TripModelClient(createRouteWorker)); },
      profile: (atTs?: number) => resolved(atTs).effective,
      priorProfile: prior,
      cache: newSegmentCache(),
    },
    basis: () => resolved().signature,
    store,
    calibrate: (run, r) => { saveIntervals(calib, run, r, prior(r.range?.[1]), Date.now()); },
    saveData,
  });
  let timer: number | null = null;
  const later = (): void => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => { timer = null; void job.run(); }, WORK.enrich.delayMs);
  };
  work.subscribe(later);
  later();
  return job;
}
