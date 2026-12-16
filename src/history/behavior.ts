import { HISTORY } from '../config';
import { M_PER_MILE } from '../truck/physics/units';
import { directionalOverlap } from './derive';
import type { BehaviorProfile, HistoryTrip } from './types';

export interface BehaviorContext {
  vehicleId: string;
  trailerId: string;
  cutoffTs: number;
  massKg: number;
  lanes: readonly string[];
}
const DAY_MS = 86_400_000;

function median(rows: { value: number; weight: number }[]): number | null {
  const sorted = rows
    .filter((r) => r.weight > 0 && Number.isFinite(r.value))
    .sort((a, b) => a.value - b.value);
  const total = sorted.reduce((a, r) => a + r.weight, 0);
  let cumulative = 0;
  for (const r of sorted) {
    cumulative += r.weight;
    if (cumulative >= total / 2) return r.value;
  }
  return null;
}

export function selectBehavior(history: readonly HistoryTrip[], context: BehaviorContext): BehaviorProfile {
  const unique = new Map(history.map((r) => [r.id, r]));
  const pool = [...unique.values()].filter(
    (r) =>
      r.vehicleId === context.vehicleId &&
      r.trailerId === context.trailerId &&
      r.endTs < context.cutoffTs &&
      r.endTs >= context.cutoffTs - HISTORY.windowDays * DAY_MS &&
      r.massKg !== null &&
      r.massSource !== 'unknown' &&
      Math.abs(r.massKg - context.massKg) / context.massKg <= HISTORY.massToleranceFraction &&
      (r.loadedTime?.unrecordedS == null ||
        r.loadedTime.unrecordedS <= (r.loadedTime.movingS ?? 0) * HISTORY.maxMissingFraction) &&
      (r.distanceM ?? 0) > 0 &&
      r.segments.some((s) => s.mode === 'cruise'),
  );
  const lane = pool.filter((r) => directionalOverlap(r.lanes, context.lanes) >= HISTORY.minOverlap);
  const miles = (rows: readonly HistoryTrip[]) =>
    rows.reduce((a, r) => a + (r.distanceM ?? 0), 0) / M_PER_MILE;
  const matchedMiles = miles(lane);
  const source =
    lane.length >= HISTORY.minLaneTrips && matchedMiles >= HISTORY.minLaneMiles
      ? 'lane'
      : pool.length >= HISTORY.minLaneTrips
        ? 'general'
        : 'default';
  const weighted = (rows: HistoryTrip[], value: (r: HistoryTrip) => number | null): number | null => {
    const weights = rows.map(
      (r) => (r.distanceM ?? 0) * 2 ** (-(context.cutoffTs - r.endTs) / (HISTORY.halfLifeDays * DAY_MS)),
    );
    const observations = rows.flatMap((r, i) => {
      const v = value(r);
      return v === null || !Number.isFinite(v) || v < 0 ? [] : [{ value: v, weight: weights[i]! }];
    });
    if (observations.length < HISTORY.minLaneTrips) return null;
    // Cap the share after redistribution too, even if a single trip dwarfs every other one.
    observations.sort((a, b) => b.weight - a.weight);
    let remaining = observations.reduce((n, x) => n + x.weight, 0);
    for (let i = 0; i < observations.length; i++) {
      const x = observations[i]!;
      const share = HISTORY.maxTripWeightShare / (1 - i * HISTORY.maxTripWeightShare);
      if (x.weight <= share * remaining) break;
      remaining -= x.weight;
      x.weight = -1;
    }
    const capped = observations.filter((x) => x.weight < 0);
    for (const x of capped)
      x.weight = (remaining * HISTORY.maxTripWeightShare) / (1 - capped.length * HISTORY.maxTripWeightShare);
    return median(observations);
  };
  const pace = (r: HistoryTrip) => {
    const s = r.segments.filter((x) => x.mode === 'cruise');
    const time = s.reduce((a, x) => a + x.movingS, 0);
    return time > 0 ? s.reduce((a, x) => a + x.distanceM, 0) / time : null;
  };
  const rate = (key: 'idleS' | 'stoppedS') => (r: HistoryTrip) => {
    const time = r.loadedTime ?? r.time;
    return time[key] !== null &&
      time.unrecordedS === 0 &&
      (key !== 'idleS' || time.unknownS === 0) &&
      r.distanceM
      ? time[key] / r.distanceM
      : null;
  };
  const blend = (v: (r: HistoryTrip) => number | null) => {
    if (source === 'default') return null;
    const general = weighted(pool, v),
      local = source === 'lane' ? weighted(lane, v) : null;
    if (local === null || general === null) return local ?? general;
    const share = matchedMiles / (matchedMiles + HISTORY.laneBlendMiles);
    return share * local + (1 - share) * general;
  };
  return {
    modelVersion: HISTORY.modelVersion,
    cutoffTs: context.cutoffTs,
    source,
    tripCount: source === 'lane' ? lane.length : pool.length,
    matchedMiles,
    meanMovingMps: blend(pace),
    movingMps: blend((r) =>
      r.distanceM && r.loadedTime?.movingS ? r.distanceM / r.loadedTime.movingS : null,
    ),
    stopsPerM: blend((r) =>
      r.distanceM && r.stopCount != null && r.loadedTime?.unrecordedS === 0
        ? r.stopCount / r.distanceM
        : null,
    ),
    accelerationJPerKgM: blend((r) =>
      r.distanceM && r.segments.every((s) => s.accelerationJPerKg != null)
        ? r.segments.reduce((n, s) => n + s.accelerationJPerKg!, 0) / r.distanceM
        : null,
    ),
    brakingJPerKgM: blend((r) =>
      r.distanceM && r.segments.every((s) => s.brakingJPerKg != null)
        ? r.segments.reduce((n, s) => n + s.brakingJPerKg!, 0) / r.distanceM
        : null,
    ),
    engineIdleSPerM: blend(rate('idleS')),
    stoppedSPerM: blend(rate('stoppedS')),
  };
}
