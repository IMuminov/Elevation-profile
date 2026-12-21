// Whether the truck has stood still long enough for the screen to go dark (src/live/controller.ts). Pure.
import { PARKED_SCREEN } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';

/** Where the truck last was when it had clearly moved, and when that was. */
export interface Standing { at: LngLat | null; since: number }

/** The next state after a GPS fix: a move past `moveM` (and past the fix's own error) starts the clock again. */
export function afterFix(s: Standing, fix: { lngLat: LngLat; accuracy: number }, now: number): Standing {
  if (s.at && haversine(s.at, fix.lngLat) <= Math.max(PARKED_SCREEN.moveM, fix.accuracy)) return s;
  return { at: fix.lngLat, since: now };
}

export const isParked = (s: Standing, now: number): boolean => s.at !== null && now - s.since >= PARKED_SCREEN.afterMs;
