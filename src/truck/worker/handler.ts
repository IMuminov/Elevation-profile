import { hillForecasts } from '../../history/hills';
import { flatTerrain } from '../simulation/terrainComparison';
import { mphToMps } from '../physics/units';
import { simulateRoute } from '../simulation/routeSimulator';
import { runAll } from '../simulation/drivenTrace';
import type { ScenarioRequest, ScenarioResponse, TripModelRequest, TripModelResponse } from './protocol';

/** Pure request handler shared by the Web Worker and the main-thread fallback. */
export function handleScenarioRequest(req: ScenarioRequest): ScenarioResponse {
  try {
    const sims = req.speedsMph.map((mph) => {
      const options = { ...req.base, targetSpeedMps: mphToMps(mph) };
      const t = req.terrain;
      const sim = simulateRoute(t, req.profile, req.drivetrain, options);
      sim.hills = hillForecasts(t,sim);
      let cursor = 0;
      for (const hill of sim.hills) {
        const start = t.distance.indexOf(hill.startM,cursor), end = t.distance.indexOf(hill.endM,Math.max(0,start));
        if (start < 0 || end <= start) continue;
        cursor = end;
        const distance = t.distance.slice(start,end+1).map(d => d-hill.startM);
        const flat = flatTerrain({ ...t,distance,elevation:t.elevation.slice(start,end+1),coverage:{ ...t.coverage,totalM:hill.lengthM } });
        const speedLimits = options.speedLimits?.filter(l => l.endM > hill.startM && l.startM < hill.endM)
          .map(l => ({ ...l,startM:Math.max(0,l.startM-hill.startM),endM:Math.min(hill.lengthM,l.endM-hill.startM) }));
        const massKg = options.massSchedule?.filter(m => m.startM <= hill.startM).at(-1)?.massKg ?? options.massKg;
        const massSchedule = options.massSchedule?.filter(m => m.startM > hill.startM && m.startM < hill.endM)
          .map(m => ({ ...m,startM:m.startM-hill.startM }));
        const weather = options.weather ? { ...options.weather,offsetM:(options.weather.offsetM ?? 0)+hill.startM } : undefined;
        const baseline = simulateRoute(flat,req.profile,req.drivetrain,{ ...options,speedLimits,massKg,massSchedule,weather,
          initialSpeedMps:hill.entryMps,endSpeedMps:undefined });
        if (baseline.status === 'complete') hill.flatFuelGal = baseline.totals.fuelGal;
      }
      return sim;
    });
    return { kind: 'scenarios', version: req.version, ok: true, sims };
  } catch (e) {
    return { kind: 'scenarios', version: req.version, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function isScenarioRequest(x: unknown): x is ScenarioRequest {
  return typeof x === 'object' && x !== null && (x as { kind?: unknown }).kind === 'scenarios'
    && typeof (x as { version?: unknown }).version === 'number';
}

/** The trip model's request handler (same worker, same main-thread fallback). */
export function handleTripModelRequest(req: TripModelRequest): TripModelResponse {
  try {
    return { kind: 'trip-model', version: req.version, ok: true, runs: req.segments.map((s) => runAll(s, req.profile, req.params)) };
  } catch (e) {
    return { kind: 'trip-model', version: req.version, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function isTripModelRequest(x: unknown): x is TripModelRequest {
  return typeof x === 'object' && x !== null && (x as { kind?: unknown }).kind === 'trip-model'
    && typeof (x as { version?: unknown }).version === 'number';
}
