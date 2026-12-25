import { DRIVETRAIN, TRUCK_SIM, YAW_DRAG_K } from '../config';
import { airDensityAt, SEA_LEVEL_DENSITY } from '../physics/atmosphere';
import { crrTempFactor } from '../physics/rolling';
import { availablePowerW, scaledCurve } from '../physics/engineModel';
import { evaluateFuel } from '../physics/fuelModel';
import { validateProfile, type TruckProfile } from '../physics/profile';
import { roadForces } from '../physics/roadResistance';
import { chooseGear, type Drivetrain } from '../physics/transmissionModel';
import { M_PER_MILE, mphToMps } from '../physics/units';
import { stepVehicle, type VehicleState } from '../physics/vehicleDynamics';
import type { TerrainQuality, TruckTerrain } from '../terrain/types';
import { lookaheadTarget, planSpeeds } from './speedProfile';
import type { RouteSimulation, SimOptions, SimStatus, Span } from './types';
import { segmentWeatherAir } from './weatherAir';

const RANK: Record<TerrainQuality, number> = { reliable: 0, estimated: 1, low: 2, unavailable: 3 };
const ETA_LABEL = 'Moving time only: stops, traffic and rest periods are not predicted.';
const HYPOTHETICAL = ' Speeds are hypothetical targets (no speed-limit data), not driving recommendations.';

const finite = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);

/** Grade (fraction) for segment i: mean of the node fuel grades, falling back to sustained grade. */
export function segmentGrade(t: TruckTerrain, i: number): number {
  for (const arr of [t.fuelGrade, t.sustainedGrade]) {
    const a = arr[i];
    const b = arr[i + 1];
    if (finite(a) && finite(b)) return (a + b) / 2;
    if (finite(a)) return a;
    if (finite(b)) return b;
  }
  return NaN;
}

function addSpan(spans: Span[], startM: number, endM: number): void {
  const last = spans[spans.length - 1];
  if (last && startM <= last.endM + 1e-6) last.endM = Math.max(last.endM, endM);
  else spans.push({ startM, endM });
}

function emptyResult(status: SimStatus, reason: string, o: SimOptions): RouteSimulation {
  return {
    status, reason, distance: new Float64Array(0), timeS: new Float64Array(0), fuelGal: new Float64Array(0),
    speedMps: new Float64Array(0),
    totals: { distanceM: 0, movingTimeS: 0, fuelGal: 0, mpg: null, avgSpeedMps: 0, maxOverLimitMps: 0 },
    powerLimitedSpans: [], brakingSpans: [], serviceBrakeSpans: [],
    coverage: {
      terrainUsableFraction: 0, unavailableM: 0, lowQualityM: 0, reducedFidelity: false,
      speedLimitKnownFraction: 0, hypotheticalTarget: true,
    },
    etaLabel: ETA_LABEL, targetSpeedMps: o.targetSpeedMps, initialSpeedMps: o.initialSpeedMps ?? 0,
    qualityCounts: { reliable: 0, estimated: 0, low: 0, unavailable: 0 },
  };
}

/**
 * Air density per terrain segment (model audit M2): the standard atmosphere at the segment's elevation and the given
 * sea-level temperature, scaled by the profile's own density prior (so a profile at 1.225 at sea level is unchanged).
 * A segment with no elevation takes the last known one (the profile's density before any).
 */
export function segmentDensities(t: TruckTerrain, p: TruckProfile, seaLevelTempC?: number): Float64Array {
  return segmentAir(t, p, seaLevelTempC).rho;
}

/** Per segment: the air density (above) and the cold-tyre multiplier on Crr at the temperature there (model audit M7). */
export function segmentAir(t: TruckTerrain, p: TruckProfile, seaLevelTempC: number = TRUCK_SIM.air.standardTempC): { rho: Float64Array; crr: Float64Array } {
  const n = Math.max(0, t.distance.length - 1);
  const rho = new Float64Array(n), crr = new Float64Array(n);
  const k = p.airDensity / SEA_LEVEL_DENSITY;
  let last = NaN;
  for (let i = 0; i < n; i++) {
    const a = t.elevation[i], b = t.elevation[i + 1];
    const e = finite(a) && finite(b) ? (a + b) / 2 : finite(a) ? a : finite(b) ? b : last;
    if (finite(e)) last = e;
    rho[i] = finite(e) ? k * airDensityAt(e, seaLevelTempC) : p.airDensity;
    crr[i] = crrTempFactor(seaLevelTempC - TRUCK_SIM.air.lapseCPerM * (finite(e) ? Math.max(0, e) : 0));
  }
  return { rho, crr };
}

