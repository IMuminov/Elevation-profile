import { scenarioFor } from '../history/context';
import { buildProfile } from '../profile/buildProfile';
import type { Store } from '../state/store';
import { terrainFromProfile } from '../truck/live/liveController';
import { monthSeaLevelTempC } from '../truck/physics/atmosphere';
import type { TruckProfile } from '../truck/physics/profile';
import { defaultDrivetrain } from '../truck/physics/transmissionModel';
import type { Forecast } from '../truck/ui/forecast';
import { SimulationClient } from '../truck/worker/simulationClient';
import { createRouteWorker } from '../truck/worker/createWorker';
import type { Route } from '../types';

export interface RoutePrediction {
  movingGalPerM: number;
  scenario?: ReturnType<typeof scenarioFor>;
}

/** One additional worker for alternatives. Never cancel the driver's active forecast.
 * Do not mix one terrain result with average MPG when comparing routes. */
export function compareRoutes(
  store: Store,
  forecast: Forecast,
  profile: () => TruckProfile,
  cruise: () => number,
  publish: (values: Map<Route, RoutePrediction>) => void,
) {
  let pending: AbortController | undefined;
  const client = new SimulationClient(createRouteWorker);
  let last: string | undefined;
  async function refresh() {
    const f = forecast.get(),
      s = store.get();
    const route = s.routes[s.activeRouteIndex];
    const id = f.status === 'ready' && f.reference?.complete && route ? f.forecastId : undefined;
    if (id === last) return;
    last = id;
    pending?.abort();
    client.cancel();
    const values = new Map<Route, RoutePrediction>();
    publish(values);
    if (!id || !route || !f.reference || f.reference.sim.coverage.terrainUsableFraction < 1) return;
    const signal = (pending = new AbortController()).signal;
    const current = f.reference.sim.totals;
    if (current.distanceM <= 0) return;
    values.set(route, { movingGalPerM: current.fuelGal / current.distanceM, scenario: f.scenario });
    publish(new Map(values));
    const truck = profile(),
      speed = cruise(),
      seaLevelTempC = monthSeaLevelTempC(new Date());
    for (const other of s.routes) {
      if (route === other) continue;
      try {
        const p = await buildProfile(other, { signal, smoothing: s.smoothing });
        if (signal.aborted) return;
        const scenario = scenarioFor(other.coordinates, truck.massKg, speed, f.scenario?.behavior.cutoffTs);
        const sims = await client.run({
          terrain: terrainFromProfile(p),
          profile: truck,
          drivetrain: defaultDrivetrain(),
          base: { seaLevelTempC },
          speedsMph: [scenario.reference],
        });
        if (signal.aborted) return;
        const sim = sims?.[0];
        if (sim?.status !== 'complete' || sim.coverage.terrainUsableFraction < 1 || sim.totals.distanceM <= 0)
          continue;
        values.set(other, { movingGalPerM: sim.totals.fuelGal / sim.totals.distanceM, scenario });
        publish(new Map(values));
      } catch {
        if (signal.aborted) return;
      }
    }
  }
  const run = () => void refresh().catch(() => undefined);
  const unsubscribe = forecast.subscribe(run);
  run();
  return () => {
    pending?.abort();
    client.dispose();
    unsubscribe();
  };
}
