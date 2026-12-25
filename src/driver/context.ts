// The kind of road at a point: around the facility, urban, or open road. All three go by position alone, so a planned
// route splits the same way as a recording. No urban-area outlines are bundled: `isUrban` is for when they are. Pure.
import { DRIVER } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Context } from './types';

export interface ContextInput { pins: readonly LngLat[]; isUrban?: (p: LngLat) => boolean }

export function contextAt(p: LngLat, c: ContextInput): Context {
  if (c.pins.some((pin) => haversine(p, pin) <= DRIVER.facilityRadiusM)) return 'facility';
  return c.isUrban?.(p) ? 'urban' : 'open';
}

/** The metres of a route line in each context. */
export function splitRoute(coords: readonly LngLat[], c: ContextInput): Record<Context, number> {
  const out: Record<Context, number> = { facility: 0, urban: 0, open: 0 };
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]!, b = coords[i]!;
    const m = haversine(a, b), n = Math.max(1, Math.ceil(m / DRIVER.splitStepM));
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      out[contextAt([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], c)] += m / n;
    }
  }
  return out;
}
