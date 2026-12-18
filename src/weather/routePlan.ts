// Where and when along the route (pure): the route cut into places every WEATHER.route.spacingM (anchored at the
// route's start, so the places stay put while the truck drives), plus where the truck is now and the end, each with the
// time the truck gets there: the router's average pace, and, when asked, the US hours-of-service rest breaks.
import { M_PER_MI } from '../util/units';
import { WEATHER } from '../config';
import { bearing, haversine } from '../util/geo';
import type { AppState } from '../state/store';
import type { LngLat } from '../types';

export type CheckpointKind = 'here' | 'start' | 'way' | 'end';

export interface RouteCheckpoint {
  kind: CheckpointKind;
  /** Metres along the route (the route's own coordinates). */
  alongM: number;
  lngLat: LngLat;
  /** Metres still to drive from where the trip starts now (the truck, or the route's start). */
  aheadM: number;
  /** When the truck gets there (ms). */
  arriveTs: number;
}

/** Everything a plan needs, read off the app's state (see `routeWeatherInput`). */
export interface RoutePlanInput {
  coords: readonly LngLat[];
  /** 0..1 of the route already driven (the live tracker); null = the trip starts at the route's start. */
  doneFraction: number | null;
  /** When the trip starts from `doneFraction` (now while driving, else when leaving). */
  startTs: number;
  /** Driving pace (m/s). */
  paceMps: number;
  /** Count the 30-min and 10-h breaks into the times. */
  rests: boolean;
  /** Changes when the route does (a new route forgets the old places' names). */
  routeKey: string;
}

/** Running distance (m) at each coordinate. */
export function cumulative(coords: readonly LngLat[]): number[] {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1]! + haversine(coords[i - 1]!, coords[i]!));
  return out;
}

/** The place `d` metres along the route (interpolated between its coordinates). */
export function pointAlong(coords: readonly LngLat[], cum: readonly number[], d: number): LngLat {
  if (!coords.length) return [0, 0];
  let lo = 0, hi = cum.length - 1;
  if (d <= 0) return coords[0]!;
  if (d >= cum[hi]!) return coords[hi]!;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid]! <= d) lo = mid; else hi = mid; }
  const span = cum[hi]! - cum[lo]!, t = span > 0 ? (d - cum[lo]!) / span : 0;
  const a = coords[lo]!, b = coords[hi]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * The distances to forecast: `fromM`, every multiple of `spacingM` after it (none closer than a third of the spacing to
 * `fromM` or the end), and `totalM`. Too many: every k-th multiple, so at most `maxPoints` in all.
 */
export function checkpointDistances(totalM: number, fromM: number, spacingM: number = WEATHER.route.spacingM, maxPoints: number = WEATHER.route.maxPoints): number[] {
  const from = Math.min(Math.max(fromM, 0), totalM);
  const gap = spacingM / 3;
  const way: number[] = [];
  for (let d = Math.ceil((from + gap) / spacingM) * spacingM; d < totalM - gap; d += spacingM) way.push(d);
  const room = Math.max(maxPoints - 2, 0);
  const k = room > 0 ? Math.ceil(way.length / room) : Infinity;
  // keep the multiples of k × spacing, so the thinned places do not move as the truck goes either
  const kept = k <= 1 ? way : way.filter((d) => Math.round(d / spacingM) % k === 0);
  return totalM - from < 1 ? [from] : [from, ...kept, totalM];
}

/** Wall-clock seconds for `driveS` seconds of driving with the breaks: 30 min after each 8 h, 10 h after each 11 h. */
export function withRests(driveS: number): number {
  const r = WEATHER.route;
  if (driveS <= 0) return Math.max(driveS, 0);
  const shifts = Math.ceil(driveS / r.restAfterS) - 1; // full 11-hour shifts before the one the arrival is in
  const last = driveS - shifts * r.restAfterS;
  const breaks = shifts + (last > r.breakAfterS ? 1 : 0);
  return driveS + shifts * r.restS + breaks * r.breakS;
}

