// The live-load card on the Today page: progress along the route while the tracker runs, else the pickup and delivery times.
import type { Load } from '../loads/api';
import { routeTitle, timesLine } from '../loads/format';
import { isLive } from '../loads/live';
import { stopInstant } from '../loads/time';

const MI = 1609.344;

export interface LiveCardModel {
  load: Load;
  /** 'live' now; 'next' the next pickup. */
  state: 'live' | 'next';
  title: string;
  /** 0…1 while the tracker follows this load's route, else null (no meter). */
  fraction: number | null;
  line: string;
}

/** The live load, else the next one to pick up; null when there is neither. */
export function pickCardLoad(loads: readonly Load[], now: number): { load: Load; state: 'live' | 'next' } | null {
  const live = loads.find((l) => isLive(l, now));
  if (live) return { load: live, state: 'live' };
  let best: { load: Load; at: number } | null = null;
  for (const l of loads) {
    const at = stopInstant(l.pickup, 'start');
    if (at !== null && at > now && (!best || at < best.at)) best = { load: l, at };
  }
  return best ? { load: best.load, state: 'next' } : null;
}

/** `track` is the tracker's distance along the load's route and the route's length (meters), or null when it is not following it. */
export function liveCardModel(loads: readonly Load[], now: number, track: { alongM: number; totalM: number } | null): LiveCardModel | null {
  const pick = pickCardLoad(loads, now);
  if (!pick) return null;
  const { load, state } = pick;
  const base = { load, state, title: routeTitle(load) };
  if (state === 'live' && track && track.totalM > 0) {
    const along = Math.min(Math.max(track.alongM, 0), track.totalM);
    const left = Math.round((track.totalM - along) / MI);
    return { ...base, fraction: along / track.totalM, line: `${Math.round(along / MI)} of ${Math.round(track.totalM / MI)} mi · ${left} mi to go` };
  }
  return { ...base, fraction: null, line: timesLine(load) };
}
