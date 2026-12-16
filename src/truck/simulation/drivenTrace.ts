// The truck model run on a RECORDED drive (PLAN Trip Part 8, pure): the recorded speed, the DEM grade, the weather. Where
// routeSimulator.ts invents a speed (a controller chasing a target), this takes the speed as given and only asks the fuel
// model what that drive burned. Attribution = six counterfactual runs in a fixed order; each part is the difference between
// consecutive runs, so the parts add up to the as-driven total exactly.
import { TRIP } from '../../config';
import { TRUCK, TRUCK_LIVE, WET_CRR_FACTOR, YAW_DRAG_K } from '../config';
import { evaluateFuel } from '../physics/fuelModel';
import type { TruckProfile } from '../physics/profile';

/** One driving segment's recorded steps. All arrays have one entry per step, in time order. */
export interface TraceSegment {
  /** Driving mode name (only 'city' is treated differently: stop-and-go smoothing). */
  mode: string;
  /** Seconds in the step. */
  dt: Float64Array;
  /** GPS speed at the start and end of the step (m/s). */
  v0: Float64Array;
  v1: Float64Array;
  /** Road grade (fraction, rise/run) from the DEM; 0 where the DEM has none. */
  grade: Float64Array;
  /** 1 while the truck moves, 0 while it stands (standing steps burn idle fuel). */
  moving: Uint8Array;
  /** Weather: wind along (positive = against) and across the heading at the truck's height (m/s), air density, wet road. */
  headMps: number;
  crossMps: number;
  rho: number;
  wet: boolean;
  /** The weather's whole multiplier on Crr (temperature × wet / snow, model audit M7); absent: the wet factor when wet. */
  crrFactor?: number;
  /** Truck mass for this segment (kg); the profile's when absent. */
  massKg?: number;
}

/** What a counterfactual run switches on (cumulative, in the fixed order of PLAN Part 8.3). */
export interface TraceVariant {
  /** Real wind, density and wet road; off = still air, ρ 1.225, dry road. */
  weather: boolean;
  /** Real grade; off = flat. */
  terrain: boolean;
  /** Engine-on standing fuel; off = it is removed (standing steps cost and take nothing). */
  idle: boolean;
  /** Real speed; off = speeds above `capMps` are held at it. */
  speed: boolean;
  /** Real stop-and-go; off = city segments run at their constant mean speed. */
  stopGo: boolean;
}

export interface TraceParams {
  /** The owner's target speed (m/s): the cap of the "speed" counterfactual. */
  capMps: number;
  yawDragK: number;
  wetCrrFactor: number;
  /** Air density of the standard atmosphere, used for "no weather". */
  stillRho: number;
  maxAccelMps2: number;
  /** Rolling at least this fast (m/s) counts as in gear: no power asked = no fuel (cut-off). Infinity = always idle fuel. */
  cutoffMinMps: number;
}

export const defaultTraceParams = (capMps: number): TraceParams => ({
  capMps, yawDragK: YAW_DRAG_K, wetCrrFactor: WET_CRR_FACTOR, stillRho: TRUCK.priors.airDensity, maxAccelMps2: TRUCK_LIVE.maxAccelMps2,
  cutoffMinMps: TRIP.model.cutoffMinMps,
});

/** The six runs: every switch on, then each one turned off in turn (PLAN Part 8.3). The last one is the baseline. */
export const RUNS: readonly TraceVariant[] = [
  { weather: true, terrain: true, idle: true, speed: true, stopGo: true }, // 1 as driven
  { weather: false, terrain: true, idle: true, speed: true, stopGo: true }, // 2 no wind
  { weather: false, terrain: false, idle: true, speed: true, stopGo: true }, // 3 also flat
  { weather: false, terrain: false, idle: false, speed: true, stopGo: true }, // 4 also idle removed
  { weather: false, terrain: false, idle: false, speed: false, stopGo: true }, // 5 also cruise capped
  { weather: false, terrain: false, idle: false, speed: false, stopGo: false }, // 6 also stop-and-go smoothed
];

