import { mphToMps } from '../physics/units';
import { simulateRoute } from '../simulation/routeSimulator';
import type { ScenarioRequest, ScenarioResponse } from './protocol';

/** Pure request handler shared by the Web Worker and the main-thread fallback. */
export function handleScenarioRequest(req: ScenarioRequest): ScenarioResponse {
  try {
    const sims = req.speedsMph.map((mph) =>
      simulateRoute(req.terrain, req.profile, req.drivetrain, { ...req.base, targetSpeedMps: mphToMps(mph) }));
    return { kind: 'scenarios', version: req.version, ok: true, sims };
  } catch (e) {
    return { kind: 'scenarios', version: req.version, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function isScenarioRequest(x: unknown): x is ScenarioRequest {
  return typeof x === 'object' && x !== null && (x as { kind?: unknown }).kind === 'scenarios'
    && typeof (x as { version?: unknown }).version === 'number';
}