/** Where the trip starts now (m along the route's own coordinates) and the route's length; null with no usable route. */
function fromAndTotal(p: RoutePlanInput, cum: readonly number[]): { fromM: number; total: number } | null {
  const total = cum[cum.length - 1] ?? 0;
  if (p.coords.length < 2 || !(p.paceMps > 0) || total <= 0) return null;
  return { fromM: p.doneFraction !== null ? Math.min(Math.max(p.doneFraction, 0), 1) * total : 0, total };
}

/** When the truck gets to `alongM` (m along the route), with the same pace and breaks as the checkpoints. */
export function arrivalAt(p: RoutePlanInput, alongM: number): number | null {
  const f = fromAndTotal(p, cumulative(p.coords));
  if (!f) return null;
  const driveS = Math.max(alongM - f.fromM, 0) / p.paceMps;
  return p.startTs + 1000 * (p.rests ? withRests(driveS) : driveS);
}

/** The route's own bearing where the trip starts now (degrees), over ±300 m; null with no usable route. */
export function headingAlong(p: RoutePlanInput): number | null {
  const cum = cumulative(p.coords);
  const f = fromAndTotal(p, cum);
  if (!f) return null;
  const a = pointAlong(p.coords, cum, Math.max(f.fromM - 300, 0)), b = pointAlong(p.coords, cum, Math.min(f.fromM + 300, f.total));
  return haversine(a, b) < 50 ? null : bearing(a, b);
}

/** The checkpoints along the route with their arrival times. Empty with no usable route. */
export function planRoute(p: RoutePlanInput): RouteCheckpoint[] {
  if (p.coords.length < 2 || !(p.paceMps > 0)) return [];
  const cum = cumulative(p.coords);
  const total = cum[cum.length - 1]!;
  if (total <= 0) return [];
  const live = p.doneFraction !== null;
  const fromM = live ? Math.min(Math.max(p.doneFraction ?? 0, 0), 1) * total : 0;
  const ds = checkpointDistances(total, fromM);
  return ds.map((d, i) => {
    const aheadM = d - fromM;
    const driveS = aheadM / p.paceMps;
    const kind: CheckpointKind = i === 0 ? (live ? 'here' : 'start') : i === ds.length - 1 ? 'end' : 'way';
    return { kind, alongM: d, lngLat: pointAlong(p.coords, cum, d), aheadM, arriveTs: p.startTs + 1000 * (p.rests ? withRests(driveS) : driveS) };
  });
}

/** The route on the map, where the truck is on it (while driving), and its pace, from the app's state; null with no route. */
export function routeWeatherInput(
  s: Pick<AppState, 'routes' | 'activeRouteIndex' | 'liveMode' | 'progress' | 'profile'>,
  o: { now: number; leaveAt: number | null; rests: boolean },
): RoutePlanInput | null {
  const r = s.routes[s.activeRouteIndex] ?? s.routes[0];
  if (!r || r.coordinates.length < 2) return null;
  const total = s.profile?.stats.totalDistance ?? 0;
  // a short detour still counts as driving the route; far from it (the route planned ahead) it does not
  const driving = s.liveMode !== 'off' && s.progress !== null && total > 0 && s.progress.offsetMeters <= WEATHER.route.offRouteM;
  const pace = r.duration > 0 && r.distance > 0 ? r.distance / r.duration : (WEATHER.route.fallbackMph * M_PER_MI) / 3_600;
  const first = r.coordinates[0]!, last = r.coordinates[r.coordinates.length - 1]!;
  return {
    coords: r.coordinates,
    doneFraction: driving && s.progress ? Math.min(s.progress.distanceAlong / total, 1) : null,
    startTs: driving ? o.now : Math.max(o.leaveAt ?? o.now, o.now),
    paceMps: pace,
    rests: o.rests,
    routeKey: `${r.distance.toFixed(0)}|${first.join(',')}|${last.join(',')}`,
  };
}
