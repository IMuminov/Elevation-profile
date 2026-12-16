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
  /** Idle gallons (at the prior rate) of stop time whose engine state is unknown: fuel the features may be missing. */
  unknownIdleGal: number;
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
  if (r.assumedCargoShare > C.maxAssumedCargoShare) reasons.push('a load\'s weight could not be read (20,000 lb assumed)');
  if (r.measuredGal > 0 && r.unknownIdleGal / r.measuredGal > C.maxUnknownIdleShare) reasons.push('the engine state at the stops is unknown for much of it');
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
  /** Posterior correlation of each pair of θ (K × K). Near ±1 = the data cannot tell the two causes apart. */
  corr: number[][];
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
    n: rows.length, theta, sd: Ainv.map((r, i) => Math.sqrt(Math.max(0, r[i]!))),
    corr: Ainv.map((r, i) => r.map((c, j) => c / Math.sqrt(Math.max(1e-30, Ainv[i]![i]! * Ainv[j]![j]!)))), intervals,
    priorMae: abs((i) => i.priorErr), fitMae: abs((i) => i.fitErr), looMae: abs((i) => i.looErr),
    priorBias: sgn((i) => i.priorErr), fitBias: sgn((i) => i.fitErr), looBias: sgn((i) => i.looErr),
  };
}

export interface CalibStatus {
  goodCount: number;
  /** Good intervals needed before the calibrated profile can be switched on (the one-multiplier fit). */
  needed: number;
  /** Rows skipped and why (count per reason). */
  excluded: Array<{ key: string; reasons: string[] }>;
  /** Rows made with other settings or priors (not mixed into the fit). */
  staleCount: number;
  /** Rows replaced by a newer row covering the same time (a fill-up deleted, merged or re-timed since). */
  supersededCount: number;
  /** True once there are enough good intervals for the calibrated profile to be switched on. */
  ready: boolean;
}

/** Rows that may be fitted under this basis, and the status. `rows` is everything saved. */
export function select(rows: readonly CalibRow[], basis: string): { good: CalibRow[]; status: CalibStatus } {
  const good: CalibRow[] = [], excluded: CalibStatus['excluded'] = [];
  let staleCount = 0, supersededCount = 0;
  // the same miles must never count twice: of rows whose times overlap, only the newest saved one is used
  const kept: CalibRow[] = [];
  for (const r of [...rows].filter((x) => x.basis === basis).sort((a, b) => b.savedAt - a.savedAt)) {
    if (kept.some((k) => r.fromTs < k.toTs && k.fromTs < r.toTs)) supersededCount++; else kept.push(r);
  }
  const keep = new Set(kept);
  for (const r of rows) {
    if (r.basis !== basis) { staleCount++; continue; }
    if (!keep.has(r)) continue;
    const v = judge(r);
    if (v.good) good.push(r); else excluded.push({ key: r.key, reasons: v.reasons });
  }
  return { good, status: { goodCount: good.length, needed: C.minScaleIntervals, excluded, staleCount, supersededCount, ready: good.length >= C.minScaleIntervals } };
}

/** Ridge-style fit of one multiplier s on the whole prior model (every θ = s), toward 1 (model audit M9). Its
 *  leave-one-out error is comparable with `fitRidge`'s. Null with no rows. */
export function fitScale(rows: readonly CalibRow[]): Fit | null {
  if (!rows.length) return null;
  const K = FEATURES.length;
  const sum = (r: CalibRow): number => r.x.reduce((t, v) => t + v, 0);
  const p0 = 1 / C.scalePriorSd ** 2;
  let A = p0, b = p0;
  for (const r of rows) { const w = 1 / noiseSd(r.measuredGal) ** 2, x = sum(r); A += w * x * x; b += w * x * r.measuredGal; }
  const s = b / A, sd = Math.sqrt(1 / A);
  const intervals = rows.map((r): IntervalFit => {
    const w = 1 / noiseSd(r.measuredGal) ** 2, x = sum(r);
    const fitGal = s * x, h = (w * x * x) / A;
    const looGal = r.measuredGal - (r.measuredGal - fitGal) / Math.max(1e-9, 1 - h);
    const e = (g: number): number => (g - r.measuredGal) / r.measuredGal;
    return { key: r.key, measuredGal: r.measuredGal, priorGal: x, fitGal, priorErr: e(x), fitErr: e(fitGal), looGal, looErr: e(looGal) };
  });
  const abs = (f: (i: IntervalFit) => number): number => mean(intervals.map((i) => Math.abs(f(i))));
  const sgn = (f: (i: IntervalFit) => number): number => mean(intervals.map(f));
  return {
    n: rows.length, theta: new Array<number>(K).fill(s), sd: new Array<number>(K).fill(sd),
    corr: Array.from({ length: K }, () => new Array<number>(K).fill(1)), intervals,
    priorMae: abs((i) => i.priorErr), fitMae: abs((i) => i.fitErr), looMae: abs((i) => i.looErr),
    priorBias: sgn((i) => i.priorErr), fitBias: sgn((i) => i.fitErr), looBias: sgn((i) => i.looErr),
  };
}

