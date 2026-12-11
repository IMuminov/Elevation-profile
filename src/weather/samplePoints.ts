// Where to ask for weather (pure): one point per ~25 km of driven track, snapped to a 0.25° grid so a request reveals
// only a cell, never the exact track (PLAN §10 privacy), and so neighbouring days share cache entries.
import { WEATHER } from '../config';
import type { Step } from '../trip/steps';
import type { LngLat } from '../types';

export const cellCentre = (lng: number, lat: number, cellDeg: number = WEATHER.cellDeg): LngLat =>
  [(Math.floor(lng / cellDeg) + 0.5) * cellDeg, (Math.floor(lat / cellDeg) + 0.5) * cellDeg];

export const cellKey = (c: LngLat): string => `${c[0].toFixed(3)},${c[1].toFixed(3)}`;

/** Distinct cell centres along the track: the first step, then one more each `spacingM` driven. */
export function samplePoints(steps: readonly Step[], spacingM: number = WEATHER.sampleSpacingM): LngLat[] {
  const out = new Map<string, LngLat>();
  let since = Infinity; // forces the first point
  for (const s of steps) {
    since += s.driveM;
    if (since >= spacingM) {
      since = 0;
      const c = cellCentre(s.lng, s.lat);
      out.set(cellKey(c), c);
    }
  }
  const last = steps[steps.length - 1];
  if (last) { const c = cellCentre(last.lng, last.lat); out.set(cellKey(c), c); } // the end of the track too
  return [...out.values()];
}
