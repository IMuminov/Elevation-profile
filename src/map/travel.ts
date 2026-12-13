// The driver's direction of travel, for the live camera (src/map/liveLayer.ts). Pure.
import { bearing } from '../util/geo';
import type { LngLat } from '../types';

export interface TravelState {
  position: { lngLat: LngLat; heading: number | null } | null;
  progress: { snapped: LngLat; offRoute: boolean; segmentIndex: number } | null;
  profile: { points: Array<{ lng: number; lat: number }> } | null;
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
