// Drone camera maths for the immersive view (pure; src/map/droneController.ts flies it). Modes after the automatic
// shots of camera drones: Orbit circles the subject, Helix circles while climbing and dropping through low angles,
// Behind / Side / Front keep station with a moving subject (they need live GPS or the simulator).
import type { LngLat } from '../types';
import { bearing } from '../util/geo';

export const DRONE_MODES = ['orbit', 'helix', 'behind', 'side', 'front'] as const;
export type DroneMode = (typeof DRONE_MODES)[number];

/** Modes that follow the driver: they need a live position and a direction of travel. */
export const needsLive = (m: DroneMode): boolean => m === 'behind' || m === 'side' || m === 'front';

const norm = (deg: number): number => ((deg % 360) + 360) % 360;

/** Shortest signed turn from a to b, in (-180, 180]. */
export function angleDelta(a: number, b: number): number {
  const d = norm(b - a);
  return d > 180 ? d - 360 : d;
}

/** The circling modes turn by 360° every `turnS` seconds; the result stays in [0, 360). */
export function advanceBearing(b: number, dtS: number, turnS: number): number {
  return norm(b + (360 * dtS) / Math.max(1, turnS));
}

/**
 * Camera bearing for a following mode, from the direction of travel: Behind looks the way you go, Side looks across
 * the road from your left (you pass left to right), Front looks back at you from ahead.
 */
export function followBearing(mode: 'behind' | 'side' | 'front', heading: number): number {
  return norm(heading + (mode === 'behind' ? 0 : mode === 'side' ? 90 : 180));
}

/** Helix tilt at `t` s: a slow swing between the two angles, starting at the lower (steeper-down) one. */
export function helixPitch(tS: number, turnS: number, range: readonly [number, number]): number {
  const [lo, hi] = range;
  const phase = (2 * Math.PI * tS) / (turnS * 1.5);
  return lo + ((hi - lo) * (1 - Math.cos(phase))) / 2;
}

/** Helix height as a zoom offset at `t` s: rises then drops, 0 at the start. */
export function helixZoomOffset(tS: number, turnS: number, swing: number): number {
  return -swing * Math.sin((2 * Math.PI * tS) / (turnS * 2.2));
}

/** How far to move toward a target in `dtS` seconds when easing with time constant `tauS` (0..1). */
export function easeFactor(dtS: number, tauS: number): number {
  if (tauS <= 0) return 1;
  return 1 - Math.exp(-Math.max(0, dtS) / tauS);
}

export function easeAngle(from: number, to: number, k: number): number {
  return norm(from + angleDelta(from, to) * k);
}

export function easeLngLat(from: LngLat, to: LngLat, k: number): LngLat {
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
}

export interface TravelState {
  position: { lngLat: LngLat; heading: number | null } | null;
  progress: { snapped: LngLat; offRoute: boolean; segmentIndex: number } | null;
  profile: { points: Array<{ lng: number; lat: number }> } | null;
}

/** Where the driver is: on the route when snapped to it, else the raw fix. */
export function travelPoint(s: TravelState): LngLat | null {
  if (s.progress && !s.progress.offRoute) return s.progress.snapped;
  return s.position?.lngLat ?? null;
}

/** Direction of travel: the GPS heading, else the route's direction where the driver is. */
export function travelHeading(s: TravelState): number | null {
  if (s.position?.heading != null) return s.position.heading;
  const pts = s.profile?.points;
  const i = s.progress?.segmentIndex;
  if (!pts || i == null || pts.length < 2) return null;
  const a = pts[Math.min(i, pts.length - 2)];
  const b = pts[Math.min(i + 1, pts.length - 1)];
  return a && b ? bearing([a.lng, a.lat], [b.lng, b.lat]) : null;
}
