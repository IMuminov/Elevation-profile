// Terrain of a trip (docs/WEEKS_TRIPS_PLAN.md §4.5), read off the DEM the fuel model already sampled along each day's
// track (`TripModelRun.tracks`): climb and descent, highest and lowest point, the steepest grade held for
// `WORK.terrain.steepWindowM`, miles in each grade class (`GRADE_CLASSES`), and a thinned elevation profile with its
// grade for the Trip screen. Only the part of the track inside [fromTs, toTs] (the `loaded` phase) counts. Pure.
// Climb and descent are counted the way the planned route's are (src/profile/buildProfile.ts), so the two can be
// compared: the elevations at the route profile's spacing for a drive of this length, the same median and moving
// average, the same hysteresis. Summing every rise between the track's own 25 m samples counted the DEM's roughness
// (cuts, bridges, noise) as climb: about twice the road's on a long trip.
import { GRADE_CLASSES, HYSTERESIS_M, PROFILE_MAX_POINTS, PROFILE_MIN_STEP, WORK } from '../config';
import { median3, movingAverage, smoothingPreset } from '../profile/filters';
import { ascentDescent } from '../profile/stats';
import type { TrackTerrainOf } from '../trip/tripModel';
import { M_PER_MI } from '../util/units';
import type { TripTerrain } from './types';

/** The elevation profile kept for the Trip screen: distance from the start (m), elevation (m), grade (%; NaN unknown). */
export interface TerrainProfile { d: number[]; e: number[]; g: number[] }

/** The distance window of one day's track that lies inside [fromTs, toTs]; null when none of it does. */
export function distanceWindow(t: Pick<TrackTerrainOf, 'steps' | 'axis'>, fromTs: number, toTs: number): [number, number] | null {
  let first = -1, last = -1;
  t.steps.forEach((s, i) => {
    if (s.t1 <= fromTs || s.t0 >= toTs) return;
    if (first < 0) first = i;
    last = i;
  });
  if (first < 0) return null;
  const a = first > 0 ? t.axis.stepD[first - 1]! : 0;
  const b = t.axis.stepD[last]!;
  return b > a ? [a, b] : null;
}

const classOf = (pct: number): number => {
  const k = GRADE_CLASSES.findIndex((c) => Math.abs(pct) <= c.max);
  return k < 0 ? GRADE_CLASSES.length - 1 : k;
};

/** Samples the terrain builder marked as not to be trusted: a jump or a sustained grade no road has, or no data. */
const untrusted = (q: string | undefined): boolean => q === 'low' || q === 'unavailable';

/** Every DEM sample inside the windows, in order, with the distance run across the days (m). An untrusted sample keeps
 *  its place but has no elevation or grade, so no climb, steepest grade or grade mile is counted across it. */
function samplesIn(tracks: readonly TrackTerrainOf[], fromTs: number, toTs: number): { d: number; e: number; g: number; stepM: number; day: number }[] {
  const out: { d: number; e: number; g: number; stepM: number; day: number }[] = [];
  let offset = 0;
  tracks.forEach((t, day) => {
    const w = t.terrain ? distanceWindow(t, fromTs, toTs) : null;
    if (!w || !t.terrain) return;
    const { distance, elevation, fuelGrade, stepM, quality } = t.terrain;
    let lastD = w[0];
    for (let k = 0; k < distance.length; k++) {
      const D = distance[k]!;
      if (D < w[0] || D > w[1]) continue;
      const bad = untrusted(quality[k]);
      out.push({ d: offset + D - w[0], e: bad ? NaN : elevation[k]!, g: bad ? NaN : fuelGrade[k]! * 100, stepM, day });
      lastD = D;
    }
    offset += lastD - w[0];
  });
  return out;
}

/**
 * Climb and descent (m) over each run of samples with a trusted elevation (none is counted across the night between
 * two days, or across a stretch the terrain builder did not trust): block means at the planned profile's spacing for
 * `lengthM`, then its filters.
 */
