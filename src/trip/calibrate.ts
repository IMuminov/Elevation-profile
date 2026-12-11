// Calibration from fill-up intervals (PLAN Part 9, pure). For each good interval i the measured gallons G_i are modelled
// as Σ_k θ_k · X_ik, where X_ik are the gallons the prior truck model assigns to cause k (calibFeatures.ts), so every
// multiplier θ_k has the prior 1. The fit is ridge regression toward that prior (a Gaussian prior on each θ_k): with
// few intervals the multipliers stay near 1; with many they follow the data. Reported with its uncertainty, the
// residual per interval, and the leave-one-out error, which is the honest accuracy (the interval was not used for it).
import { TRIP } from '../config';
import { dot, invert, matVec } from '../util/linalg';
import { FEATURES, auxGalPerH, type FeatureVec } from './calibFeatures';
import { idleFuelWatts, willansSlope } from '../truck/physics/fuelModel';
import { TRUCK_MODEL, validateProfile, type TruckProfile } from '../truck/physics/profile';

const C = TRIP.calib;

/** One fill-up interval as the fit sees it. Saved on the device, so it is plain JSON. */
export interface CalibRow {
  /** `${fromFillupId}>${toFillupId}` */
  key: string;
  fromTs: number; toTs: number;
  measuredGal: number;
  /** Gallons the prior model assigns to each cause (FEATURES order). */
  x: FeatureVec;
  miles: number;
  /** Quality shares (0–1) and the fill-up interval's own verdict. */
  usable: boolean;
  gradeGapShare: number; noWeatherShare: number; massKnownShare: number; assumedCargoShare: number;
  /** Fingerprint of the prior profile and model parameters the features were made with. */
  basis: string;
  savedAt: number;
}

export interface GoodVerdict { good: boolean; reasons: string[] }
/** Whether an interval may feed the fit, and what is wrong when not. */
export function judge(r: CalibRow): GoodVerdict {
  const reasons: string[] = [];
  if (!r.usable) reasons.push('the fill-up check flagged it');
  if (r.gradeGapShare > C.maxGradeGapShare) reasons.push('the elevation map had gaps');
  if (r.noWeatherShare > C.maxNoWeatherShare) reasons.push('no weather for much of it');
  if (r.massKnownShare < C.minMassKnownShare) reasons.push('the load was not matched to the track (weight unknown)');
  if (!(r.measuredGal > 0) || r.x.some((v) => !Number.isFinite(v))) reasons.push('unreadable numbers');
  else if (Math.abs(r.x.reduce((t, v) => t + v, 0) - r.measuredGal) / r.measuredGal > C.maxPriorMissShare) reasons.push('its fuel is far from anything the model predicts (a missing fill-up or a typo?)');
  return { good: reasons.length === 0, reasons };
}

export interface IntervalFit {
  key: string;
  measuredGal: number;
  /** Prior model (θ = 1) and fitted model gallons, and the error of each: (model − measured) / measured. */
  priorGal: number; fitGal: number;
  priorErr: number; fitErr: number;
  /** Leave-one-out: the fit made without this interval, applied to it. */
  looGal: number; looErr: number;
}

export interface Fit {
  /** The intervals used (good, matching the basis). */
  n: number;
  theta: number[];
  /** One standard deviation of each θ (posterior). */
  sd: number[];
  intervals: IntervalFit[];
  /** Mean absolute error and mean signed error (bias), as shares of the measured gallons. */
  priorMae: number; fitMae: number; looMae: number;
  priorBias: number; fitBias: number; looBias: number;
}

const mean = (a: readonly number[]): number => (a.length ? a.reduce((t, v) => t + v, 0) / a.length : 0);

/** Noise sd (gallons) of one interval's measured fuel. */
export const noiseSd = (gal: number): number => Math.hypot(C.noiseAbsGal, C.noiseRelShare * gal);

/** Ridge fit toward θ = 1. Null with no rows (nothing to fit) or a singular system. */
export function fitRidge(rows: readonly CalibRow[]): Fit | null {
  const K = FEATURES.length;
  if (!rows.length) return null;
  const prec = FEATURES.map((k) => 1 / (C.priorSd[k] ** 2));
  const A = Array.from({ length: K }, (_, i) => Array.from({ length: K }, (_, j) => (i === j ? prec[i]! : 0)));
  const b = prec.slice();
  for (const r of rows) {
    const w = 1 / noiseSd(r.measuredGal) ** 2;
    for (let i = 0; i < K; i++) {
      b[i]! += w * r.x[i]! * r.measuredGal;
      for (let j = 0; j < K; j++) A[i]![j]! += w * r.x[i]! * r.x[j]!;
    }
  }
  const Ainv = invert(A);
  if (!Ainv) return null;
  const theta = matVec(Ainv, b);
  const intervals = rows.map((r): IntervalFit => {
    const w = 1 / noiseSd(r.measuredGal) ** 2;
    const fitGal = dot(theta, r.x);
    const h = w * dot(r.x, matVec(Ainv, r.x)); // leverage
    const resid = r.measuredGal - fitGal;
    const looGal = r.measuredGal - resid / Math.max(1e-9, 1 - h);
    const priorGal = r.x.reduce((t, v) => t + v, 0);
    const e = (g: number): number => (g - r.measuredGal) / r.measuredGal;
    return { key: r.key, measuredGal: r.measuredGal, priorGal, fitGal, priorErr: e(priorGal), fitErr: e(fitGal), looGal, looErr: e(looGal) };
  });
  const abs = (f: (i: IntervalFit) => number): number => mean(intervals.map((i) => Math.abs(f(i))));
  const sgn = (f: (i: IntervalFit) => number): number => mean(intervals.map(f));
  return {
    n: rows.length, theta, sd: Ainv.map((r, i) => Math.sqrt(Math.max(0, r[i]!))), intervals,
    priorMae: abs((i) => i.priorErr), fitMae: abs((i) => i.fitErr), looMae: abs((i) => i.looErr),
    priorBias: sgn((i) => i.priorErr), fitBias: sgn((i) => i.fitErr), looBias: sgn((i) => i.looErr),
  };
}

