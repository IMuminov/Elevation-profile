import { PROFILE_MAX_POINTS, PROFILE_MIN_STEP } from '../config';
import { chooseDemZoom, sampleMany } from '../elevation/sampler';
import type { Profile, ProfilePoint, Route } from '../types';
import { cumulativeDistances } from '../util/geo';
import { resampleLine } from '../util/polyline';
import { despike, fillNaN, median3, movingAverage, smoothingPreset, type SmoothingLevel } from './filters';
import { computeGrades, findSteepSections } from './grades';
import { computeStats, findClimbs, findDescents } from './stats';
import { DESPIKE_MAX_GRADE, DESPIKE_MAX_LEN_M } from '../config';

export interface BuildProfileOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  smoothing?: SmoothingLevel;
  sampler?: typeof sampleMany;
}

const abortError = () => new DOMException('Aborted', 'AbortError');

export async function buildProfile(route: Route, opts: BuildProfileOptions = {}): Promise<Profile> {
  const { signal, onProgress, smoothing = 'medium', sampler = sampleMany } = opts;
  if (signal?.aborted) throw abortError();
  const length = cumulativeDistances(route.coordinates).at(-1) ?? 0;
  const step = Math.max(PROFILE_MIN_STEP, length / PROFILE_MAX_POINTS);
  const { d, pts } = resampleLine(route.coordinates, step);
  const midLat = pts[Math.floor(pts.length / 2)]![1];
  const demZoom = chooseDemZoom(step, midLat, length);

  const samples = route.elevations;
  let idx = 0;
  const raw =
    samples && samples.length >= 2
      ? Float32Array.from(d, (distance) => {
          while (idx < samples.length - 2 && samples[idx + 1]![0] < distance) idx++;
          const [start, a] = samples[idx]!;
          const [end, b] = samples[idx + 1]!;
          return a + (b - a) * Math.max(0, Math.min(1, (distance - start) / (end - start)));
        })
      : await sampler(pts, demZoom, {
          signal,
          onProgress: (done, total) => onProgress?.(total > 0 ? (done / total) * 0.95 : 0.95),
        });
  if (signal?.aborted) throw abortError();

  const filled = fillNaN(raw);
  const { e: despiked } = despike(filled, step, DESPIKE_MAX_GRADE, DESPIKE_MAX_LEN_M);
  const windowPts = Math.max(3, Math.round(smoothingPreset(smoothing) / step));
  const e = movingAverage(median3(despiked), windowPts);
  const grade = computeGrades(d, e);

  const points: ProfilePoint[] = pts.map((p, i) => ({
    d: d[i]!,
    lng: p[0],
    lat: p[1],
    eRaw: filled[i]!,
    e: e[i]!,
    grade: grade[i]!,
  }));
  const profile: Profile = {
    points,
    step,
    demZoom,
    stats: computeStats(points),
    climbs: findClimbs(d, e, {}, grade),
    descents: findDescents(d, e, {}, grade),
    steepSections: findSteepSections(d, grade, e),
    missingFraction: raw.length ? raw.filter((v) => Number.isNaN(v)).length / raw.length : 0,
  };
  onProgress?.(1);
  return profile;
}
