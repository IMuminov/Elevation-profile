// The forecast along several routes at once (Compare routes' alternatives): every route's places (the same 50-mi
// places as Today → Weather), one call for all the places not already known, kept WEATHER.route.refreshMs. Places the
// active route's forecast already has (the shared service) are taken from it, not asked again. Network injected.
import { WEATHER } from '../config';
import type { LngLat } from '../types';
import { fetchJson } from '../util/http';
import type { PlacedHour } from './routeAir';
import { iceRisk, type IceRisk } from './blackIce';
import { forecastCell, hazardsOf, hourAt, parseRouteForecast, routeForecastUrl, type ForecastSeries } from './routeForecast';
import type { RouteWeatherRow, RouteWeatherService } from './routeForecastService';
import { planRoute, type RouteCheckpoint, type RoutePlanInput } from './routePlan';
import { cellKey } from './samplePoints';

export interface RoutesForecast {
  /** Each input's places with the hour the truck is there (null where unknown). Never throws: a failed call gives nulls. */
  hoursFor(inputs: readonly RoutePlanInput[]): Promise<PlacedHour[][]>;
  /** The same as weather rows (hazards and black ice worked out; no place names). Never throws. */
  rowsFor(inputs: readonly RoutePlanInput[]): Promise<RouteWeatherRow[][]>;
}

export interface RoutesForecastDeps {
  fetchJ?: typeof fetchJson;
  now?: () => number;
  /** The active route's forecast, for places it already has. */
  shared?: Pick<RouteWeatherService, 'known'>;
}

export function createRoutesForecast(deps: RoutesForecastDeps = {}): RoutesForecast {
  const fetchJ = deps.fetchJ ?? fetchJson;
  const now = deps.now ?? Date.now;
  const own = new Map<string, { series: ForecastSeries; fetchedAt: number }>();
  let failedAt = -Infinity;

  /** The newest copy of a place's forecast, here or in the shared one. */
  const newest = (cell: string): { series: ForecastSeries; fetchedAt: number } | null =>
    [own.get(cell), deps.shared?.known(cell) ?? undefined]
      .filter((x): x is { series: ForecastSeries; fetchedAt: number } => !!x)
      .sort((a, b) => b.fetchedAt - a.fetchedAt)[0] ?? null;
  const fresh = (cell: string, reachTs: number): ForecastSeries | null => {
    const got = newest(cell);
    if (!got || now() - got.fetchedAt >= WEATHER.route.refreshMs) return null;
    const last = got.series.hours[got.series.hours.length - 1];
    return last && last.ts + WEATHER.route.hourReachMs >= reachTs ? got.series : null;
  };

  /** Each input's places, after asking for the forecasts not fresh enough (one call for all). */
  async function load(inputs: readonly RoutePlanInput[]): Promise<ReturnType<typeof planRoute>[]> {
    const plans = inputs.map((i) => planRoute(i));
    const reach = Math.min(Math.max(0, ...plans.flat().map((cp) => cp.arriveTs)), now() + WEATHER.route.maxForecastHours * 3_600_000);
    const ask = new Map<string, LngLat>();
    for (const cp of plans.flat()) {
      const c = forecastCell(cp.lngLat), k = cellKey(c);
      if (!fresh(k, reach)) ask.set(k, c);
    }
    if (ask.size && now() - failedAt >= 2 * 60_000) {
      const cells = [...ask.values()];
      try {
        const got = parseRouteForecast(await fetchJ<unknown>(routeForecastUrl(cells, (reach - now()) / 3_600_000 + 2), { timeoutMs: WEATHER.requestTimeoutMs }), cells);
        for (const [k, s] of got) own.set(k, { series: s, fetchedAt: now() });
      } catch {
        failedAt = now(); // the routes are compared in still air where nothing is known
      }
    }
    return plans;
  }

  const at = (cp: RouteCheckpoint): ForecastSeries | undefined => newest(cellKey(forecastCell(cp.lngLat)))?.series;
  return {
    async hoursFor(inputs) {
      return (await load(inputs)).map((cps) => cps.map((cp) => {
        const s = at(cp);
        return { cp, hour: s ? hourAt(s, cp.arriveTs) : null };
      }));
    },
    async rowsFor(inputs) {
      return (await load(inputs)).map((cps) => cps.map((cp): RouteWeatherRow => {
        const s = at(cp);
        const hour = s ? hourAt(s, cp.arriveTs) : null;
        const ice: IceRisk = s && hour ? iceRisk(s.hours, hour) : { level: 0, why: '' };
        return { cp, place: null, hour, timezone: s?.timezone ?? null, hazards: hour ? hazardsOf(hour, ice.level === 2) : [], ice };
      }));
    },
  };
}