export function climbOf(pts: readonly { e: number; stepM: number; day: number }[], lengthM: number): { climbM: number; descentM: number } {
  const step = Math.max(PROFILE_MIN_STEP, lengthM / PROFILE_MAX_POINTS);
  let climbM = 0, descentM = 0;
  const close = (run: number[], stepM: number): void => {
    if (run.length < 2) return;
    const per = Math.max(1, Math.round(step / stepM));
    const blocks: number[] = [];
    for (let i = 0; i < run.length; i += per) {
      const end = Math.min(run.length, i + per);
      let sum = 0;
      for (let k = i; k < end; k++) sum += run[k]!;
      blocks.push(sum / (end - i));
    }
    const windowPts = Math.max(3, Math.round(smoothingPreset() / (per * stepM)));
    const a = ascentDescent(movingAverage(median3(Float32Array.from(blocks)), windowPts), HYSTERESIS_M);
    climbM += a.ascent; descentM += a.descent;
  };
  let run: number[] = [], day = -1, stepM = PROFILE_MIN_STEP;
  for (const p of pts) {
    if (p.day !== day || !Number.isFinite(p.e)) { close(run, stepM); run = []; day = p.day; stepM = p.stepM; }
    if (Number.isFinite(p.e)) run.push(p.e);
  }
  close(run, stepM);
  return { climbM, descentM };
}

/** The terrain of [fromTs, toTs] from the tracks, or null when the DEM gave nothing there. */
export function terrainOf(tracks: readonly TrackTerrainOf[], fromTs: number, toTs: number): { terrain: TripTerrain; profile: TerrainProfile } | null {
  const pts = samplesIn(tracks, fromTs, toTs);
  const known = pts.filter((p) => Number.isFinite(p.e));
  const trusted = pts.filter((p) => Number.isFinite(p.g)).length;
  if (known.length < 2) return null;
  let maxE = -Infinity, minE = Infinity;
  const milesByGrade = GRADE_CLASSES.map(() => 0);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (Number.isFinite(p.e)) { maxE = Math.max(maxE, p.e); minE = Math.min(minE, p.e); }
    if (Number.isFinite(p.g)) milesByGrade[classOf(p.g)]! += p.stepM / M_PER_MI;
  }
  const { climbM, descentM } = climbOf(pts, pts.reduce((t, p) => t + p.stepM, 0));
  return {
    terrain: { src: 'gps', climbM, descentM, maxElevM: maxE, minElevM: minE, steepestPct: steepest(pts, WORK.terrain.steepWindowM), milesByGrade, trustedShare: trusted / pts.length },
    profile: thin(pts, WORK.enrich.profilePoints),
  };
}

/** Why a trip's terrain is not shown: a climb no road has, or too little of the track with trusted elevation. */
export type TerrainProblem = 'climb' | 'coverage';

/**
 * Null when a trip's terrain can be shown. A recorded one is not when its climb or descent is more than
 * `WORK.terrain.maxClimbPerM` of the miles it measured plus `climbAllowanceM` (a bad track or bad elevation, not a road),
 * or when under `minTrustedShare` of its samples were trusted (the figures would be for part of the trip only). The
 * planned route's terrain is always shown.
 */
export function terrainProblem(t: TripTerrain): TerrainProblem | null {
  if (t.src !== 'gps') return null;
  const m = t.milesByGrade.reduce((a, x) => a + x, 0) * M_PER_MI;
  if (Math.max(t.climbM, t.descentM) > WORK.terrain.maxClimbPerM * m + WORK.terrain.climbAllowanceM) return 'climb';
  if (t.trustedShare !== null && t.trustedShare < WORK.terrain.minTrustedShare) return 'coverage';
  return null;
}

/** The largest |mean grade| (%) over `windowM` along one day's samples; null when no window fits. */
export function steepest(pts: readonly { d: number; e: number; day: number }[], windowM: number): number | null {
  let best: number | null = null;
  let j = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    if (!Number.isFinite(a.e)) continue;
    if (j < i) j = i;
    while (j < pts.length - 1 && pts[j]!.d - a.d < windowM && pts[j + 1]!.day === a.day) j++;
    const b = pts[j]!;
    const run = b.d - a.d;
    if (b.day !== a.day || run < windowM * 0.95 || !Number.isFinite(b.e)) continue;
    const g = (Math.abs(b.e - a.e) / run) * 100;
    if (best === null || g > best) best = g;
  }
  return best;
}

/** At most `n` points: the mean of each run of samples (elevation and grade over the known ones). */
export function thin(pts: readonly { d: number; e: number; g: number }[], n: number): TerrainProfile {
  const per = Math.max(1, Math.ceil(pts.length / n));
  const out: TerrainProfile = { d: [], e: [], g: [] };
  const mean = (xs: number[]): number => { const k = xs.filter(Number.isFinite); return k.length ? k.reduce((t, x) => t + x, 0) / k.length : NaN; };
  for (let i = 0; i < pts.length; i += per) {
    const run = pts.slice(i, i + per);
    out.d.push(Math.round(run[run.length - 1]!.d));
    out.e.push(Math.round(mean(run.map((p) => p.e)) * 10) / 10);
    out.g.push(Math.round(mean(run.map((p) => p.g)) * 10) / 10);
  }
  return out;
}
