// Pure decisions for the automatic reroute while driving (no store, no network): when to ask, and to which stops.
import { OFF_ROUTE_M, REROUTE } from '../config';
import type { GeoFix, LngLat, Profile, RouteProgress, Waypoint } from '../types';
import { haversine } from '../util/geo';

export interface RerouteGate {
  liveMode: 'off' | 'gps' | 'sim';
  progress: RouteProgress | null;
  position: GeoFix | null;
  /** last stop of the current route */
  end: LngLat | null;
  inFlight: boolean;
  now: number;
  lastAttemptAt: number | null;
  /** failed attempts in a row */
  failures: number;
}

/** Wait after the last attempt: `minGapMs`, doubled for each failure in a row, at most `maxBackoffMs`. */
export function rerouteWaitMs(failures: number): number {
  return Math.min(REROUTE.maxBackoffMs, REROUTE.minGapMs * 2 ** Math.max(0, failures));
}

/** True when an automatic reroute should be asked for now. */
export function shouldAutoReroute(g: RerouteGate): boolean {
  if (g.liveMode !== 'gps' || g.inFlight || !g.progress?.offRoute || !g.position || !g.end) return false;
  if (g.position.accuracy > REROUTE.maxAccuracyM) return false;
  if (haversine(g.position.lngLat, g.end) <= REROUTE.nearEndM) return false;
  return g.lastAttemptAt === null || g.now - g.lastAttemptAt >= rerouteWaitMs(g.failures);
}

/** A progress that counts as on the route (the last one seen before going off gives the distance already driven). */
export const onRoute = (p: RouteProgress | null): p is RouteProgress =>
  !!p && !p.offRoute && p.offsetMeters <= OFF_ROUTE_M;

/**
 * Distance along the route of each intermediate stop, in order: each is looked for only beyond the previous one, so a
 * road that doubles back does not put a later stop before an earlier one.
 */
export function stopsAlong(profile: Profile, stops: LngLat[]): number[] {
  const pts = profile.points;
  const out: number[] = [];
  let from = 0;
  for (const s of stops) {
    let best = from;
    let bestM = Infinity;
    for (let i = from; i < pts.length; i++) {
      const m = haversine(s, [pts[i]!.lng, pts[i]!.lat]);
      if (m < bestM) {
        bestM = m;
        best = i;
      }
    }
    out.push(pts[best]?.d ?? 0);
    from = best;
  }
  return out;
}

/**
 * The stops still ahead: the intermediate ones not yet passed (the last on-route position is not yet `passedMarginM` beyond
 * them) and always the last one. The first waypoint (the old start) is never kept.
 */
export function remainingStops(profile: Profile, waypoints: Waypoint[], passedAlongM: number): Waypoint[] {
  if (waypoints.length < 2) return waypoints.slice(-1);
  const vias = waypoints.slice(1, -1);
  const along = stopsAlong(profile, vias.map((w) => w.lngLat));
  const ahead = vias.filter((_, i) => along[i]! + REROUTE.passedMarginM > passedAlongM);
  return [...ahead, waypoints[waypoints.length - 1]!];
}

/** Travel heading (degrees) for the router's first location, when the fix has a trustworthy one. */
export function startHeading(fix: GeoFix, speedMps: number | null): number | undefined {
  const h = fix.heading;
  const v = speedMps ?? fix.speed;
  if (h == null || !Number.isFinite(h) || v == null || v < REROUTE.headingMinMps) return undefined;
  return ((h % 360) + 360) % 360;
}
