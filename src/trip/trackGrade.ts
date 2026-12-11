// Grade along a recorded track from the DEM, not from GPS altitude (PLAN Part 8.2). The track's own distance axis is the
// running sum of the moving steps' position differences (a jump across a gap counts), thinned to one point per
// `spacingM` for sampling; the existing truck terrain builder cleans and smooths the elevations into grades.
import { chooseDemZoom, sampleMany } from '../elevation/sampler';
import { segmentGrade } from '../truck/simulation/routeSimulator';
import { buildTruckTerrain } from '../truck/terrain';
import type { TruckTerrain } from '../truck/terrain/types';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Step } from './steps';

export interface TrackAxis {
  /** Distance along the track at the end of each step (m); standing steps keep the distance they stopped at. */
  stepD: Float64Array;
  /** The thinned points to sample, and their distances. */
  pts: LngLat[];
  d: number[];
  lengthM: number;
}

export function trackAxis(steps: readonly Step[], spacingM: number): TrackAxis {
  const stepD = new Float64Array(steps.length);
  const pts: LngLat[] = [], d: number[] = [];
  let D = 0, prev: LngLat | null = null, kept = -Infinity;
  steps.forEach((s, i) => {
    if (s.moving) {
      const pos: LngLat = [s.lng, s.lat];
      if (prev) D += haversine(prev, pos);
      prev = pos;
      if (!pts.length || D - kept >= spacingM) { pts.push(pos); d.push(D); kept = D; }
    }
    stepD[i] = D;
  });
  if (prev && D > kept) { pts.push(prev); d.push(D); }
  return { stepD, pts, d, lengthM: D };
}

/** Elevation of each point (m), NaN where unknown. Injectable so tests need no tiles. */
export type ElevationSampler = (points: LngLat[], zoom: number, signal?: AbortSignal) => Promise<ArrayLike<number>>;

export const demSampler: ElevationSampler = (points, zoom, signal) => sampleMany(points, zoom, { signal });

/** The truck terrain (smoothed DEM grades) along the axis; null when the track is too short to have any. */
export async function trackTerrain(axis: TrackAxis, sampler: ElevationSampler, spacingM: number, signal?: AbortSignal): Promise<TruckTerrain | null> {
  if (axis.pts.length < 2 || axis.lengthM < 2 * spacingM) return null;
  const mid = axis.pts[axis.pts.length >> 1]!;
  const e = await sampler(axis.pts, chooseDemZoom(spacingM, mid[1], axis.lengthM), signal);
  return buildTruckTerrain({ d: axis.d, e, lengthM: axis.lengthM });
}

/** Grade (fraction) at a distance along the axis; NaN when the DEM gave nothing there. */
export function gradeAtD(t: TruckTerrain, d: number): number {
  const i = Math.max(0, Math.min(t.distance.length - 2, Math.floor((d - (t.distance[0] ?? 0)) / t.stepM)));
  return segmentGrade(t, i);
}
