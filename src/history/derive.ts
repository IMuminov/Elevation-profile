// History is derived from the existing work model and persisted day facts, not a second trip database.
import type { FactSample } from '../work/dayFacts';
import { bearing, haversine } from '../util/geo';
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
    for (let i = n > 1000 ? n : 1; i <= n; i++) {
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

// Existing driving modes already stop at recorded stops and large holes. Never draw
// a corridor across a hole or combine opposite approaches into one driving segment.
export function motionRuns(samples: readonly FactSample[]) {
  const runs: { start: number; end: number; points: LngLat[] }[] = [];
  let heading: number | undefined;
  for (const s of samples) {
    if (!(s.mv > 0) || s.t1 <= s.t0) continue;
    const point: LngLat = [s.lng, s.lat];
    const run = runs.at(-1);
    if (!run || run.end !== s.t0) {
      runs.push({ start: s.t0, end: s.t1, points: [point] });
      heading = undefined;
      continue;
    }
    const previous = run.points.at(-1)!;
    if (haversine(previous, point) >= 50) {
      const next = bearing(previous, point);
      const turn = heading != null && Math.abs(((next - heading + 540) % 360) - 180) >= 90;
      heading = next;
      if (turn) {
        runs.push({ start: s.t0, end: s.t1, points: [previous, point] });
        continue;
      }
    }
    run.points.push(point);
    run.end = s.t1;
  }
  return runs;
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
    const samples = (model.track?.samples ?? []).filter((s) => s.t0 >= lo && s.t1 <= hi && s.mv > 0);
    const runs = motionRuns(samples);
    const lanes = runs.flatMap((run) => corridorCells(run.points));
    let runIndex = 0;
    const segments: HistorySegment[] = (model.track?.segments ?? []).flatMap((s) => {
      const start = Math.max(lo, s.startTs),
        end = Math.min(hi, s.endTs);
      if (end <= start || !(s.movingS > 0) || !(s.distanceM > 0) || !Number.isFinite(s.meanSpeedMps))
        return [];
      while (runIndex < runs.length && runs[runIndex]!.end <= start) runIndex++;
      const parts: HistorySegment[] = [];
      for (let i = runIndex; i < runs.length && runs[i]!.start < end; i++) {
        const run = runs[i]!;
        const startTs = Math.max(start, run.start),
          endTs = Math.min(end, run.end);
        if (endTs <= startTs) continue;
        const share = (endTs - startTs) / (s.endTs - s.startTs);
        parts.push({
          tripId: trip.id,
          startTs,
          endTs,
          mode: s.mode,
          distanceM: s.distanceM * share,
          movingS: s.movingS * share,
          meanMps: s.meanSpeedMps,
          accelerationJPerKg: s.posAccelJPerKg == null ? null : s.posAccelJPerKg * share,
        });
      }
      return parts;
    });
    const time = sumTime(trip);
    const distanceM = segments.length ? segments.reduce((a, s) => a + s.distanceM, 0) : null;
    const massKg = lbToKg(trip.weight.grossLb.v);
    const massSource = trip.weight.grossLb.est ? ('assumed' as const) : ('recorded' as const);
    let along = 0,
      cursor = 0;
    for (const segment of segments) {
      segment.startM = along;
      along += segment.distanceM;
      segment.endM = along;
      segment.massKg = massKg;
      segment.massSource = massSource;
      while (cursor < samples.length && samples[cursor]!.t1 <= segment.startTs) cursor++;
      let end = cursor;
      while (end < samples.length && samples[end]!.t0 < segment.endTs) end++;
      const local = samples.slice(cursor, end);
      segment.corridor = corridorCells(local.map((s) => [s.lng, s.lat]))[0] ?? null;
      let braking = 0,
        observed = false;
      for (let j = 1; j < local.length; j++) {
        const a = local[j - 1]!,
          b = local[j]!;
        if (
          a.t1 !== b.t0 ||
          a.t0 >= a.t1 ||
          b.t0 >= b.t1 ||
          a.mv < a.dt ||
          b.mv < b.dt ||
          !Number.isFinite(a.v + b.v) ||
          a.v < 0 ||
          b.v < 0 ||
          Math.max(a.v, b.v) > HISTORY.maxObservedMps
        )
          continue;
        braking += Math.max(0, (a.v * a.v - b.v * b.v) / 2);
        observed = true;
      }
      segment.brakingJPerKg = observed ? braking : null;
    }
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
        phases: trip.phases,
        quality: trip.notes.map((n) => n.text),
        weather: trip.weather,
        stopCount: trip.stops.filter((s) => s.startTs >= lo && s.endTs <= hi).length,
        terrain: trip.terrain,
        recordedGal: recorded(trip.id),
        lanes,
        segments,
      },
    ];
  });
}
