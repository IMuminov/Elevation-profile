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

/** What the live layer draws: where the truck is shown, which way it points (-1: unknown), off route, GPS accuracy (m). */
export interface VisualFix { at: LngLat; heading: number; off: boolean; accuracy: number }

/** Signed shortest turn from angle `a` to `b` (degrees, -180..180). */
export function angleDelta(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
}

/** The drawn position a share `t` (0..1) of the way from `from` to `to`: place and heading glide, the rest is `to`'s. */
export function blendFix(from: VisualFix, to: VisualFix, t: number): VisualFix {
  const k = Math.min(1, Math.max(0, t));
  if (k === 1) return to; // exactly on the fix, no rounding left over
  return {
    ...to,
    at: [from.at[0] + angleDelta(from.at[0], to.at[0]) * k, from.at[1] + (to.at[1] - from.at[1]) * k],
    heading: from.heading < 0 || to.heading < 0 ? to.heading : (from.heading + angleDelta(from.heading, to.heading) * k + 360) % 360,
  };
}

/** Same place, heading, route state and accuracy: nothing new to draw. */
export function sameFix(a: VisualFix | null, b: VisualFix): boolean {
  return !!a && a.at[0] === b.at[0] && a.at[1] === b.at[1] && a.heading === b.heading && a.off === b.off && a.accuracy === b.accuracy;
}

/** Whether the map is on screen: the Map page is showing, the chart does not cover it, and the app is in front. */
export function mapOnScreen(tab: string | undefined, graphFocus: boolean, pageVisible: boolean): boolean {
  return pageVisible && (tab === undefined || tab === 'map') && !graphFocus;
}

/** The radius on screen (px) of a circle of `accuracyM` metres at this latitude and zoom. */
export function accuracyPx(accuracyM: number, lat: number, zoom: number): number {
  return (Math.max(accuracyM, 1) * 2 ** zoom) / (78271.517 * Math.cos((lat * Math.PI) / 180));
}