/** Pick the gear the truck would already be in at the start (no shift transient at t = 0). */
function settledGear(dt: Drivetrain, p: TruckProfile, v: number, grade: number, mass: number, rho: number): VehicleState {
  const r = roadForces({
    massKg: mass, speedMps: v, gradeFraction: grade, crr: p.crr, cdA: p.cdA, airDensity: rho,
  });
  let gear = Math.max(...dt.gears.map((g) => g.gear));
  for (let k = 0; k < 6; k++) {
    gear = chooseGear(dt, p, { speedMps: v, requiredForceN: r?.total ?? 0, currentGear: gear, dwellS: 1e6 }).gear.gear;
  }
  return { speedMps: v, gear, shiftTimerS: 0, dwellS: DRIVETRAIN.minDwellS };
}

/**
 * Simulate the whole route on the truck terrain grid. Speed and gear are carried from step to step (never reset to
 * the target); integration sub-steps are ≤ maxDtS and are cut to land exactly on terrain nodes. Fuel is the integral
 * of the fuel rate (never an average of MPG). Kinetic-energy change between start and end is not credited.
 * Guards: per-segment step cap, total-time cap, stall detection (truck cannot move) and cancellation.
 */
export function simulateRoute(
  terrain: TruckTerrain, profile: TruckProfile, dt: Drivetrain, opts: SimOptions,
): RouteSimulation {
  const n = terrain.distance.length;
  const errs = validateProfile(profile);
  if (n < 2) return emptyResult('invalid', 'route has fewer than two terrain samples', opts);
  if (errs.length) return emptyResult('invalid', `invalid profile: ${errs[0]}`, opts);
  if (!(opts.targetSpeedMps > 0) || !Number.isFinite(opts.targetSpeedMps)) {
    return emptyResult('invalid', 'target speed must be positive', opts);
  }
  const schedule = opts.massSchedule ?? [];
  if (schedule.some((m,i) => !Number.isFinite(m.massKg + m.startM) || m.massKg <= 0 || m.startM < 0 || (i && m.startM <= schedule[i-1]!.startM))) {
    return emptyResult('invalid','invalid mass schedule',opts);
  }
  let change = 0;
  let mass = opts.massKg ?? profile.massKg;
  if (schedule[0]?.startM === 0) mass = schedule[change++]!.massKg;
  const maxDt = Math.max(0.02, Math.min(opts.maxDtS ?? TRUCK_SIM.maxDtS, 1));
  const nSeg = n - 1;
  const segLen = new Float64Array(nSeg);
  for (let i = 0; i < nSeg; i++) segLen[i] = terrain.distance[i + 1]! - terrain.distance[i]!;
  const plan = planSpeeds(segLen, terrain.distance, opts.targetSpeedMps, opts.speedLimits, opts.endSpeedMps);
  const stepM = terrain.stepM;
  const wx = opts.weather && opts.weather.spans.length ? segmentWeatherAir(terrain, profile, opts.weather, opts.seaLevelTempC) : null;
  const air = wx ?? segmentAir(terrain, profile, opts.seaLevelTempC);
  const rhoSeg = air.rho;
  const overspeed = Math.max(0, opts.descentOverspeedMps ?? mphToMps(TRUCK_SIM.descentOverspeedMph));

  const v0 = Math.max(0, opts.initialSpeedMps ?? Math.min(opts.targetSpeedMps, plan.limit[0]!, plan.cap[0]!));
  const firstGrade = segmentGrade(terrain, 0);
  let state = settledGear(dt, profile, v0, Number.isFinite(firstGrade) ? firstGrade : 0, mass, rhoSeg[0] ?? profile.airDensity);

  const distance = new Float64Array(n);
  const timeS = new Float64Array(n);
  const fuelGal = new Float64Array(n);
  const speed = new Float64Array(n);
  distance[0] = terrain.distance[0]!;
  speed[0] = v0;
  const power: Span[] = [];
  const brake: Span[] = [];
  const service: Span[] = [];
  const counts: Record<TerrainQuality, number> = { reliable: 0, estimated: 0, low: 0, unavailable: 0 };
  let unavailableM = 0;
  let lowM = 0;
  let reduced = dt.reducedFidelity;
  let maxOver = 0;
  let t = 0;
  let fuel = 0;
  let stalledS = 0;
  let status: SimStatus = 'complete';
  let reason: string | undefined;
  let reached = 0;

  outer: for (let i = 0; i < nSeg; i++) {
    if (opts.signal?.aborted) { status = 'aborted'; reason = 'cancelled'; break; }
    while (change < schedule.length && schedule[change]!.startM <= terrain.distance[i]! - terrain.distance[0]!) mass = schedule[change++]!.massKg;
    const g = segmentGrade(terrain, i);
    const qa = terrain.quality[i]!;
    const qb = terrain.quality[i + 1]!;
    const q = RANK[qa] >= RANK[qb] ? qa : qb;
    const gradeKnown = Number.isFinite(g);
    const grade = gradeKnown ? g : 0;
    counts[gradeKnown ? q : 'unavailable']++;
    if (!gradeKnown || q === 'unavailable') unavailableM += segLen[i]!;
    else if (q === 'low') lowM += segLen[i]!;
    const segStart = terrain.distance[i]! - terrain.distance[0]!;
    let remaining = segLen[i]!;
    const rho = rhoSeg[i]!, crrF = air.crr[i]!;
    const wind = wx ? { headwindMps: wx.head[i]!, crosswindMps: wx.cross[i]!, yawDragK: YAW_DRAG_K } : {};
    const lim = plan.limit[i]!;
    for (let k = 0; remaining > 1e-6; k++) {
      if (k >= TRUCK_SIM.maxStepsPerSegment || t > TRUCK_SIM.maxTotalTimeS) {
        status = 'guard'; reason = 'step or time guard hit'; break outer;
      }
      const target = lookaheadTarget(plan, i, state.speedMps, stepM);
      // the overspeed band applies at the cruise target only: not while slowing for a lower cap, never past a known limit
      const cruising = target >= Math.min(opts.targetSpeedMps, lim) - 0.05;
      const band = cruising ? Math.max(0, Math.min(overspeed, (Number.isFinite(lim) ? lim : Infinity) - target)) : 0;
      const input = (dtS: number) => ({ gradeFraction: grade, targetSpeedMps: target, dtS, massKg: mass, airDensity: rho, crrFactor: crrF, overspeedMps: band, ...wind });
      let h = Math.min(maxDt, remaining / Math.max(state.speedMps, 1));
      let res = stepVehicle(dt, profile, state, input(h));
      if (res && res.distanceM > remaining) {
        h *= remaining / res.distanceM;
        res = stepVehicle(dt, profile, state, input(h));
      }
      if (!res) { status = 'invalid'; reason = 'vehicle step rejected its input'; break outer; }
      const moved = Math.min(res.distanceM, remaining);
      const fr = evaluateFuel(profile, {
        speedMps: (state.speedMps + res.state.speedMps) / 2, gradeFraction: grade, accelMps2: res.accelMps2, massKg: mass,
        rpm: res.rpm, maxEnginePowerW: availablePowerW(res.rpm, profile.ratedPowerW, scaledCurve(profile.torqueScale)), airDensity: rho, crrFactor: crrF, ...wind,
        drivetrainEngaged: opts.drivetrainEngaged, // DT12 may coast in neutral; unknown uses idle
      });
      if (fr.fuelGalPerH === null) reduced = true;
      fuel += ((fr.fuelGalPerH ?? profile.idleFuelGalPerH) * h) / 3600;
      t += h;
      const at = segStart + (segLen[i]! - remaining);
      if (res.powerLimited) addSpan(power, at, at + moved);
      if (res.brakeN > 0 && moved > 0) addSpan(brake, at, at + moved);
      if (res.serviceBrakeRequired && moved > 0) addSpan(service, at, at + moved);
      if (res.reducedFidelity) reduced = true;
      remaining -= moved;
      state = res.state;
      if (Number.isFinite(lim)) maxOver = Math.max(maxOver, state.speedMps - lim);
      if (state.speedMps < TRUCK_SIM.stallSpeedMps && res.accelMps2 <= 1e-6) {
        stalledS += h;
        if (stalledS >= TRUCK_SIM.stallSeconds) { status = 'stalled'; reason = 'truck cannot move on this grade'; break outer; }
      } else stalledS = 0;
    }
    reached = i + 1;
    distance[reached] = terrain.distance[reached]!;
    timeS[reached] = t;
    fuelGal[reached] = fuel;
    speed[reached] = state.speedMps;
  }

  const m = reached + 1;
  const dist = distance.slice(0, m);
  const total = dist[m - 1]! - dist[0]!;
  const spanTotal = Math.max(1, total);
  return {
    status, ...(reason ? { reason } : {}),
    distance: dist, timeS: timeS.slice(0, m), fuelGal: fuelGal.slice(0, m), speedMps: speed.slice(0, m),
    totals: {
      distanceM: total, movingTimeS: timeS[reached]!, fuelGal: fuelGal[reached]!,
      mpg: fuelGal[reached]! > 0 ? total / M_PER_MILE / fuelGal[reached]! : null,
      avgSpeedMps: timeS[reached]! > 0 ? total / timeS[reached]! : 0, maxOverLimitMps: maxOver,
    },
    powerLimitedSpans: power, brakingSpans: brake, serviceBrakeSpans: service,
    coverage: {
      terrainUsableFraction: Math.max(0, 1 - unavailableM / spanTotal), unavailableM, lowQualityM: lowM,
      reducedFidelity: reduced, speedLimitKnownFraction: plan.knownFraction,
      hypotheticalTarget: plan.knownFraction === 0,
      weatherFraction: wx ? Math.min(1, wx.weatherM / Math.max(1, terrain.distance[n - 1]! - terrain.distance[0]!)) : 0,
    },
    etaLabel: plan.knownFraction === 0 ? ETA_LABEL + HYPOTHETICAL : ETA_LABEL,
    targetSpeedMps: opts.targetSpeedMps, initialSpeedMps: v0, qualityCounts: counts,
  };
}
