import { TRUCK_LIVE } from '../config';
import { M_PER_MILE } from '../physics/units';

/** Last valid sample, kept so the next interval can be integrated (trapezoid). */
export interface TripPrev {
  tsMs: number;
  fuelGalPerH: number;
  speedMps: number;
  /** Along-route distance (m); null after a reroute until the next sample re-baselines it. */
  distanceAlongM: number | null;
}

/** Plain JSON-safe trip state. Totals are *estimated* fuel, never measured. */
export interface TripState {
  tripId: string;
  startedAtMs: number;
  /** Timestamp of the last accepted event, used to detect and measure gaps (also across reloads). */
  lastSeenMs: number | null;
  prev: TripPrev | null;
  routeBaseM?: number;
  distanceM: number;
  /** Seconds covered by valid integrated intervals. */
  coveredS: number;
  /** Seconds not covered (GPS loss, suspension, invalid data). */
  gapS: number;
  fuelGal: number;
  reroutes: number;
  routeKey: string | null;
}

export type TripEvent =
  | {
      type: 'sample';
      tsMs: number;
      /** null = this fix had no valid estimate (rejected / grade unavailable). */
      fuelGalPerH: number | null;
      speedMps: number;
      distanceAlongM: number | null;
    }
  | { type: 'suspend'; tsMs: number }
  | { type: 'resume'; tsMs: number }
  | { type: 'reroute'; tsMs: number; routeKey: string | null }
  | { type: 'reset'; tsMs: number; tripId: string };

export function newTrip(tripId: string, startedAtMs: number): TripState {
  return {
    tripId,
    startedAtMs,
    lastSeenMs: null,
    prev: null,
    distanceM: 0,
    coveredS: 0,
    gapS: 0,
    fuelGal: 0,
    reroutes: 0,
    routeKey: null,
  };
}

const ok = (v: number): boolean => Number.isFinite(v) && v >= 0;

function addGap(t: TripState, seconds: number): TripState {
  return seconds > 0 && Number.isFinite(seconds) ? { ...t, gapS: t.gapS + seconds } : t;
}

/**
 * Pure reducer. Fuel = trapezoid of fuel *rate* over real elapsed time; MPG is never integrated.
 * Intervals are only integrated forward in time from the previous valid sample, so a replayed or duplicate
 * timestamp can never be counted twice. Gaps add no fuel and lower coverage.
 */
export function reduceTrip(t: TripState, e: TripEvent): TripState {
  const C = TRUCK_LIVE;
  if (!Number.isFinite(e.tsMs)) return t;
  switch (e.type) {
    case 'reset':
      return newTrip(e.tripId, e.tsMs);
    case 'suspend':
      // Keep lastSeenMs: the time until the next accepted sample is measured as a gap.
      return { ...t, prev: null };
    case 'resume':
      return t;
    case 'reroute':
      // Accumulated totals stay; distance baseline is re-established from the new route's progress.
      return { ...t, routeBaseM: t.distanceM, reroutes: t.reroutes + 1, routeKey: e.routeKey, prev: t.prev ? { ...t.prev, distanceAlongM: null } : null };
    case 'sample':
      return applySample(t, e, C);
  }
}

