// History is derived from the existing work model and persisted day facts, not a second trip database.
import { HISTORY } from '../config';
import { lbToKg } from '../truck/physics/units';
import { hashOf } from '../truck/simulation/simulationCache';
import type { LngLat } from '../types';
import type { Trip, WorkModel, TimeSplit } from '../work/types';
import type { HistoryTrip, HistorySegment } from './types';

export function corridorCells(points: readonly LngLat[]): string[] {
  const c = HISTORY.corridorCellDegrees;
  const cells = points.map(([lng, lat]) => `${Math.floor(lng / c)},${Math.floor(lat / c)}`);
  const distinct = cells.filter((x, i) => i === 0 || x !== cells[i - 1]);
  return distinct.slice(1).map((x, i) => `${distinct[i]}>${x}`);
}

/** Directional overlap penalizes both omitted sections and a different corridor. */
export function directionalOverlap(a: readonly string[], b: readonly string[]): number {
  const aa = new Set(a), bb = new Set(b);
  if (!aa.size || !bb.size) return 0;
  let shared = 0;
  for (const k of aa) if (bb.has(k)) shared++;
  return shared / Math.max(aa.size, bb.size);
}

function sumTime(trip: Trip): TimeSplit {
  const sum = (key: keyof TimeSplit) => {
    const vals = trip.phases.map((p) => p.time[key]);
    return vals.length && vals.every((x) => x !== null) ? vals.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
  };
  return { movingS: sum('movingS'), stoppedS: sum('stoppedS'), idleS: sum('idleS'), offS: sum('offS'), unknownS: sum('unknownS'), unrecordedS: sum('unrecordedS') };
}

export function deriveHistory(model: WorkModel, vehicleId: string, trailerId: string, cutoffTs: number): HistoryTrip[] {
  return model.trips.flatMap((trip) => {
    if (trip.status !== 'closed' || trip.startTs === null || trip.endTs === null || trip.endTs >= cutoffTs) return [];
    const startTs = trip.startTs, endTs = trip.endTs;
    const loaded = trip.phases.find((p) => p.kind === 'loaded');
    if (!loaded || loaded.endTs === null) return [];
    const lo = loaded.startTs, hi = loaded.endTs;
    const segments: HistorySegment[] = (model.track?.segments ?? []).filter((s) => s.startTs >= lo && s.endTs <= hi && s.movingS > 0).map((s) => ({
      tripId: trip.id, startTs: s.startTs, endTs: s.endTs, mode: s.mode,
      distanceM: s.distanceM, movingS: s.movingS, meanMps: s.meanSpeedMps, accelerationJPerKg: s.posAccelJPerKg,
    }));
    const samples = (model.track?.samples ?? []).filter((s) => s.t0 >= lo && s.t1 <= hi && s.mv > 0);
    const lanes = corridorCells(samples.map((s) => [s.lng, s.lat]));
    const time = sumTime(trip);
    const distanceM = segments.length ? segments.reduce((a, s) => a + s.distanceM, 0) : null;
    const massKg = lbToKg(trip.weight.grossLb.v);
    const massSource = trip.weight.grossLb.est ? 'assumed' as const : 'recorded' as const;
    const sourceRevision = hashOf([startTs, endTs, loaded, time, distanceM, massKg, lanes, segments, trip.terrain, trip.fuel.parts]);
    return [{ id: trip.id, vehicleId, trailerId, startTs, endTs, sourceRevision, trackRef: trip.id,
      distanceM, massKg, massSource, time, terrain: trip.terrain,
      recordedGal: trip.fuel.parts?.total ?? null, lanes, segments }];
  });
}
