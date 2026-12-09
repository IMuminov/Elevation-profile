import type { RouteSimulation } from './types';

export interface SimPoint {
  /** Distance from the route start (m), clamped to the simulated range. */
  distanceM: number;
  timeS: number;
  fuelGal: number;
  speedMps: number;
  /** True when the requested distance was beyond the simulated range (values are those at the last node). */
  clamped: boolean;
}

/** Cumulative values at `distanceM` from the route start, linearly interpolated inside the segment. */
export function simAt(sim: RouteSimulation, distanceM: number): SimPoint | null {
  const n = sim.distance.length;
  if (n === 0 || !Number.isFinite(distanceM)) return null;
  const d0 = sim.distance[0]!;
  const target = Math.max(0, distanceM) + d0;
  const last = sim.distance[n - 1]!;
  const clamped = target > last;
  const d = Math.min(target, last);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (sim.distance[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const span = sim.distance[hi]! - sim.distance[lo]!;
  const f = n === 1 || span <= 0 ? 0 : Math.min(1, Math.max(0, (d - sim.distance[lo]!) / span));
  const mix = (a: Float64Array): number => a[lo]! + f * (a[hi]! - a[lo]!);
  return {
    distanceM: d - d0, timeS: mix(sim.timeS), fuelGal: mix(sim.fuelGal), speedMps: mix(sim.speedMps), clamped,
  };
}
