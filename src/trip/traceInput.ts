// Recorded driving segments → the truck model's input (pure, PLAN Part 8.2): per step the recorded GPS speed, the DEM grade
// and the segment's weather. A segment with no weather runs in still air at ρ 1.225 (the model's own default).
import { TRIP, WEATHER } from '../config';
import type { TraceSegment } from '../truck/simulation/drivenTrace';
import { roadCrrFactor } from '../truck/physics/rolling';
import type { SegmentWeather } from '../weather/segmentWeather';
import type { DayData } from './tripData';
import type { Step } from './steps';

export interface TraceBuild {
  /** One per analysed segment of the day, in order. */
  segs: TraceSegment[];
  /** Metres of the day's driving whose DEM grade was missing (run as flat). */
  gradeMissingM: number;
  gradeTotalM: number;
  /** The same per segment (metres driven, and of those with no DEM grade). */
  segGrade: Array<{ totalM: number; missingM: number }>;
}

/** Index of the first step that starts at or after `ts` (steps are in time order). */
function firstFrom(steps: readonly Step[], ts: number): number {
  let lo = 0, hi = steps.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (steps[mid]!.t0 < ts) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * GPS speeds smoothed over time (model audit M3): each moving step's speed becomes the dt-weighted mean of the moving
 * steps of its unbroken run (no stop, no time gap) whose fix lies within ±`halfWindowS` of its own. Phone speed noise
 * would otherwise be read as constant speeding up and slowing down: the speed-ups cost fuel and the slow-downs mostly
 * do not give it back, so noise alone adds fuel. Standing steps stay 0. Returns one value per step of `steps`.
 */
export function smoothedSpeeds(steps: readonly Step[], halfWindowS: number): Float64Array {
  const n = steps.length;
  const out = new Float64Array(n);
  const ms = halfWindowS * 1000;
  let runStart = 0;
  for (let i = 0; i < n; i++) {
    const s = steps[i]!;
    if (!s.moving) { out[i] = 0; continue; }
    const prev = i > 0 ? steps[i - 1]! : null;
    if (!prev || !prev.moving || prev.t1 !== s.t0) runStart = i;
    let sum = 0, w = 0;
    for (let j = i; j >= runStart && s.t1 - steps[j]!.t1 <= ms; j--) { sum += steps[j]!.speedMps * steps[j]!.dt; w += steps[j]!.dt; }
    for (let j = i + 1; j < n; j++) {
      const q = steps[j]!, p = steps[j - 1]!;
      if (!q.moving || p.t1 !== q.t0 || q.t1 - s.t1 > ms) break;
      sum += q.speedMps * q.dt; w += q.dt;
    }
    out[i] = w > 0 ? sum / w : s.speedMps;
  }
  return out;
}

/**
 * `grades[i]` is the DEM grade at the end of the day's step i (NaN = none). `wx[k]` is the weather of the day's
 * segment k, or undefined / noWeather for still air.
 */
export function traceSegments(day: DayData, wx: ReadonlyArray<SegmentWeather | undefined>, grades: ArrayLike<number>): TraceBuild {
  const steps = day.steps;
  const speed = smoothedSpeeds(steps, TRIP.model.speedSmoothS);
  let gradeMissingM = 0, gradeTotalM = 0;
  const segGrade: Array<{ totalM: number; missingM: number }> = [];
  const segs = day.analysis.segments.map((seg, k): TraceSegment => {
    const from = firstFrom(steps, seg.startTs);
    let to = from;
    while (to < steps.length && steps[to]!.t1 <= seg.endTs) to++;
    const n = to - from;
    const dt = new Float64Array(n), v0 = new Float64Array(n), v1 = new Float64Array(n), grade = new Float64Array(n);
    const moving = new Uint8Array(n);
    const sg = { totalM: 0, missingM: 0 };
    for (let j = 0; j < n; j++) {
      const i = from + j, s = steps[i]!, prev = i > 0 ? steps[i - 1]! : null;
      dt[j] = s.dt;
      v1[j] = s.moving ? speed[i]! : 0;
      v0[j] = prev && prev.t1 === s.t0 ? (prev.moving ? speed[i - 1]! : 0) : v1[j]!;
      moving[j] = s.moving ? 1 : 0;
      const g = grades[i] ?? NaN;
      if (s.moving) {
        gradeTotalM += s.driveM; sg.totalM += s.driveM;
        if (!Number.isFinite(g)) { gradeMissingM += s.driveM; sg.missingM += s.driveM; }
      }
      grade[j] = Number.isFinite(g) && s.moving ? g : 0;
    }
    segGrade.push(sg);
    const w = wx[k];
    const air = w && !w.noWeather;
    return {
      mode: seg.mode, dt, v0, v1, grade, moving,
      headMps: air ? w.headMps : 0, crossMps: air ? w.crossMps : 0, rho: air ? w.rho : WEATHER.stdDensity, wet: air ? w.wet : false,
      crrFactor: air ? roadCrrFactor(w.tempC, w.wet) : 1,
    };
  });
  return { segs, gradeMissingM, gradeTotalM, segGrade };
}

const FNV = 16777619;
function mix(h: number, x: number): number { return Math.imul(h ^ Math.round(x * 1e5), FNV) >>> 0; }

/** A fingerprint of everything one segment's result depends on (the profile and parameters are hashed apart). */
export function traceKey(s: TraceSegment): string {
  let h = 2166136261;
  for (const a of [s.dt, s.v0, s.v1, s.grade, s.moving]) for (let i = 0; i < a.length; i++) h = mix(h, a[i]!);
  for (const x of [s.headMps, s.crossMps, s.rho, s.wet ? 1 : 0, s.massKg ?? 0, s.crrFactor ?? 1]) h = mix(h, x);
  return `${s.mode}:${s.dt.length}:${h.toString(36)}`;
}
