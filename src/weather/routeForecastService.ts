// Weather along the route, kept fresh: the places and their times are worked out again on every update (cheap), the
// forecast is asked for only when a place is new, the trip reaches past what was fetched, or WEATHER.route.refreshMs
// went by. Place names come one at a time, after the forecast. Network, names and the clock are injected for tests.
import { WEATHER } from '../config';
import { fetchJson } from '../util/http';
import type { LngLat } from '../types';
import { cellKey } from './samplePoints';
import { forecastCell, hazardsOf, hourAt, parseRouteForecast, routeForecastUrl, type ForecastHour, type ForecastSeries, type Hazard } from './routeForecast';
import { planRoute, type RouteCheckpoint, type RoutePlanInput } from './routePlan';
import { iceRisk, type IceRisk } from './blackIce';

export interface RouteWeatherRow {
  cp: RouteCheckpoint;
  /** "Des Moines, IA"; null while being looked up or not found. */
  place: string | null;
  /** The forecast for the hour the truck is there; null beyond the forecast (or before it loaded). */
  hour: ForecastHour | null;
  timezone: string | null;
  hazards: Hazard[];
  /** Black ice at that place and hour (low with no forecast). */
  ice: IceRisk;
}

export interface RouteWeatherState {
  status: 'no-route' | 'loading' | 'ready' | 'error';
  rows: RouteWeatherRow[];
  /** The truck is on this route and the times run from where it is. */
  live: boolean;
  fetchedAt: number;
  problem: string | null;
}

export interface RouteWeatherLabels { start: string | null; end: string | null }

export interface RouteWeatherService {
  get(): RouteWeatherState;
  /** The current route and trip (null: no route). Asks the forecast when due; never throws. */
  update(input: RoutePlanInput | null, labels?: RouteWeatherLabels): void;
  /** Ask for the forecast again on the next update, whatever its age. */
  invalidate(): void;
  subscribe(fn: () => void): () => void;
}

export interface RouteWeatherDeps {
  fetchJ?: typeof fetchJson;
  /** "City, ST" of a place on the route (null when not found). */
  name?(p: LngLat): Promise<string | null>;
  now?(): number;
}

const RETRY_MS = 2 * 60_000;

export function createRouteWeatherService(deps: RouteWeatherDeps = {}): RouteWeatherService {
  const now = (): number => (deps.now ?? Date.now)();
  const fetchJ = deps.fetchJ ?? fetchJson;
  let state: RouteWeatherState = { status: 'no-route', rows: [], live: false, fetchedAt: 0, problem: null };
  let series = new Map<string, ForecastSeries>();
  let coveredTo = 0;
  let failedAt = -Infinity;
  let busy = false;
  let last: { input: RoutePlanInput | null; labels: RouteWeatherLabels } = { input: null, labels: { start: null, end: null } };
  const names = new Map<string, string | null>();
  const naming: string[] = [];
  let namingBusy = false;
  const subs = new Set<() => void>();
  const emit = (): void => { for (const f of subs) f(); };

  const nameKey = (routeKey: string, cp: RouteCheckpoint): string => `${routeKey}|${Math.round(cp.alongM)}`;
  const placeOf = (input: RoutePlanInput, cp: RouteCheckpoint, labels: RouteWeatherLabels): string | null => {
    if (cp.kind === 'here') return 'Where you are';
    if (cp.kind === 'end' && labels.end) return labels.end;
    if (cp.kind === 'start' && labels.start) return labels.start;
    return names.get(nameKey(input.routeKey, cp)) ?? null;
  };

  const nameNext = (): void => {
    if (namingBusy || !deps.name) return;
    const key = naming.shift();
    if (key === undefined) return;
    const at = key.split('#')[1]!.split(',').map(Number) as LngLat;
    const k = key.split('#')[0]!;
    namingBusy = true;
    void deps.name(at).catch(() => null).then((n) => {
      names.set(k, n);
      namingBusy = false;
      rebuild();
      nameNext();
    });
  };

  function rebuild(): void {
    const { input, labels } = last;
    if (!input) { state = { status: 'no-route', rows: [], live: false, fetchedAt: state.fetchedAt, problem: null }; emit(); return; }
    const cps = planRoute(input);
    const rows = cps.map((cp): RouteWeatherRow => {
      const s = series.get(cellKey(forecastCell(cp.lngLat)));
      const hour = s ? hourAt(s, cp.arriveTs) : null;
      const ice: IceRisk = s && hour ? iceRisk(s.hours, hour) : { level: 0, why: '' };
      return { cp, place: placeOf(input, cp, labels), hour, timezone: s?.timezone ?? null, hazards: hour ? hazardsOf(hour, ice.level === 2) : [], ice };
    });
    // ask for the names not known yet (the way points, and the ends without a label)
    for (const cp of cps) {
      if (cp.kind === 'here' || (cp.kind === 'end' && labels.end) || (cp.kind === 'start' && labels.start)) continue;
      const k = nameKey(input.routeKey, cp);
      if (names.has(k) || naming.some((x) => x.startsWith(`${k}#`))) continue;
      naming.push(`${k}#${cp.lngLat[0].toFixed(4)},${cp.lngLat[1].toFixed(4)}`);
    }
    state = { ...state, rows, live: input.doneFraction !== null };
    emit();
    if (state.status === 'ready') nameNext();
  }

  const due = (cps: RouteCheckpoint[]): boolean => {
    if (!cps.length) return false;
    if (now() - state.fetchedAt >= WEATHER.route.refreshMs) return true;
    const reach = Math.min(cps[cps.length - 1]!.arriveTs, now() + WEATHER.route.maxForecastHours * 3_600_000);
    if (reach > coveredTo + WEATHER.route.hourReachMs) return true;
    return cps.some((cp) => !series.has(cellKey(forecastCell(cp.lngLat))));
  };

  async function fetchFor(cps: RouteCheckpoint[]): Promise<void> {
    busy = true;
    if (state.status !== 'ready') state = { ...state, status: 'loading', problem: null };
    rebuild();
    const cells = [...new Map(cps.map((cp) => { const c = forecastCell(cp.lngLat); return [cellKey(c), c] as const; })).values()];
    const hours = (cps[cps.length - 1]!.arriveTs - now()) / 3_600_000 + 2;
    try {
      const got = parseRouteForecast(await fetchJ<unknown>(routeForecastUrl(cells, hours), { timeoutMs: WEATHER.requestTimeoutMs }), cells);
      if (!got.size) throw new Error('unexpected answer');
      series = got;
      coveredTo = Math.max(...[...got.values()].map((s) => s.hours[s.hours.length - 1]!.ts));
      state = { ...state, status: 'ready', fetchedAt: now(), problem: null };
    } catch {
      failedAt = now();
      state = { ...state, status: series.size ? 'ready' : 'error', problem: 'The forecast along the route could not load.' };
    } finally {
      busy = false;
    }
    rebuild();
  }

  let force = false;
  return {
    get: () => state,
    update(input, labels = { start: null, end: null }) {
      if (input?.routeKey !== last.input?.routeKey) { naming.length = 0; }
      last = { input, labels };
      if (!input) { rebuild(); return; }
      const cps = planRoute(input);
      if (!busy && (force || due(cps)) && now() - failedAt >= RETRY_MS) { force = false; void fetchFor(cps); return; }
      rebuild();
    },
    invalidate() { force = true; failedAt = -Infinity; },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