export interface CalibStatus {
  goodCount: number;
  needed: number;
  /** Rows skipped and why (count per reason). */
  excluded: Array<{ key: string; reasons: string[] }>;
  /** Rows made with other settings or priors (not mixed into the fit). */
  staleCount: number;
  /** True once there are enough good intervals for the calibrated profile to be switched on. */
  ready: boolean;
}

/** Rows that may be fitted under this basis, and the status. `rows` is everything saved. */
export function select(rows: readonly CalibRow[], basis: string): { good: CalibRow[]; status: CalibStatus } {
  const good: CalibRow[] = [], excluded: CalibStatus['excluded'] = [];
  let staleCount = 0;
  for (const r of rows) {
    if (r.basis !== basis) { staleCount++; continue; }
    const v = judge(r);
    if (v.good) good.push(r); else excluded.push({ key: r.key, reasons: v.reasons });
  }
  return { good, status: { goodCount: good.length, needed: C.minGoodIntervals, excluded, staleCount, ready: good.length >= C.minGoodIntervals } };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface Calibrated { profile: TruckProfile; clamped: string[] }

/**
 * The prior profile with the fitted multipliers applied. θ_climb scales the engine's fuel per unit of work (efficiency),
 * θ_aero and θ_roll are relative to it (CdA and Crr), θ_kinetic / θ_climb the rotating mass, θ_idle the idle rate, θ_move
 * the base fuel while rolling (through the accessory load). Multipliers outside [multMin, multMax] are clamped and named.
 */
export function calibratedProfile(prior: TruckProfile, theta: readonly number[]): Calibrated {
  const clamped: string[] = [];
  const get = (k: (typeof FEATURES)[number]): number => {
    const v = theta[FEATURES.indexOf(k)]!;
    const c = clamp(v, C.multMin, C.multMax);
    if (c !== v) clamped.push(k);
    return c;
  };
  const [aero, roll, climb, kinetic, idle, move] = [get('aero'), get('roll'), get('climb'), get('kinetic'), get('idle'), get('move')];
  const R = TRUCK_MODEL.ranges;
  const within = (v: number, r: readonly [number, number]): number => clamp(v, r[0], r[1]);

  // engine efficiency: fuel per unit of brake power × climb
  const e = prior.efficiency;
  const f0 = idleFuelWatts(prior);
  const efficiency: TruckProfile['efficiency'] = e.kind === 'constant'
    ? { ...e, eta: within(e.eta / climb, R.etaRef) }
    : { ...e, etaRef: within(e.refPowerW / (f0 + (e.refPowerW / e.etaRef - f0) * climb), R.etaRef) };
  const idleGal = prior.idleFuelGalPerH * idle;
  const withIdle: TruckProfile = { ...prior, efficiency, idleFuelGalPerH: idleGal };
  // base fuel under way = idle + accessories: move × the prior's, with the accessories taking up the difference
  const wantAux = Math.max(0, move * (prior.idleFuelGalPerH + auxGalPerH(prior)) - idleGal);
  const slope = prior.efficiency.kind === 'constant' ? prior.efficiency.eta : willansSlope(withIdle);
  const auxFuelW = (wantAux * withIdle.dieselJPerGal) / 3600;
  const auxPowerW = within(auxFuelW * slope, R.auxPowerW);
  const profile: TruckProfile = {
    ...withIdle,
    cdA: within(prior.cdA * (aero / climb), R.cdA),
    crr: within(prior.crr * (roll / climb), R.crr),
    rotatingMassFraction: within((1 + prior.rotatingMassFraction) * (kinetic / climb) - 1, R.rotatingMassFraction),
    auxPowerW,
  };
  if (validateProfile(profile).length) return { profile: prior, clamped: [...clamped, 'invalid'] };
  return { profile, clamped };
}

/** Gallons one fitted vector predicts for a feature row. */
export const predict = (theta: readonly number[], x: readonly number[]): number => dot(theta, x);

