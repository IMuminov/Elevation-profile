import { TOLL_LANE_MIN_M, TOLL_LANE_SLACK_M, TOLL_LANE_TOL_M, TOLL_POINT_BEARING_DEG } from '../config';
import type { LngLat } from '../types';
import { bearing, haversine } from '../util/geo';
import { nearestPointOnPolyline } from '../util/polyline';
import type { Charge, Loose } from './match';
import type { Facility, LaneToll } from './types';
import { indexAt } from './zone';

const COMPASS = ['northbound', 'eastbound', 'southbound', 'westbound'];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 90) % 4]!;
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** Length (m) of the route between two vertex indices that runs along `lane.line`, in its direction. */
export function laneOverlap(coords: LngLat[], i0: number, i1: number, lane: LaneToll): number {
  let m = 0;
  for (let i = i0; i < i1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const mid: LngLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const n = nearestPointOnPolyline(lane.line, mid);
    if (n.offset > TOLL_LANE_TOL_M) continue;
    const dir = bearing(lane.line[n.index]!, lane.line[Math.min(n.index + 1, lane.line.length - 1)]!);
    if (angleDiff(bearing(a, b), dir) <= TOLL_POINT_BEARING_DEG) m += haversine(a, b);
  }
  return m;
}

/**
 * Flagged stretches the router marks as tolled only because the roadway carries a lane a truck may not use (kind 'lane'
 * facilities): "No charge", with the operator's rule. Run after charge points and zones have claimed their stretches.
 */
export function matchLanes(facilities: Facility[], coords: LngLat[], cum: Float64Array, loose: Loose[], out: Charge[]): void {
  const lanes = facilities.filter((f) => f.kind === 'lane').flatMap((f) => (f.lanes ?? []).map((lane) => ({ f, lane })));
  if (!lanes.length) return;
  for (let k = loose.length - 1; k >= 0; k--) {
    const l = loose[k]!;
    const i0 = indexAt(cum, l.from);
    const i1 = indexAt(cum, l.to);
    for (const { f, lane } of lanes) {
      const along = laneOverlap(coords, i0, i1, lane);
      if (along < TOLL_LANE_MIN_M || l.to - l.from > along + TOLL_LANE_SLACK_M) continue;
      out.push({
        kind: 'no-charge',
        facility: f,
        direction: compass(bearing(coords[i0]!, coords[i1]!)),
        from: l.from,
        to: l.to,
        quote: null,
        names: l.names,
        note: `The router marks this stretch as tolled because of the ${lane.name}; a 5-axle truck may not use that lane and pays nothing in the general lanes (“${lane.rule}”)`,
      });
      loose.splice(k, 1);
      break;
    }
  }
}
