// A recorded day's track, for the day list and the map (pure). Not the driving analysis (that is Part 4).
import type { Feature, FeatureCollection, LineString } from 'geojson';
import { TRIP } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import { dayKey, type DaySummary, type RecordedDay, type TrackPoint } from './types';

const MPS_PER_MPH = 0.44704;

/** Fixes good enough to draw: accuracy known and ≤ the limit, or unknown. */
export const goodFix = (p: TrackPoint): boolean => p.hAccM === null || p.hAccM <= TRIP.trackMaxHAccM;

/** The step between two fixes: its length (m), 'gap' (time gap: the line breaks) or 'jump' (faster than a truck). */
function step(a: TrackPoint, b: TrackPoint): number | 'gap' | 'jump' {
  const dt = b.ts - a.ts;
  if (dt <= 0 || dt > TRIP.trackGapMs) return 'gap';
  const d = haversine([a.lng, a.lat], [b.lng, b.lat]);
  return d / (dt / 1000) > TRIP.maxStepMps ? 'jump' : d;
}

/** Rough length of the day's track (m). A jumping fix is skipped, so the next good one is measured from before it. */
export function trackDistanceM(points: readonly TrackPoint[]): number {
  let total = 0;
  let prev: TrackPoint | null = null;
  for (const p of points) {
    if (!goodFix(p)) continue;
    const s = prev ? step(prev, p) : 'gap';
    if (s === 'jump') continue;
    if (typeof s === 'number') total += s;
    prev = p;
  }
  return total;
}

export function summarizeDay(day: RecordedDay, savedAt: number): DaySummary {
  const all = [day.points, day.motion, day.events, day.vibration].flatMap((t) => (t.length ? [t[0]!.ts, t[t.length - 1]!.ts] : []));
  return {
    key: dayKey(day.deviceId, day.date), date: day.date, deviceId: day.deviceId, source: day.source,
    points: day.points.length, motion: day.motion.length, events: day.events.length, vibration: day.vibration.length,
    distanceM: Math.round(trackDistanceM(day.points)),
    firstTs: all.length ? Math.min(...all) : null, lastTs: all.length ? Math.max(...all) : null, savedAt,
  };
}

/** The fix's speed in mph: GPS speed, else from the step to the previous fix. */
function mph(prev: TrackPoint | null, p: TrackPoint): number {
  if (p.speedMps !== null) return p.speedMps / MPS_PER_MPH;
  if (!prev) return 0;
  const d = step(prev, p);
  return typeof d === 'number' ? d / ((p.ts - prev.ts) / 1000) / MPS_PER_MPH : 0;
}

/**
 * The track as line pieces coloured by speed: consecutive fixes within the same speed bucket share a piece
 * (property `mph`: the piece's mean speed). A time gap starts a new piece; a GPS jump is left out; parked fixes stay (0 mph).
 */
export function trackFeatures(points: readonly TrackPoint[]): FeatureCollection<LineString, { mph: number }> {
  const features: Array<Feature<LineString, { mph: number }>> = [];
  let coords: LngLat[] = [];
  let speeds: number[] = [];
  let bucket = -1;
  let prev: TrackPoint | null = null;
  const flush = (): void => {
    if (coords.length >= 2) {
      const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
      features.push({ type: 'Feature', properties: { mph: Math.round(mean * 10) / 10 }, geometry: { type: 'LineString', coordinates: coords } });
    }
  };
  for (const p of points) {
    if (!goodFix(p)) continue;
    const s = prev ? step(prev, p) : 'gap';
    if (s === 'jump') continue; // a GPS jump is not drawn
    const here: LngLat = [p.lng, p.lat];
    const v = mph(prev, p);
    const b = Math.floor(v / TRIP.trackSpeedBucketMph);
    if (prev && s === 'gap') {
      flush();
      coords = [here]; speeds = [v]; bucket = b;
    } else if (b !== bucket && coords.length) {
      flush();
      coords = [coords[coords.length - 1]!, here]; speeds = [v]; bucket = b; // pieces join end to end
    } else {
      coords.push(here); speeds.push(v); bucket = b;
    }
    prev = p;
  }
  flush();
  return { type: 'FeatureCollection', features };
}

/** [west, south, east, north] of the good fixes, or null when there are none. */
export function trackBounds(points: readonly TrackPoint[]): [number, number, number, number] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of points) {
    if (!goodFix(p)) continue;
    w = Math.min(w, p.lng); e = Math.max(e, p.lng); s = Math.min(s, p.lat); n = Math.max(n, p.lat);
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}
