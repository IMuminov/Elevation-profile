import { TRUCK_LIVE, YAW_DRAG_K } from '../config';
import { evaluateFuel, type OperatingState } from '../physics/fuelModel';
import type { TruckProfile } from '../physics/profile';

/** Filter memory between fixes. Plain data (JSON-safe). */
export interface LiveFilterState {
  lastTs: number | null;
  lastDistanceM: number | null;
  /** Low-passed speed (m/s). */
  speedMps: number | null;
  /** Smoothed acceleration (m/s²). */
  accelMps2: number;
}

export interface LiveSample {
  /** Fix timestamp (ms). */
  timestampMs: number;
  /** Wall clock (ms) when the sample is processed; used for staleness. */
  nowMs: number;
  speedMps: number | null;
  /** Map-matched distance along the route (m); null when unknown. */
  distanceAlongM: number | null;
  accuracyM?: number | null;
  offRoute?: boolean;
  /** Local fuel grade as a fraction (T02 terrain); NaN/null when unavailable. */
  gradeFraction: number | null;
  /** Drivetrain known engaged (fuel cutoff possible). Unknown = false. */
  drivetrainEngaged?: boolean;
  /** The route's weather here now (src/truck/simulation/weatherAir.ts); absent = still air, as before. */
  air?: { rho: number; crrFactor: number; headMps: number; crossMps: number } | null;
}

export type RejectReason =
  | 'duplicate'
  | 'outOfOrder'
  | 'stale'
  | 'inaccurate'
  | 'noSpeed'
  | 'badSpeed'
  | 'jump'
  | 'backward'
  | 'offRoute'
  | 'noGrade'
  | 'badProfile';

export type LiveQuality = 'good' | 'low' | 'unavailable';

export interface LiveResult {
  accepted: boolean;
  reason?: RejectReason;
  quality: LiveQuality;
  state: OperatingState | 'unavailable';
  /** Current fuel rate, US gal/h; null when unavailable. Never NaN/Infinity. */
  fuelGalPerH: number | null;
  /** Instantaneous MPG for display only (never integrated); null when stopped or unavailable. */
  mpg: number | null;
  speedMps: number | null;
  accelMps2: number | null;
  gradeFraction: number | null;
  /** Seconds since the previous accepted fix (0 on the first fix or after a restart). */
  dtS: number;
  /** True when history was discarded (gap or discontinuity), so acceleration restarted at 0. */
  restarted: boolean;
}

export const initialLiveState = (): LiveFilterState => ({
  lastTs: null,
  lastDistanceM: null,
  speedMps: null,
  accelMps2: 0,
});

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

type Step = { state: LiveFilterState; result: LiveResult };

const rejected = (state: LiveFilterState, reason: RejectReason, speed: number | null = null): Step => ({
  state,
  result: {
    accepted: false,
    reason,
    quality: 'unavailable',
    state: 'unavailable',
    fuelGalPerH: null,
    mpg: null,
    speedMps: speed,
    accelMps2: null,
    gradeFraction: null,
    dtS: 0,
    restarted: false,
  },
});

/**
 * Pure live step. Rejected fixes leave the filter state untouched. A map-matching jump restarts the filter at that
 * fix so history from before the discontinuity is not used for acceleration.
 */
export function updateLive(prev: LiveFilterState, s: LiveSample, profile: TruckProfile): Step {
  const C = TRUCK_LIVE;
  if (!finite(s.timestampMs) || !finite(s.nowMs)) return rejected(prev, 'outOfOrder');
  if (prev.lastTs !== null && s.timestampMs === prev.lastTs) return rejected(prev, 'duplicate');
  if (prev.lastTs !== null && s.timestampMs < prev.lastTs) return rejected(prev, 'outOfOrder');
  if (s.nowMs - s.timestampMs > C.staleMs) return rejected(prev, 'stale');
  if (finite(s.accuracyM) && s.accuracyM > C.maxAccuracyM) return rejected(prev, 'inaccurate');
  if (s.speedMps === null || s.speedMps === undefined) return rejected(prev, 'noSpeed');
  if (!finite(s.speedMps) || s.speedMps < 0 || s.speedMps > C.maxSpeedMps) return rejected(prev, 'badSpeed');
  if (s.offRoute) return rejected(prev, 'offRoute', s.speedMps);

  let base = prev;
  let restarted = false;
  let dt = prev.lastTs === null ? 0 : (s.timestampMs - prev.lastTs) / 1000;
  if (dt > C.maxGapS) {
    base = initialLiveState();
    restarted = true;
    dt = 0;
  }
  if (base.lastDistanceM !== null && finite(s.distanceAlongM) && dt > 0) {
    const delta = s.distanceAlongM - base.lastDistanceM;
    if (delta < -C.backwardToleranceM) return rejected(prev, 'backward', s.speedMps);
    const allowed = C.jumpFactor * Math.max(s.speedMps, base.speedMps ?? 0) * dt + C.jumpSlackM;
    if (delta > allowed) return finish(initialLiveState(), s, profile, 0, true);
  }
  return finish(base, s, profile, dt, restarted);
}

function finish(base: LiveFilterState, s: LiveSample, profile: TruckProfile, dt: number, restarted: boolean): Step {
  const C = TRUCK_LIVE;
  const v = s.speedMps as number;
  let vf = v;
  let accel = 0;
  if (base.speedMps !== null && dt > 0) {
    const a = 1 - Math.exp(-dt / C.speedTauS);
    vf = base.speedMps + a * (v - base.speedMps);
    const raw = (vf - base.speedMps) / dt;
    const clamped = Math.max(-C.maxAccelMps2, Math.min(C.maxAccelMps2, raw));
    const b = 1 - Math.exp(-dt / C.accelTauS);
    accel = base.accelMps2 + b * (clamped - base.accelMps2);
  }
  const state: LiveFilterState = {
    lastTs: s.timestampMs,
    lastDistanceM: finite(s.distanceAlongM) ? s.distanceAlongM : base.lastDistanceM,
    speedMps: vf,
    accelMps2: accel,
  };
  const grade = finite(s.gradeFraction) ? s.gradeFraction : null;
  const common = { speedMps: vf, accelMps2: accel, gradeFraction: grade, dtS: dt, restarted };
  const unavailable = (reason: RejectReason): Step => ({
    state,
    result: { accepted: true, reason, quality: 'unavailable', state: 'unavailable', fuelGalPerH: null, mpg: null, ...common },
  });
  // Never treat a missing grade as flat: no fuel estimate (the tracker records a coverage gap).
  if (grade === null) return unavailable('noGrade');
  const fuel = evaluateFuel(profile, {
    speedMps: vf,
    gradeFraction: grade,
    accelMps2: accel,
    drivetrainEngaged: s.drivetrainEngaged === true,
    ...(s.air ? { airDensity: s.air.rho, crrFactor: s.air.crrFactor, headwindMps: s.air.headMps, crosswindMps: s.air.crossMps, yawDragK: YAW_DRAG_K } : {}),
  });
  if (fuel.fuelGalPerH === null || !Number.isFinite(fuel.fuelGalPerH)) return unavailable('badProfile');
  const low = restarted || dt === 0 || (finite(s.accuracyM) && s.accuracyM > C.maxAccuracyM / 2);
  return {
    state,
    result: {
      accepted: true,
      quality: low ? 'low' : 'good',
      state: fuel.state,
      fuelGalPerH: fuel.fuelGalPerH,
      mpg: fuel.mpg !== null && Number.isFinite(fuel.mpg) ? fuel.mpg : null,
      ...common,
    },
  };
}
