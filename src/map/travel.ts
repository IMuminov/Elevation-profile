// The driver's direction of travel and place on screen, for the live camera (src/map/liveLayer.ts). Pure.
import { bearing } from '../util/geo';
import type { LngLat } from '../types';

/** The map's padding (MapLibre's `getPadding()`; its type leaves sides optional, a missing side is 0). */
export interface Padding { top?: number; bottom?: number; left?: number; right?: number }

/**
 * How far below the visible map's centre (px) the follow camera puts the truck. The map's padding already centres the
 * camera on the part you can see (between the planner card and the bottom sheet on a phone), so the offset is a share
 * of that part's height, never of the whole map: 25 % of the whole map put the truck under the sheet on a phone.
 */
export function followOffsetY(mapHeight: number, padding: Padding, fraction: number): number {
  const visible = mapHeight - (padding.top ?? 0) - (padding.bottom ?? 0);
  return visible > 0 ? Math.round(visible * fraction) : 0;
}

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