export type FitKind = 'scale' | 'six';

/** The fit to use: one multiplier from `minScaleIntervals`; the six separate ones from `minGoodIntervals`, but only when
 *  their chronological held-out error and bias beat the one multiplier. */
export function fitBest(rows: readonly CalibRow[]): { fit: Fit; kind: FitKind } | null {
  const scale = fitScale(rows);
  if (!scale) return null;
  if (rows.length >= C.minGoodIntervals) {
    // Preserve the chronological ordering and compare strictly later intervals.
    const sorted = [...rows].sort((a, b) => a.toTs - b.toTs);
    const training = sorted.slice(0, C.minGoodIntervals);
    const later = sorted.slice(C.minGoodIntervals).filter((r) => r.fromTs >= training[training.length - 1]!.toTs);
    const simple = fitScale(training), complex = fitRidge(training);
    if (simple && complex && later.length >= 3) {
      const error = (fit: Fit) => later.reduce((sum, r) => sum + Math.abs(predict(fit.theta, r.x) - r.measuredGal), 0);
      const bias = (fit: Fit) => Math.abs(later.reduce((sum, r) => sum + predict(fit.theta, r.x) - r.measuredGal, 0));
      const six = fitRidge(rows);
      if (six && error(complex) < error(simple) && bias(complex) <= bias(simple)) return { fit: six, kind: 'six' };
    }
  }
  return { fit: scale, kind: 'scale' };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** `applied` false: the mapped profile was not valid, so the priors are used (the card says so). */
export interface Calibrated { profile: TruckProfile; clamped: string[]; applied: boolean }

/**
 * The prior profile with the fitted multipliers applied. θ_climb scales the engine's fuel per unit of work (efficiency),
 * θ_aero and θ_roll are relative to it (CdA and Crr), θ_kinetic / θ_climb the rotating mass, θ_idle the idle rate, θ_move
 * the base fuel while rolling (through the accessory load). Multipliers outside [multMin, multMax] are clamped and named;
 * so is any profile value held at the edge of its physical range (the model then cannot follow that part of the fit).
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
  const within = (k: string, v: number, r: readonly [number, number]): number => {
    const c = clamp(v, r[0], r[1]);
    if (Math.abs(c - v) > 1e-9 * Math.max(1, Math.abs(v)) && !clamped.includes(k)) clamped.push(k);
    return c;
  };

  // engine efficiency: fuel per unit of brake power × climb. The Willans slope depends on the idle fuel too, so the new
  // reference efficiency is solved with the NEW idle rate: ref/η' = f0·θ_idle + (ref/η − f0)·θ_climb.
  const e = prior.efficiency;
  const f0 = idleFuelWatts(prior);
  const efficiency: TruckProfile['efficiency'] = e.kind === 'constant'
    ? { ...e, eta: within('climb', e.eta / climb, R.etaRef) }
    : { ...e, etaRef: within('climb', e.refPowerW / (f0 * idle + (e.refPowerW / e.etaRef - f0) * climb), R.etaRef) };
  const idleGal = prior.idleFuelGalPerH * idle;
  const withIdle: TruckProfile = { ...prior, efficiency, idleFuelGalPerH: idleGal };
  // base fuel under way = idle + accessories: move × the prior's, with the accessories taking up the difference
  const wantAuxGal = move * (prior.idleFuelGalPerH + auxGalPerH(prior)) - idleGal;
  if (wantAuxGal < 0) clamped.push('move');
  const slope = withIdle.efficiency.kind === 'constant' ? withIdle.efficiency.eta : willansSlope(withIdle);
  const auxFuelW = (Math.max(0, wantAuxGal) * withIdle.dieselJPerGal) / 3600;
  const auxPowerW = within('move', auxFuelW * slope, R.auxPowerW);
  const profile: TruckProfile = {
    ...withIdle,
    cdA: within('aero', prior.cdA * (aero / climb), R.cdA),
    crr: within('roll', prior.crr * (roll / climb), R.crr),
    rotatingMassFraction: within('kinetic', (1 + prior.rotatingMassFraction) * (kinetic / climb) - 1, R.rotatingMassFraction),
    auxPowerW,
  };
  if (validateProfile(profile).length) return { profile: prior, clamped, applied: false };
  return { profile, clamped: [...new Set(clamped)], applied: true };
}

/** Gallons one fitted vector predicts for a feature row. */
export const predict = (theta: readonly number[], x: readonly number[]): number => dot(theta, x);

