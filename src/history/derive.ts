// History is derived from the existing work model and persisted day facts, not a second trip database.
import { HISTORY } from '../config';
import { lbToKg } from '../truck/physics/units';
import { hashOf } from '../truck/simulation/simulationCache';
import type { LngLat } from '../types';
import type { Trip, WorkModel, TimeSplit } from '../work/types';
import type { HistoryTrip, HistorySegment } from './types';

export function corridorCells(points: readonly LngLat[]): string[] {
  const c = HISTORY.corridorCellDegrees;
  const cells: string[] = [];
  let prev: LngLat | undefined;
  for (const point of points) {
    const [x, y] = point;
    if (!Number.isFinite(x + y) || Math.abs(x) > 180 || Math.abs(y) > 90) continue;
    const [a, b] = prev ?? point;
    const n = Math.max(1, Math.ceil((Math.max(Math.abs(x - a), Math.abs(y - b)) * 4) / c));
    // A missing long section must not manufacture thousands of matching cells.
    for (let i = n > 200 ? n : 1; i <= n; i++) {
      const lng = i === n ? x : a + ((x - a) * i) / n,
        lat = i === n ? y : b + ((y - b) * i) / n;
      cells.push(`${Math.floor(lng / c)},${Math.floor(lat / c)}`);
    }
    prev = point;
  }
  const distinct = cells.filter((x, i) => i === 0 || x !== cells[i - 1]);
  return distinct.slice(1).map((x, i) => `${distinct[i]}>${x}`);
}

/** Directional overlap penalizes both omitted sections and a different corridor. */
export function directionalOverlap(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0;
  if (a.length === b.length && a.every((v, i) => v === b[i])) return 1;
  const positions = new Map<string, number[]>();
  b.forEach((cell, i) => {
    if (!positions.has(cell)) positions.set(cell, []);
    positions.get(cell)!.push(i);
  });
  const tails: number[] = [];
  for (const cell of a) {
    const matches = positions.get(cell);
    if (!matches) continue;
    for (let i = matches.length - 1; i >= 0; i--) {
      const pos = matches[i]!;
      let lo = 0,
        hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (tails[mid]! < pos) lo = mid + 1;
        else hi = mid;
      }
      tails[lo] = pos;
    }
  }
  return tails.length / Math.max(a.length, b.length);
}

function sumTime(trip: Trip): TimeSplit {
  const sum = (key: keyof TimeSplit) => {
    const vals = trip.phases.map((p) => p.time[key]);
    return vals.length && vals.every((x) => x !== null)
      ? vals.reduce<number>((a, b) => a + (b ?? 0), 0)
      : null;
  };
  return {
    movingS: sum('movingS'),
    stoppedS: sum('stoppedS'),
    idleS: sum('idleS'),
    offS: sum('offS'),
    unknownS: sum('unknownS'),
    unrecordedS: sum('unrecordedS'),
  };
}

export function deriveHistory(
  model: WorkModel,
  vehicleId: string,
  trailerId: string,
  cutoffTs: number,
  recorded: (id: string) => number | null = () => null,
): HistoryTrip[] {
  return model.trips.flatMap((trip) => {
    if (trip.status !== 'closed' || trip.startTs === null || trip.endTs === null || trip.endTs >= cutoffTs)
      return [];
    const startTs = trip.startTs,
      endTs = trip.endTs;
    const loaded = trip.phases.find((p) => p.kind === 'loaded');
    if (!loaded || loaded.endTs === null) return [];
    const lo = loaded.startTs,
      hi = loaded.endTs;
    const segments: HistorySegment[] = (model.track?.segments ?? []).flatMap((s) => {
      const start = Math.max(lo, s.startTs),
        end = Math.min(hi, s.endTs);
      if (end <= start || !(s.movingS > 0) || !(s.distanceM > 0) || !Number.isFinite(s.meanSpeedMps))
        return [];
      const share = (end - start) / (s.endTs - s.startTs);
      return [
        {
          tripId: trip.id,
          startTs: start,
          endTs: end,
          mode: s.mode,
          distanceM: s.distanceM * share,
          movingS: s.movingS * share,
          meanMps: s.meanSpeedMps,
          accelerationJPerKg: s.posAccelJPerKg == null ? null : s.posAccelJPerKg * share,
        },
      ];
    });
    const samples = (model.track?.samples ?? []).filter((s) => s.t0 >= lo && s.t1 <= hi && s.mv > 0);
    const lanes = corridorCells(samples.map((s) => [s.lng, s.lat]));
    const time = sumTime(trip);
    const distanceM = segments.length ? segments.reduce((a, s) => a + s.distanceM, 0) : null;
    const massKg = lbToKg(trip.weight.grossLb.v);
    const massSource = trip.weight.grossLb.est ? ('assumed' as const) : ('recorded' as const);
    const sourceRevision = hashOf([
      startTs,
      endTs,
      loaded,
      time,
      distanceM,
      massKg,
      lanes,
      segments,
      trip.terrain,
      recorded(trip.id),
    ]);
    return [
      {
        id: trip.id,
        vehicleId,
        trailerId,
        startTs,
        endTs,
        sourceRevision,
        trackRef: trip.id,
        distanceM,
        massKg,
        massSource,
        time,
        terrain: trip.terrain,
        recordedGal: recorded(trip.id),
        lanes,
        segments,
      },
    ];
  });
}