/** Gallons burned by one segment under one variant. Distance is kept equal across variants: slower means longer. */
export function runSegment(seg: TraceSegment, profile: TruckProfile, v: TraceVariant, p: TraceParams): number {
  const n = seg.dt.length;
  const cap = v.speed ? Infinity : p.capMps;
  const head = v.weather ? seg.headMps : 0, cross = v.weather ? seg.crossMps : 0;
  const rho = v.weather ? seg.rho : p.stillRho;
  const crrFactor = v.weather ? seg.crrFactor ?? (seg.wet ? p.wetCrrFactor : 1) : 1;
  const mass = seg.massKg ?? profile.massKg;
  const smooth = !v.stopGo && seg.mode === 'city';

  // the trace to run: [dt, v0, v1] per step after the cap, with standing steps dropped when idle is removed
  const dt = new Float64Array(n), a = new Float64Array(n), vm = new Float64Array(n);
  let mDist = 0, mTime = 0;
  for (let i = 0; i < n; i++) {
    const w0 = seg.v0[i]!, w1 = seg.v1[i]!, wm = (w0 + w1) / 2;
    const c0 = Math.min(w0, cap), c1 = Math.min(w1, cap), cm = (c0 + c1) / 2;
    let d = seg.dt[i]!;
    if (seg.moving[i] && cm > 0 && cm < wm) d = (d * wm) / cm; // same distance at the lower speed
    dt[i] = d;
    vm[i] = cm;
    a[i] = d > 0 ? Math.max(-p.maxAccelMps2, Math.min(p.maxAccelMps2, (c1 - c0) / d)) : 0;
    if (seg.moving[i]) { mDist += cm * d; mTime += d; }
  }
  const vBar = mTime > 0 ? mDist / mTime : 0;

  let gal = 0;
  for (let i = 0; i < n; i++) {
    const standing = !seg.moving[i];
    if (standing && !v.idle) continue;
    let d = dt[i]!, speed = vm[i]!, accel = a[i]!;
    if (smooth && !standing && vBar > 0) { d = (speed * d) / vBar; speed = vBar; accel = 0; } // constant speed over the same distance
    const r = evaluateFuel(profile, {
      speedMps: standing ? 0 : speed, gradeFraction: v.terrain ? seg.grade[i]! : 0, accelMps2: standing ? 0 : accel, massKg: mass,
      airDensity: rho,
      headwindMps: head, crosswindMps: cross, yawDragK: p.yawDragK, crrFactor,
      // GPS does not establish gear engagement. Unknown coasting uses idle.
      drivetrainEngaged: undefined,
    });
    gal += ((r.fuelGalPerH ?? profile.idleFuelGalPerH) * d) / 3600;
  }
  return gal;
}

/** Gallons per run (index = run number − 1). */
export const runAll = (seg: TraceSegment, profile: TruckProfile, p: TraceParams): number[] => RUNS.map((v) => runSegment(seg, profile, v, p));

/** Fuel parts in gallons. `total` is the as-driven run; the parts add up to it. `wind` also holds air density and wet road. */
export interface TraceParts { baseline: number; terrain: number; wind: number; idle: number; speed: number; stopGo: number; total: number }

export const emptyParts = (): TraceParts => ({ baseline: 0, terrain: 0, wind: 0, idle: 0, speed: 0, stopGo: 0, total: 0 });

/** Differences of consecutive runs (PLAN Part 8.3). `total` is run 1; `baseline` is the last run. */
export function partsFromRuns(f: readonly number[]): TraceParts {
  const [r1, r2, r3, r4, r5, r6] = f as [number, number, number, number, number, number];
  return { total: r1, wind: r1 - r2, terrain: r2 - r3, idle: r3 - r4, speed: r4 - r5, stopGo: r5 - r6, baseline: r6 };
}

export function addParts(a: TraceParts, b: TraceParts): TraceParts {
  return {
    total: a.total + b.total, wind: a.wind + b.wind, terrain: a.terrain + b.terrain, idle: a.idle + b.idle,
    speed: a.speed + b.speed, stopGo: a.stopGo + b.stopGo, baseline: a.baseline + b.baseline,
  };
}
