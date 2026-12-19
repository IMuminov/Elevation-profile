// The weather a load's saved fuel plan drives through (owner, 2026-12-18: "add the weather to the Today plan"). The same
// places, forecast and spans as the map's fuel forecast (src/fuel/routeWeatherFeed.ts), for the load's own route,
// leaving at the pickup time (now when that has passed). Its own one call, so the map's route forecast is untouched.
// Network injected; never throws: no forecast is still air, as before.
import { WEATHER } from '../config';
import type { Profile, Route } from '../types';
import type { SimWeather } from '../truck/simulation/weatherAir';
import type { fetchJson } from '../util/http';
import { forecastCell, hourAt, parseRouteForecast, routeForecastUrl } from '../weather/routeForecast';
import { pointOf, routeHeadings, spansOf, type WeatherPoint } from '../weather/routeAir';
import { planRoute, type RoutePlanInput } from '../weather/routePlan';
import { cellKey } from '../weather/samplePoints';

export interface LoadWeatherDeps {
  fetchJ: typeof fetchJson;
  now: number;
  /** Count the rest breaks into the times (the Weather screen's setting). */
  rests: boolean;
}

/** The plan's places and arrival times for a route leaving at `leaveAt` (null or past: now). */
export function loadPlanInput(route: Route, leaveAt: number | null, now: number, rests: boolean): RoutePlanInput {
  const pace = route.duration > 0 && route.distance > 0 ? route.distance / route.duration : (WEATHER.route.fallbackMph * 1609.344) / 3_600;
  const first = route.coordinates[0], last = route.coordinates[route.coordinates.length - 1];
  return {
    coords: route.coordinates, doneFraction: null, startTs: Math.max(leaveAt ?? now, now), paceMps: pace, rests,
    routeKey: `${route.distance.toFixed(0)}|${first?.join(',') ?? ''}|${last?.join(',') ?? ''}`,
  };
}

/** The route's weather for the truck model; null when the forecast is not reached or cannot be fetched (still air). */
export async function loadRouteWeather(route: Route, profile: Profile, leaveAt: number | null, deps: LoadWeatherDeps): Promise<SimWeather | null> {
  const cps = planRoute(loadPlanInput(route, leaveAt, deps.now, deps.rests));
  if (!cps.length) return null;
  const totalM = cps[cps.length - 1]!.alongM;
  // a trip that starts beyond the forecast has no weather to drive through
  if (cps[0]!.arriveTs - deps.now > WEATHER.route.maxForecastHours * 3_600_000) return null;
  const cells = [...new Map(cps.map((cp) => { const c = forecastCell(cp.lngLat); return [cellKey(c), c] as const; })).values()];
  const hours = (cps[cps.length - 1]!.arriveTs - deps.now) / 3_600_000 + 2;
  try {
    const series = parseRouteForecast(await deps.fetchJ<unknown>(routeForecastUrl(cells, hours), { timeoutMs: WEATHER.requestTimeoutMs }), cells);
    const points = cps.map((cp) => {
      const s = series.get(cellKey(forecastCell(cp.lngLat)));
      return pointOf(cp.alongM, s ? hourAt(s, cp.arriveTs) : null);
    }).filter((p): p is WeatherPoint => p !== null);
    const spans = spansOf(points, totalM);
    return spans.length ? { spans, headingDeg: routeHeadings(profile.points), headingStepM: WEATHER.route.headingStepM } : null;
  } catch {
    return null;
  }
}
