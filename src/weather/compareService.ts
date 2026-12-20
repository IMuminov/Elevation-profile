// The weather on every route found, for comparing them side by side (src/ui/routeWeather.ts). Each route's 50-mile
// places at the hour the truck is there, leaving at the planned departure (Truck, payment and fuel) or now, with the
// rest breaks when they are on. One forecast call for all the routes (src/weather/routesForecast.ts); the places listed
// are named one at a time, politely. Network and clock injected.
import { REVERSE_GEOCODE_INTERVAL_MS, WEATHER } from '../config';
import type { Store } from '../state/store';
import type { TollStore } from '../tolls/state';
import type { LngLat } from '../types';
import type { RouteWeatherRow } from './routeForecastService';
import { routeWeatherInput } from './routePlan';
import { createRoutesForecast, type RoutesForecast } from './routesForecast';
import { bestWeather, placesToShow, summarizeWeather, type RouteWeatherSummary } from './routesCompare';

export interface RouteWeather {
  rows: RouteWeatherRow[];
  /** The places the sheet lists (start, end, where the weather changes). */
  shown: RouteWeatherRow[];
  summary: RouteWeatherSummary;
}

export interface WeatherCompareState {
  status: 'idle' | 'loading' | 'ready';
  /** By route index; empty until the first forecast. */
  routes: RouteWeather[];
  best: number | null;
  /** When the trip starts (ms). */
  leaveTs: number;
  /** Times count the rest breaks. */
  rests: boolean;
}

export interface WeatherCompare {
  get(): WeatherCompareState;
  subscribe(fn: () => void): () => void;
}

export interface WeatherCompareDeps {
  store: Store;
  tolls: Pick<TollStore, 'get' | 'subscribe'>;
  forecast?: RoutesForecast;
  /** "City, ST" of a place (null when not found). */
  name?(p: LngLat): Promise<string | null>;
  now?(): number;
  rests?(): boolean;
  /** Wait between two name lookups (ms). */
  nameGapMs?: number;
}

const placeKey = (p: LngLat): string => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;

export function createWeatherCompare(deps: WeatherCompareDeps): WeatherCompare {
  const { store, tolls } = deps;
  const forecast = deps.forecast ?? createRoutesForecast();
  const now = (): number => (deps.now ?? Date.now)();
  const rests = (): boolean => deps.rests?.() ?? true;
  let state: WeatherCompareState = { status: 'idle', routes: [], best: null, leaveTs: 0, rests: true };
  const subs = new Set<() => void>();
  const emit = (): void => { for (const f of [...subs]) f(); };
  const names = new Map<string, string | null>();
  const queue: LngLat[] = [];
  let naming = false;
  let seq = 0;
  let lastKey = '';
  let fetchedAt = -Infinity;

  const named = (rows: RouteWeatherRow[]): RouteWeatherRow[] => rows.map((r) => ({ ...r, place: names.get(placeKey(r.cp.lngLat)) ?? null }));
  const build = (raw: RouteWeatherRow[][]): void => {
    const routes = raw.map((rows): RouteWeather => {
      const all = named(rows);
      return { rows: all, shown: placesToShow(all), summary: summarizeWeather(all) };
    });
    state = { ...state, routes, best: bestWeather(routes.map((r) => r.summary)) };
  };
  let raw: RouteWeatherRow[][] = [];

  const nameNext = (): void => {
    if (naming || !deps.name) return;
    const p = queue.shift();
    if (!p) return;
    naming = true;
    void deps.name(p).catch(() => null).then((n) => {
      names.set(placeKey(p), n);
      build(raw);
      emit();
      setTimeout(() => { naming = false; nameNext(); }, deps.nameGapMs ?? REVERSE_GEOCODE_INTERVAL_MS);
    });
  };

  async function run(): Promise<void> {
    const s = store.get();
    const routes = s.routeStatus === 'ready' ? s.routes : [];
    if (!routes.length) {
      raw = [];
      lastKey = '';
      state = { ...state, status: 'idle', routes: [], best: null };
      emit();
      return;
    }
    const departure = tolls.get().settings.departure;
    const leaveTs = Math.max(departure ?? now(), now());
    const key = JSON.stringify([routes.map((r) => [r.distance, r.coordinates[0], r.coordinates.at(-1)]), departure ?? 'now', rests()]);
    if (key === lastKey && now() - fetchedAt < WEATHER.route.refreshMs) return;
    const mine = ++seq;
    if (key !== lastKey) { raw = []; state = { ...state, routes: [], best: null }; }
    lastKey = key;
    state = { ...state, status: 'loading', leaveTs, rests: rests() };
    emit();
    const inputs = routes.map((_, i) => routeWeatherInput({ routes, activeRouteIndex: i, liveMode: 'off', progress: null, profile: null }, { now: now(), leaveAt: departure, rests: rests() })!);
    const got = await forecast.rowsFor(inputs);
    if (mine !== seq) return;
    fetchedAt = now();
    raw = got;
    build(raw);
    state = { ...state, status: 'ready' };
    emit();
    // name the places that are shown, the worst of each route first
    const want = [...state.routes.map((r) => r.summary.worst?.row.cp.lngLat), ...state.routes.flatMap((r) => r.shown.map((x) => x.cp.lngLat))]
      .filter((p): p is LngLat => !!p);
    for (const p of want) if (!names.has(placeKey(p)) && !queue.some((q) => placeKey(q) === placeKey(p))) queue.push(p);
    nameNext();
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => void run().catch(() => undefined), 400);
  };
  store.subscribe(['routes', 'routeStatus'], schedule);
  let departure = tolls.get().settings.departure;
  tolls.subscribe((t) => { if (t.settings.departure !== departure) { departure = t.settings.departure; schedule(); } });
  schedule();
  return {
    get: () => state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