function applySample(t: TripState, e: Extract<TripEvent, { type: 'sample' }>, C: typeof TRUCK_LIVE): TripState {
  if (t.lastSeenMs !== null && e.tsMs <= t.lastSeenMs) return t; // duplicate / out of order: never double count
  const valid = e.fuelGalPerH !== null && ok(e.fuelGalPerH) && ok(e.speedMps) && e.speedMps <= C.maxSpeedMps;
  const lastSeen = t.lastSeenMs;
  // Invalid fixes change nothing: the next valid one either bridges a short span (trapezoid) or records a gap.
  if (!valid) return t;
  const cur: TripPrev = {
    tsMs: e.tsMs,
    fuelGalPerH: e.fuelGalPerH as number,
    speedMps: e.speedMps,
    distanceAlongM: e.distanceAlongM !== null && Number.isFinite(e.distanceAlongM) ? e.distanceAlongM : null,
  };
  if (!t.prev) {
    // First valid sample, or the first after a suspension/gap: nothing to integrate, the elapsed time is a gap.
    const gapS = lastSeen !== null ? (e.tsMs - lastSeen) / 1000 : 0;
    return { ...addGap(t, gapS), prev: cur, lastSeenMs: e.tsMs };
  }
  const dt = (e.tsMs - t.prev.tsMs) / 1000;
  if (dt > C.maxGapS) {
    return { ...addGap(t, dt), prev: cur, lastSeenMs: e.tsMs };
  }
  const fuel = (0.5 * (t.prev.fuelGalPerH + cur.fuelGalPerH) * dt) / 3600;
  const meanSpeed = 0.5 * (t.prev.speedMps + cur.speedMps);
  let step = meanSpeed * dt;
  if (t.prev.distanceAlongM !== null && cur.distanceAlongM !== null) {
    const delta = cur.distanceAlongM - t.prev.distanceAlongM;
    if (delta >= 0 && delta <= C.jumpFactor * Math.max(meanSpeed, 1) * dt + C.jumpSlackM) step = delta;
  }
  return {
    ...t,
    prev: cur,
    lastSeenMs: e.tsMs,
    distanceM: t.distanceM + (Number.isFinite(step) && step > 0 ? step : 0),
    coveredS: t.coveredS + dt,
    fuelGal: t.fuelGal + (Number.isFinite(fuel) && fuel > 0 ? fuel : 0),
  };
}

export interface TripSummary {
  distanceMiles: number;
  fuelGal: number;
  timeS: number;
  /** Fraction (0..1) of tracked time with valid estimates; null before any time has been tracked. */
  coverage: number | null;
  /** distance / fuel over the tracked trip; null when fuel is ~0. */
  tripMpg: number | null;
  /** True when coverage < 1, so totals are partial. */
  partial: boolean;
  reroutes: number;
}

export function summarizeTrip(t: TripState): TripSummary {
  const timeS = t.coveredS + t.gapS;
  const miles = t.distanceM / M_PER_MILE;
  const mpg = t.fuelGal >= TRUCK_LIVE.minFuelForMpgGal ? miles / t.fuelGal : null;
  const coverage = timeS > 0 ? t.coveredS / timeS : null;
  return {
    distanceMiles: miles,
    fuelGal: t.fuelGal,
    timeS,
    coverage,
    tripMpg: mpg !== null && Number.isFinite(mpg) ? mpg : null,
    partial: coverage !== null && coverage < 0.999,
    reroutes: t.reroutes,
  };
}

/** Validate a persisted trip; returns null when it is not usable. */
export function parseTrip(raw: unknown): TripState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const num = (k: string): number | null => (typeof r[k] === 'number' && ok(r[k] as number) ? (r[k] as number) : null);
  const [startedAtMs, distanceM, coveredS, gapS, fuelGal, reroutes] = ['startedAtMs', 'distanceM', 'coveredS', 'gapS', 'fuelGal', 'reroutes'].map(num);
  if (typeof r.tripId !== 'string' || r.tripId === '') return null;
  if ([startedAtMs, distanceM, coveredS, gapS, fuelGal, reroutes].some((v) => v === null || v === undefined)) return null;
  const lastSeen = typeof r.lastSeenMs === 'number' && Number.isFinite(r.lastSeenMs) ? r.lastSeenMs : null;
  return {
    tripId: r.tripId,
    startedAtMs: startedAtMs as number,
    lastSeenMs: lastSeen,
    prev: null, // after reopening, the next valid sample re-baselines and the elapsed time counts as a gap
    ...(num('routeBaseM') !== null ? { routeBaseM: num('routeBaseM')! } : {}),
    distanceM: distanceM as number,
    coveredS: coveredS as number,
    gapS: gapS as number,
    fuelGal: fuelGal as number,
    reroutes: reroutes as number,
    routeKey: typeof r.routeKey === 'string' ? r.routeKey : null,
  };
}
