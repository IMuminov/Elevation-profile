import type { Waypoint } from '../types';

/** Waypoints created by a GPX import; while they are current, the router must not replace the imported route. */
let held: Waypoint[] | null = null;

export const holdGpxWaypoints = (w: Waypoint[] | null): void => {
  held = w;
};
export const isGpxHeld = (current: Waypoint[]): boolean => held !== null && current === held;
