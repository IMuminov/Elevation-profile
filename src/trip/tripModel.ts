// The truck model on the recorded trip (PLAN Part 8): DEM grades along each day's track, the weather of each segment, the
// counterfactual runs in the worker, cached per segment. The result is per segment; `modelTotals.ts` adds them up for
// the selected days and for each fill-up interval.
import { TRIP } from '../config';
import type { TruckProfile } from '../truck/physics/profile';
import { mphToMps } from '../truck/physics/units';
import { defaultTraceParams, partsFromRuns, type TraceParams, type TraceParts, type TraceSegment } from '../truck/simulation/drivenTrace';
import { BoundedCache } from '../truck/state/truckStore';
import type { TripModelPayload } from '../truck/worker/tripModelClient';
import { gradeAtD, trackAxis, trackTerrain, type ElevationSampler, type TrackAxis } from './trackGrade';
import type { Step } from './steps';
import type { TruckTerrain } from '../truck/terrain/types';
import { traceKey, traceSegments } from './traceInput';
import type { TripResult } from './tripData';
import type { TripWeather } from './tripWeather';
import type { DriveMode } from './types';
import { segmentWork, type WorkSums } from './calibFeatures';
import { idleTempFactor } from '../truck/physics/idle';
import type { MassAt, MassKind } from './loadMass';

export interface SegmentModel {
  startTs: number; endTs: number; mode: DriveMode; distanceM: number; movingS: number;
  /** Gallons by cause for this segment (stop idle is added later, from the stops). */
  parts: TraceParts;
  /** The segment ran in still air because no weather was found for it. */
  noWeather: boolean;
  /** Part 9: the road work the prior model assigns to each cause at this segment's mass, what the mass was based on, and grade gaps. */
  work: WorkSums;
  massKind: MassKind;
  gradeTotalM: number; gradeMissingM: number;
}

export interface TripModelRun {
  segments: SegmentModel[];
  /** Share of the driven metres with no DEM grade (they ran flat). */
  gradeGapShare: number;
  /** Idle fuel rate used (gal/h) and the speed cap of the "speed" part (GPS mph). */
  idleGalPerH: number;
  /** The idle rate's multiplier at a time from the outside temperature then (model audit M5); absent = 1. */
  idleFactorAt?: (ts: number) => number;
  capMph: number;
  /** Fingerprint of the prior profile and model parameters the Part 9 features were made with. */
  basis: string;
  /** The DEM along each day's track that the grades came from (Weeks Part 9 reads the trip's terrain off it). */
  tracks?: TrackTerrainOf[];
}

/** One day's track: its steps, their distance axis and the smoothed DEM along it (null: too short to have any). */
export interface TrackTerrainOf { steps: readonly Step[]; axis: TrackAxis; terrain: TruckTerrain | null }

export interface TripModelDeps {
  sampler: ElevationSampler;
  client: { run(p: TripModelPayload): Promise<number[][] | null> };
  /** The profile the model runs with: the calibrated one when the owner has switched it on, else the priors. */
  profile(atTs?: number): TruckProfile;
  /** The prior profile (Part 9 features are always made at the priors, so a fit never feeds on its own output). Default: `profile()`. */
  priorProfile?(atTs?: number): TruckProfile;
  cache: BoundedCache<TraceParts>;
}

export const newSegmentCache = (): BoundedCache<TraceParts> => new BoundedCache<TraceParts>(TRIP.model.cacheMax);

/** The profile as far as the physics is concerned: not the weight (set per segment) or the note on where it came from. */
// `truck` is a label, not physics: `undefined` drops it from the JSON, so the first truck's saved rows keep their basis
const physicsOnly = (p: TruckProfile): object => ({ ...p, truck: undefined, massKg: 0, calibration: { mode: 'manual', isFlatReference: false } });

const hashJson = (x: unknown): string => {
  const s = JSON.stringify(x);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
};

