// The weather where the truck is now, kept fresh: asked on open, then every WEATHER.now.refreshMs while someone
// watches, and at once after a move of more than WEATHER.now.moveKm. Network and position are injected for tests.
import { WEATHER } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import { fetchJson } from '../util/http';
import { parseWeatherNow, weatherDue, weatherNowUrl, type WeatherNow } from './now';

export interface WeatherNowState {
  weather: WeatherNow | null;
  /** When it was fetched (ms); 0 before the first. */
  fetchedAt: number;
  /** Plain words when the last try failed or there is no position; null when fine. */
  problem: string | null;
  loading: boolean;
}

export interface WeatherNowService {
  get(): WeatherNowState;
  /** Fetches when due (or always with `force`). Never throws. */
  refresh(force?: boolean): Promise<void>;
  subscribe(fn: () => void): () => void;
}

export interface WeatherNowDeps {
  /** Where the truck is: the live GPS fix, else a one-off browser position; null when neither is known. */
  position(): Promise<LngLat | null>;
  fetchJ?: typeof fetchJson;
  now?(): number;
}

export function createWeatherNowService(deps: WeatherNowDeps): WeatherNowService {
  const now = (): number => (deps.now ?? Date.now)();
  const fetchJ = deps.fetchJ ?? fetchJson;
  let state: WeatherNowState = { weather: null, fetchedAt: 0, problem: null, loading: false };
  let failedAt = -Infinity;
  let asked: { at: number; lngLat: LngLat } | null = null;
  let busy: Promise<void> | null = null;
  const subs = new Set<() => void>();
  const set = (p: Partial<WeatherNowState>): void => { state = { ...state, ...p }; for (const f of subs) f(); };

  const run = async (force: boolean): Promise<void> => {
    const here = await deps.position();
    if (!here) {
      if (!state.weather) set({ problem: 'Location is off: the weather needs to know where you are.' });
      return;
    }
    if (!force && (now() - failedAt < WEATHER.now.retryMs || !weatherDue(asked, now(), here, haversine))) return;
    set({ loading: true });
    try {
      const w = parseWeatherNow(await fetchJ<unknown>(weatherNowUrl(here), { timeoutMs: WEATHER.requestTimeoutMs }));
      if (!w) throw new Error('unexpected answer');
      asked = { at: now(), lngLat: here };
      set({ weather: w, fetchedAt: asked.at, problem: null, loading: false });
    } catch {
      failedAt = now();
      set({ problem: 'The weather could not load.', loading: false });
    }
  };

  return {
    get: () => state,
    refresh(force = false) {
      busy ??= run(force).finally(() => { busy = null; });
      return busy;
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
