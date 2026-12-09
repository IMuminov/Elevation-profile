import { DRIVETRAIN, TRUCK_SIM } from '../config';
import type { SpeedLimitSpan } from './types';

export interface SpeedPlan {
  /** Per-segment known limit (Infinity = unknown). */
  limit: Float64Array;
  /** Per-segment planned speed cap (m/s) including anticipatory deceleration towards later, lower caps. */
  cap: Float64Array;
  /** Fraction of the route length covered by a known limit. */
  knownFraction: number;
}

/**
 * Plan the speed cap for each terrain segment (spec §9: known limits beat the target; decelerate in advance).
 * Backward pass: cap[i] = min(target∧limit[i], sqrt(cap[i+1]² + 2·a·L)) with a = comfortable deceleration.
 * `segLenM[i]` is the length of segment i (between node i and i+1).
 */
export function planSpeeds(
  segLenM: Float64Array, nodeDistM: Float64Array, targetMps: number,
  limits: readonly SpeedLimitSpan[] | undefined, endSpeedMps: number | undefined,
): SpeedPlan {
  const nSeg = segLenM.length;
  const limit = new Float64Array(nSeg).fill(Infinity);
  const step = nSeg > 0 ? ((nodeDistM[nSeg] ?? 0) - (nodeDistM[0] ?? 0)) / nSeg : 1;
  for (const l of limits ?? []) {
    if (!Number.isFinite(l.startM) || !Number.isFinite(l.endM) || !(l.mps > 0) || l.endM <= l.startM) continue;
    const from = Math.max(0, Math.floor(l.startM / step) - 1);
    const to = Math.min(nSeg - 1, Math.ceil(l.endM / step) + 1);
    for (let i = from; i <= to; i++) {
      const mid = ((nodeDistM[i] ?? 0) + (nodeDistM[i + 1] ?? 0)) / 2;
      if (mid >= l.startM && mid < l.endM) limit[i] = Math.min(limit[i]!, l.mps);
    }
  }
  const cap = new Float64Array(nSeg);
  const a = TRUCK_SIM.anticipDecelMps2;
  let next = endSpeedMps !== undefined && Number.isFinite(endSpeedMps) ? Math.max(0, endSpeedMps) : Infinity;
  let known = 0;
  let total = 0;
  for (let i = nSeg - 1; i >= 0; i--) {
    const len = segLenM[i]!;
    const eff = Math.max(TRUCK_SIM.minTargetMps, Math.min(targetMps, limit[i]!));
    const reach = Number.isFinite(next) ? Math.sqrt(next * next + 2 * a * len) : Infinity;
    cap[i] = Math.max(TRUCK_SIM.minTargetMps, Math.min(eff, reach));
    next = cap[i]!;
    total += len;
    if (Number.isFinite(limit[i]!)) known += len;
  }
  return { limit, cap, knownFraction: total > 0 ? known / total : 0 };
}

/**
 * Target for segment i given the current speed: the truck lags its target by about speedTauS, so look ahead by
 * v·tau and take the lowest planned cap in between.
 */
export function lookaheadTarget(plan: SpeedPlan, i: number, speedMps: number, stepM: number): number {
  const j = Math.min(plan.cap.length - 1, i + Math.round((speedMps * DRIVETRAIN.speedTauS) / Math.max(stepM, 1)));
  let t = plan.cap[i]!;
  for (let k = i + 1; k <= j; k++) t = Math.min(t, plan.cap[k]!);
  return t;
}
