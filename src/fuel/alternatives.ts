import { WEATHER } from '../config';
import { scenarioFor } from '../history/context';
import { buildProfile } from '../profile/buildProfile';
import type { Store } from '../state/store';
import { terrainFromProfile } from '../truck/live/liveController';
import { monthSeaLevelTempC } from '../truck/physics/atmosphere';
import type { TruckProfile } from '../truck/physics/profile';
import { defaultDrivetrain } from '../truck/physics/transmissionModel';
import type { SimWeather } from '../truck/simulation/weatherAir';
import type { Forecast } from '../truck/ui/forecast';
import { SimulationClient } from '../truck/worker/simulationClient';
import { createRouteWorker } from '../truck/worker/createWorker';
import type { LeaveSource } from '../tolls/leave';
import type { Profile, Route } from '../types';
import { pointOf, routeHeadings, spansOf, type PlacedHour, type WeatherPoint } from '../weather/routeAir';
import { routeWeatherInput, type RoutePlanInput } from '../weather/routePlan';
import type { RoutesForecast } from '../weather/routesForecast';
import { restsOn } from '../weather/sharedRouteWeather';

export interface RoutePrediction {
  movingGalPerM: number;
  scenario?: ReturnType<typeof scenarioFor>;
}

/** An alternative's weather (pure): its places' forecast as spans, with its own road headings; null with none known. */
export function alternativeWeather(rows: readonly PlacedHour[], profile: Pick<Profile, 'points'>): SimWeather | null {
  const points = rows.map((r) => pointOf(r.cp.alongM, r.hour)).filter((p): p is WeatherPoint => p !== null);
  const spans = spansOf(points, rows[rows.length - 1]?.cp.alongM ?? 0);
  return spans.length ? { spans, headingDeg: routeHeadings(profile.points), headingStepM: WEATHER.route.headingStepM } : null;
}

/** An alternative's places and times: from its start (an alternative is not being driven), leaving at the leave time. */
function inputOf(route: Route, now: number, leaveAt: number | null): RoutePlanInput | null {
  return routeWeatherInput({ routes: [route], activeRouteIndex: 0, liveMode: 'off', progress: null, profile: null }, { now, leaveAt, rests: restsOn() });
}

/** One additional worker for alternatives. Never cancel the driver's active forecast.
 * Do not mix one terrain result with average MPG when comparing routes. Each alternative runs with its own route's
 * weather when the active route's forecast has weather (the same footing): one forecast call for all of them. */
export function compareRoutes(
  store: Store,
  forecast: Forecast,
  profile: () => TruckProfile,
  cruise: () => number,
  publish: (values: Map<Route, RoutePrediction>) => void,
  weather?: RoutesForecast,
  leave?: LeaveSource,
) {
  let pending: AbortController | undefined;
  const client = new SimulationClient(createRouteWorker);
  let last: string | undefined;
  let lastValues = new Map<Route, RoutePrediction>();
  async function refresh() {
    const f = forecast.get(),
      s = store.get();
    const route = s.routes[s.activeRouteIndex];
    const id = f.status === 'ready' && f.reference?.complete && route ? f.forecastId : undefined;
    const key = id === undefined ? undefined : `${id}#${f.weatherKey ?? ''}#${leave?.get() ?? 'now'}`;
    if (key === last) return;
    // only the weather changed: keep the figures on screen until the new ones come
    const sameRoutes = last !== undefined && id !== undefined && last.startsWith(`${id}#`);
    last = key;
    pending?.abort();
    client.cancel();
    const values = sameRoutes ? new Map(lastValues) : new Map<Route, RoutePrediction>();
    const show = (v: Map<Route, RoutePrediction>) => { lastValues = v; publish(v); };
    show(values);
    if (!id || !route || !f.reference || f.reference.sim.coverage.terrainUsableFraction < 1) return;
    const signal = (pending = new AbortController()).signal;
    const current = f.reference.sim.totals;
    if (current.distanceM <= 0) return;
    values.set(route, { movingGalPerM: current.fuelGal / current.distanceM, scenario: f.scenario });
    show(new Map(values));
    const truck = profile(),
      speed = cruise(),
      seaLevelTempC = monthSeaLevelTempC(new Date());
    const others = s.routes.filter((r) => r !== route);
    // the alternatives' weather, only when the active route ran with weather (never one with and one without)
    const inputs = others.map((r) => inputOf(r, Date.now(), leave?.get() ?? null));
    const hours = weather && f.weatherKey && others.length
      ? await weather.hoursFor(inputs.filter((x): x is RoutePlanInput => x !== null)).catch(() => null)
      : null;
    if (signal.aborted) return;
    let h = 0;
    const rowsOf = inputs.map((x) => (x && hours ? hours[h++] ?? [] : []));
    for (const [i, other] of others.entries()) {
      try {
        const p = await buildProfile(other, { signal, smoothing: s.smoothing });
        if (signal.aborted) return;
        const scenario = scenarioFor(other.coordinates, truck.massKg, speed, f.scenario?.behavior.cutoffTs);
        const wx = alternativeWeather(rowsOf[i]!, p);
        const sims = await client.run({
          terrain: terrainFromProfile(p),
          profile: truck,
          drivetrain: defaultDrivetrain(),
          base: wx ? { seaLevelTempC, weather: wx } : { seaLevelTempC },
          speedsMph: [scenario.reference],
        });
        if (signal.aborted) return;
        const sim = sims?.[0];
        if (sim?.status !== 'complete' || sim.coverage.terrainUsableFraction < 1 || sim.totals.distanceM <= 0)
          continue;
        values.set(other, { movingGalPerM: sim.totals.fuelGal / sim.totals.distanceM, scenario });
        show(new Map(values));
      } catch {
        if (signal.aborted) return;
      }
    }
  }
  const run = () => void refresh().catch(() => undefined);
  const unsubscribe = forecast.subscribe(run);
  const offLeave = leave?.subscribe(run);
  run();
  return () => {
    pending?.abort();
    client.dispose();
    unsubscribe();
    offLeave?.();
  };
}
