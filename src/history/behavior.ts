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
  const sorted = rows.filter((r) => r.weight > 0 && Number.isFinite(r.value)).sort((a, b) => a.value - b.value);
  const total = sorted.reduce((a, r) => a + r.weight, 0);
  let cumulative = 0;
  for (const r of sorted) { cumulative += r.weight; if (cumulative >= total / 2) return r.value; }
  return null;
}

export function selectBehavior(history: readonly HistoryTrip[], context: BehaviorContext): BehaviorProfile {
  const unique = new Map(history.map((r) => [r.id, r]));
  const pool = [...unique.values()].filter((r) => r.vehicleId === context.vehicleId && r.trailerId === context.trailerId
    && r.endTs < context.cutoffTs && r.endTs >= context.cutoffTs - HISTORY.windowDays * DAY_MS
    && r.massKg !== null && r.massSource !== 'unknown' && Math.abs(r.massKg - context.massKg) / context.massKg <= HISTORY.massToleranceFraction
    && (r.distanceM ?? 0) > 0 && r.segments.some((s) => s.mode === 'cruise'));
  const lane = pool.filter((r) => directionalOverlap(r.lanes, context.lanes) >= HISTORY.minOverlap);
  const miles = (rows: readonly HistoryTrip[]) => rows.reduce((a, r) => a + (r.distanceM ?? 0), 0) / M_PER_MILE;
  const matchedMiles = miles(lane);
  const source = lane.length >= HISTORY.minLaneTrips && matchedMiles >= HISTORY.minLaneMiles ? 'lane'
    : pool.length >= HISTORY.minLaneTrips ? 'general' : 'default';
  const weighted = (rows: HistoryTrip[], value: (r: HistoryTrip) => number | null): number | null => {
    const weights = rows.map((r) => (r.distanceM ?? 0) * 2 ** (-(context.cutoffTs - r.endTs) / (HISTORY.halfLifeDays * DAY_MS)));
    const total = weights.reduce((a, b) => a + b, 0);
    return median(rows.flatMap((r, i) => {
      const v = value(r);
      return v === null ? [] : [{ value: v, weight: Math.min(weights[i]!, total * HISTORY.maxTripWeightShare) }];
    }));
  };
  const pace = (r: HistoryTrip) => {
    const s = r.segments.filter((x) => x.mode === 'cruise');
    const time = s.reduce((a, x) => a + x.movingS, 0);
    return time > 0 ? s.reduce((a, x) => a + x.distanceM, 0) / time : null;
  };
  const idle = (r: HistoryTrip) => r.time.idleS !== null && r.time.unrecordedS === 0 && r.time.unknownS === 0 && r.distanceM ? r.time.idleS / r.distanceM : null;
  const blend = (v: (r: HistoryTrip) => number | null) => {
    if (source === 'default') return null;
    const general = weighted(pool, v), local = source === 'lane' ? weighted(lane, v) : null;
    if (local === null || general === null) return local ?? general;
    const share = matchedMiles / (matchedMiles + HISTORY.laneBlendMiles);
    return share * local + (1 - share) * general;
  };
  return { modelVersion: HISTORY.modelVersion, cutoffTs: context.cutoffTs, source, tripCount: source === 'lane' ? lane.length : pool.length,
    matchedMiles, meanMovingMps: blend(pace), engineIdleSPerM: blend(idle) };
}
