import {
  OFF_ROUTE_FIXES,
  OFF_ROUTE_M,
  TRACKER_BEHIND_TOLERANCE_M,
  TRACKER_FULL_SCAN_M,
  TRACKER_PREFER_AHEAD_M,
  TRACKER_WINDOW_BACK,
  TRACKER_WINDOW_FWD,
} from '../config';
import type { GeoFix, LngLat, Profile, RouteProgress } from '../types';
import { EARTH_R, interpolate } from '../util/geo';

export interface TrackerState {
  lastIndex: number | null;
  lastDistance: number | null;
  offCount: number;
}

export function createTrackerState(): TrackerState {
  return { lastIndex: null, lastDistance: null, offCount: 0 };
}

interface Candidate {
  index: number;
  t: number;
  offset: number;
  d: number;
}

const K = (Math.PI / 180) * EARTH_R;

/** Project p onto each segment in [lo, hi); returns the best candidates (offset ≤ best + slack). */
function scan(profile: Profile, p: LngLat, lo: number, hi: number, slack: number): Candidate[] {
  const pts = profile.points;
  const kLng = K * Math.cos((p[1] * Math.PI) / 180);
  const all: Candidate[] = [];
  let best = Infinity;
  for (let i = lo; i < hi; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const ax = (a.lng - p[0]) * kLng;
    const ay = (a.lat - p[1]) * K;
    const dx = (b.lng - a.lng) * kLng;
    const dy = (b.lat - a.lat) * K;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    const offset = Math.sqrt(cx * cx + cy * cy);
    if (offset < best) best = offset;
    all.push({ index: i, t, offset, d: a.d + t * (b.d - a.d) });
  }
  return all.filter((c) => c.offset <= best + slack);
}

const CLUSTER_GAP_M = 100;

function pick(cands: Candidate[], lastDistance: number | null): Candidate {
  let best = cands[0]!;
  for (const c of cands) if (c.offset < best.offset) best = c;
  if (lastDistance == null) return best;
  // Group near-equal candidates into loci along the route (a doubled-back road gives several far-apart loci);
  // neighbouring segments of the same locus never compete with each other.
  const near = cands
    .filter((c) => c.offset <= best.offset + TRACKER_PREFER_AHEAD_M)
    .sort((x, y) => x.d - y.d);
  const reps: Candidate[] = [];
  let cluster: Candidate[] = [];
  const flush = () => {
    if (cluster.length) reps.push(cluster.reduce((m, c) => (c.offset < m.offset ? c : m)));
    cluster = [];
  };
  for (const c of near) {
    if (cluster.length && c.d - cluster[cluster.length - 1]!.d > CLUSTER_GAP_M) flush();
    cluster.push(c);
  }
  flush();
  const ahead = reps.filter((c) => c.d >= lastDistance - TRACKER_BEHIND_TOLERANCE_M);
  if (ahead.length === 0) return best;
  return ahead.reduce((m, c) => (c.d < m.d ? c : m));
}

export function updateTracker(
  profile: Profile,
  fix: GeoFix,
  st: TrackerState,
): { progress: RouteProgress; state: TrackerState } {
  const pts = profile.points;
  const n = pts.length;
  if (n < 2) throw new Error('Profile has no segments');
  const p = fix.lngLat;
  const slack = TRACKER_PREFER_AHEAD_M;

  let cand: Candidate | null = null;
  if (st.lastIndex != null) {
    const lo = Math.max(0, st.lastIndex - TRACKER_WINDOW_BACK);
    const hi = Math.min(n - 1, st.lastIndex + TRACKER_WINDOW_FWD);
    if (hi > lo) {
      const c = pick(scan(profile, p, lo, hi, slack), st.lastDistance);
      if (c.offset <= TRACKER_FULL_SCAN_M) cand = c;
    }
  }
  cand ??= pick(scan(profile, p, 0, n - 1, slack), st.lastDistance);

  const a = pts[cand.index]!;
  const b = pts[cand.index + 1]!;
  const snapped = interpolate([a.lng, a.lat], [b.lng, b.lat], cand.t);
  const overOffRoute = cand.offset > OFF_ROUTE_M;
  const offCount = overOffRoute ? st.offCount + 1 : 0;
  const progress: RouteProgress = {
    distanceAlong: cand.d,
    offsetMeters: cand.offset,
    segmentIndex: cand.index,
    offRoute: offCount >= OFF_ROUTE_FIXES,
    snapped,
  };
  // While clearly off the route keep the last good position so recovery stays monotonic.
  const state: TrackerState = overOffRoute
    ? { ...st, offCount }
    : { lastIndex: cand.index, lastDistance: cand.d, offCount };
  return { progress, state };
}

/**
 * Dead-reckon a fix's progress forward `elapsedS` seconds at `speedMps` along the route.
 * Returns the input unchanged when there is nothing sensible to extrapolate (off route, stopped, no speed).
 */
export function advanceProgress(
  profile: Profile,
  base: RouteProgress,
  speedMps: number | null,
  elapsedS: number,
): RouteProgress {
  if (base.offRoute || speedMps == null || speedMps < 0.5 || elapsedS <= 0) return base;
  const pts = profile.points;
  const total = profile.stats.totalDistance;
  const d = Math.min(total, base.distanceAlong + speedMps * elapsedS);
  if (d <= base.distanceAlong) return base;
  let i = Math.min(base.segmentIndex, pts.length - 2);
  while (i < pts.length - 2 && pts[i + 1]!.d < d) i++;
  const a = pts[i]!;
  const b = pts[i + 1]!;
  const t = b.d > a.d ? Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d))) : 0;
  return { ...base, distanceAlong: d, segmentIndex: i, snapped: interpolate([a.lng, a.lat], [b.lng, b.lat], t) };
}