/** Fingerprint of everything the Part 9 features depend on besides the track: the feature code version, the prior
 *  profile, the model parameters and the weights; rows made under another basis are not mixed into the fit. */
export function modelBasis(prior: TruckProfile): string {
  const params = defaultTraceParams(mphToMps(TRIP.model.targetGpsMph));
  const C = TRIP.calib;
  return `v${C.featureVersion}:${hashJson(physicsOnly(prior))}:${hashJson([params.yawDragK, params.wetCrrFactor, params.stillRho, params.maxAccelMps2, params.cutoffMinMps, TRIP.model.speedSmoothS, C.tareLb, C.typicalCargoLb])}`;
}

/** Null when superseded (a newer run was started) or cancelled. Throws when the DEM or the worker fails. */
export async function runTripModel(r: TripResult, wx: TripWeather | null, deps: TripModelDeps, signal?: AbortSignal, mass?: (ts: number) => MassAt): Promise<TripModelRun | null> {
  const at = r.range?.[1];
  const profile = deps.profile(at);
  const prior = deps.priorProfile?.(at) ?? profile;
  const params: TraceParams = defaultTraceParams(mphToMps(TRIP.model.targetGpsMph));
  const base = `${hashJson(profile)}:${hashJson(params)}`;
  const nSegs = r.days.reduce((t, d) => t + d.analysis.segments.length, 0);
  const wxSegs = wx && wx.segs.length === nSegs ? wx.segs : null; // weather of another selection is not this trip's

  const all: Array<{ seg: TraceSegment; key: string; model: Omit<SegmentModel, 'parts'> }> = [];
  const basis = modelBasis(prior);
  let missingM = 0, totalM = 0, offset = 0;
  const tracks: TrackTerrainOf[] = [];
  for (const d of r.days) {
    const axis = trackAxis(d.steps, TRIP.model.demSpacingM);
    const terrain = await trackTerrain(axis, deps.sampler, TRIP.model.demSpacingM, signal);
    if (signal?.aborted) return null;
    tracks.push({ steps: d.steps, axis, terrain });
    const grades = Float64Array.from(axis.stepD, (D) => (terrain ? gradeAtD(terrain, D) : NaN));
    const dayWx = wxSegs ? wxSegs.slice(offset, offset + d.analysis.segments.length) : [];
    const b = traceSegments(d, dayWx, grades);
    missingM += b.gradeMissingM; totalM += b.gradeTotalM;
    d.analysis.segments.forEach((s, k) => {
      const seg = b.segs[k]!;
      const m = mass?.((s.startTs + s.endTs) / 2);
      if (m) seg.massKg = m.massKg;
      const work = segmentWork(seg, prior, seg.massKg ?? prior.massKg, params);
      all.push({ seg, key: `${base}:${traceKey(seg)}`, model: {
        startTs: s.startTs, endTs: s.endTs, mode: s.mode, distanceM: s.distanceM, movingS: s.movingS, noWeather: !dayWx[k] || dayWx[k]!.noWeather,
        work, massKind: m?.kind ?? 'unknown', gradeTotalM: b.segGrade[k]!.totalM, gradeMissingM: b.segGrade[k]!.missingM,
      } });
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
    idleGalPerH: profile.idleFuelGalPerH, idleFactorAt: idleFactors(wx), capMph: TRIP.model.targetGpsMph, basis, tracks,
  };
}

/** The idle multiplier from the trip's weather at a time (the reading at the nearest fix), memoised per hour. */
export function idleFactors(wx: Pick<TripWeather, 'tickAt'> | null): (ts: number) => number {
  if (!wx) return () => 1;
  const memo = new Map<number, number>();
  return (ts) => {
    const h = Math.floor(ts / 3_600_000);
    let f = memo.get(h);
    if (f === undefined) { f = idleTempFactor(wx.tickAt(h * 3_600_000 + 1_800_000)?.tempC ?? null); memo.set(h, f); }
    return f;
  };
}
