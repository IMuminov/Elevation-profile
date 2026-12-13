// A trip's recorded track for the map (docs/WEEKS_TRIPS_PLAN.md Part 8, "Show on map"): the raw points when the raw
// days on this device cover every minute sample of the span, else one point a minute from the day facts. Pure.
import type { TrackPoint } from '../trip/types';
import type { FactSample } from './dayFacts';

/** One point per minute sample inside [fromTs, toTs): its last fix, at its mean speed. */
export function samplePoints(samples: readonly FactSample[], fromTs: number, toTs: number): TrackPoint[] {
  return samples.filter((s) => s.t1 > fromTs && s.t0 < toTs).sort((a, b) => a.t1 - b.t1).map((s) => ({
    ts: s.t1, lng: s.lng, lat: s.lat, altM: null, speedMps: s.v, bearingDeg: null, hAccM: null, pressureHpa: null,
  }));
}

/** The raw days (first and last fix) cover every sample of the span: their points can be drawn instead. */
export function rawCovers(samples: readonly FactSample[], days: readonly { firstTs: number | null; lastTs: number | null }[], fromTs: number, toTs: number): boolean {
  const inSpan = samples.filter((s) => s.t1 > fromTs && s.t0 < toTs);
  if (!inSpan.length) return false;
  return inSpan.every((s) => days.some((d) => d.firstTs !== null && d.lastTs !== null && s.t0 >= d.firstTs && s.t1 <= d.lastTs));
}

/** The raw points of `days` inside [fromTs, toTs), in time order. */
export const rawPoints = (days: readonly { points: readonly TrackPoint[] }[], fromTs: number, toTs: number): TrackPoint[] =>
  days.flatMap((d) => d.points.filter((p) => p.ts >= fromTs && p.ts < toTs)).sort((a, b) => a.ts - b.ts);
