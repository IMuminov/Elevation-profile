import { TRUCK_OPT } from '../config';
import { mpsToMph } from '../physics/units';
import {
  bestScenario, compareScenarios, type Comparison, type FinancialInputs, type OptimizeMode, type ScenarioOutcome,
} from './financials';
import { simKey, type SimKeyParts, type SimulationCache } from './simulationCache';
import type { RouteSimulation } from './types';

export interface Scenario extends ScenarioOutcome {
  /** Target cruise speed; the achieved average is `achievedAvgMph` (they differ on grades and under limits). */
  targetMph: number;
  achievedAvgMph: number;
  mpg: number | null;
  /** True when no speed-limit data cover the route: the target is not a driving recommendation. */
  hypothetical: boolean;
  complete: boolean;
  sim: RouteSimulation;
}

/** Speeds (mph) for the slider range, clamped to sane bounds and de-duplicated. */
export function speedRange(minMph: number = TRUCK_OPT.minSpeedMph, maxMph: number = TRUCK_OPT.maxSpeedMph, step: number = TRUCK_OPT.stepMph): number[] {
  const out: number[] = [];
  if (!(step > 0) || !(maxMph >= minMph)) return out;
  for (let v = minMph; v <= maxMph + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

export function toScenario(speedMph: number, sim: RouteSimulation): Scenario {
  return {
    speedMph, targetMph: speedMph, fuelGal: sim.totals.fuelGal, timeS: sim.totals.movingTimeS,
    achievedAvgMph: mpsToMph(sim.totals.avgSpeedMps), mpg: sim.totals.mpg,
    hypothetical: sim.coverage.hypotheticalTarget, complete: sim.status === 'complete', sim,
  };
}

/** Runs the physics for the given speeds. Resolves null when superseded or cancelled. */
export type ScenarioRunner = (speedsMph: number[]) => Promise<RouteSimulation[] | null>;

export interface OptimizeRequest {
  keyBase: Omit<SimKeyParts, 'speedMph'>;
  speedsMph: readonly number[];
  cache: SimulationCache;
  run: ScenarioRunner;
}

/**
 * Same route, profile and initial/end conditions for every scenario; only the target speed differs. Cached speeds are
 * returned without running physics; only the missing ones go to `run`. Returns null if the run was superseded.
 */
export async function computeScenarios(req: OptimizeRequest): Promise<Scenario[] | null> {
  const speeds = [...new Set(req.speedsMph)].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  const sims = new Map<number, RouteSimulation>();
  const missing: number[] = [];
  for (const v of speeds) {
    const hit = req.cache.get(simKey({ ...req.keyBase, speedMph: v }));
    if (hit) sims.set(v, hit);
    else missing.push(v);
  }
  if (missing.length > 0) {
    const fresh = await req.run(missing);
    if (!fresh || fresh.length !== missing.length) return null;
    missing.forEach((v, i) => {
      const sim = fresh[i] as RouteSimulation;
      req.cache.set(simKey({ ...req.keyBase, speedMph: v }), sim);
      sims.set(v, sim);
    });
  }
  return speeds.map((v) => toScenario(v, sims.get(v) as RouteSimulation));
}

export interface Evaluation {
  reference: Scenario | null;
  /** Comparison of every scenario against the reference (null where inputs are not finite). */
  comparisons: Array<{ scenario: Scenario; comparison: Comparison | null }>;
  best: Record<OptimizeMode, Scenario | null>;
}

/**
 * Pure financial layer over already-computed physics: a new diesel price or time value only re-runs this, never the
 * simulator. Only complete scenarios are eligible as "best".
 */
export function evaluateScenarios(
  scenarios: readonly Scenario[], f: FinancialInputs, referenceMph: number = TRUCK_OPT.referenceSpeedMph,
): Evaluation {
  const reference = scenarios.find((s) => s.speedMph === referenceMph)
    ?? scenarios.reduce<Scenario | null>((b, s) => (!b || Math.abs(s.speedMph - referenceMph) < Math.abs(b.speedMph - referenceMph) ? s : b), null);
  const feasible = scenarios.filter((s) => s.complete);
  return {
    reference,
    comparisons: scenarios.map((s) => ({ scenario: s, comparison: reference ? compareScenarios(reference, s, f) : null })),
    best: {
      fuel: bestScenario(feasible, 'fuel', f), balanced: bestScenario(feasible, 'balanced', f),
      time: bestScenario(feasible, 'time', f),
    },
  };
}
