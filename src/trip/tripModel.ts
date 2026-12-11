// The truck model on the recorded trip (PLAN Part 8): DEM grades along each day's track, the weather of each segment, the
// counterfactual runs in the worker, cached per segment. The result is per segment; `modelTotals.ts` adds them up for
// the selected days and for each fill-up interval.
import { TRIP } from '../config';
import type { TruckProfile } from '../truck/physics/profile';
import { mphToMps } from '../truck/physics/units';
import { defaultTraceParams, partsFromRuns, type TraceParams, type TraceParts, type TraceSegment } from '../truck/simulation/drivenTrace';
import { BoundedCache } from '../truck/state/truckStore';
import type { TripModelPayload } from '../truck/worker/tripModelClient';
import { gradeAtD, trackAxis, trackTerrain, type ElevationSampler } from './trackGrade';
import { traceKey, traceSegments } from './traceInput';
import type { TripResult } from './tripData';
import type { TripWeather } from './tripWeather';
import type { DriveMode } from './types';

export interface SegmentModel {
  startTs: number; endTs: number; mode: DriveMode; distanceM: number; movingS: number;
  /** Gallons by cause for this segment (stop idle is added later, from the stops). */
  parts: TraceParts;
  /** The segment ran in still air because no weather was found for it. */
  noWeather: boolean;
}

export interface TripModelRun {
  segments: SegmentModel[];
  /** Share of the driven metres with no DEM grade (they ran flat). */
  gradeGapShare: number;
  /** Idle fuel rate used (gal/h) and the speed cap of the "speed" part (GPS mph). */
  idleGalPerH: number;
  capMph: number;
}

export interface TripModelDeps {
  sampler: ElevationSampler;
  client: { run(p: TripModelPayload): Promise<number[][] | null> };
  profile(): TruckProfile;
  cache: BoundedCache<TraceParts>;
}

export const newSegmentCache = (): BoundedCache<TraceParts> => new BoundedCache<TraceParts>(TRIP.model.cacheMax);

const hashJson = (x: unknown): string => {
  const s = JSON.stringify(x);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
};

/** Null when superseded (a newer run was started) or cancelled. Throws when the DEM or the worker fails. */
export async function runTripModel(r: TripResult, wx: TripWeather | null, deps: TripModelDeps, signal?: AbortSignal): Promise<TripModelRun | null> {
  const profile = deps.profile();
  const params: TraceParams = defaultTraceParams(mphToMps(TRIP.model.targetGpsMph));
  const base = `${hashJson(profile)}:${hashJson(params)}`;
  const nSegs = r.days.reduce((t, d) => t + d.analysis.segments.length, 0);
  const wxSegs = wx && wx.segs.length === nSegs ? wx.segs : null; // weather of another selection is not this trip's

  const all: Array<{ seg: TraceSegment; key: string; model: Omit<SegmentModel, 'parts'> }> = [];
  let missingM = 0, totalM = 0, offset = 0;
  for (const d of r.days) {
    const axis = trackAxis(d.steps, TRIP.model.demSpacingM);
    const terrain = await trackTerrain(axis, deps.sampler, TRIP.model.demSpacingM, signal);
    if (signal?.aborted) return null;
    const grades = Float64Array.from(axis.stepD, (D) => (terrain ? gradeAtD(terrain, D) : NaN));
    const dayWx = wxSegs ? wxSegs.slice(offset, offset + d.analysis.segments.length) : [];
    const b = traceSegments(d, dayWx, grades);
    missingM += b.gradeMissingM; totalM += b.gradeTotalM;
    d.analysis.segments.forEach((s, k) => {
      const seg = b.segs[k]!;
      all.push({ seg, key: `${base}:${traceKey(seg)}`, model: { startTs: s.startTs, endTs: s.endTs, mode: s.mode, distanceM: s.distanceM, movingS: s.movingS, noWeather: !dayWx[k] || dayWx[k]!.noWeather } });
    });
    offset += d.analysis.segments.length;
  }

  const todo = all.filter((x, i) => deps.cache.get(x.key) === undefined && all.findIndex((y) => y.key === x.key) === i);
  if (todo.length) {
    const runs = await deps.client.run({ profile, params, segments: todo.map((x) => x.seg) });
    if (!runs || signal?.aborted) return null;
    todo.forEach((x, i) => deps.cache.set(x.key, partsFromRuns(runs[i]!)));
  }
  return {
    segments: all.map((x) => ({ ...x.model, parts: deps.cache.get(x.key)! })),
    gradeGapShare: totalM > 0 ? missingM / totalM : 0,
    idleGalPerH: profile.idleFuelGalPerH, capMph: TRIP.model.targetGpsMph,
  };
}
