import { DEFAULT_EXAGGERATION, DEFAULT_TINT_OPACITY } from '../config';
import type { Lookahead } from '../live/lookahead';
import type { GeoFix, LngLat, Profile, Route, RouteProgress, Waypoint } from '../types';

export type { LngLat };

export interface WaypointSlots {
  start: Waypoint | null;
  via: Array<Waypoint | null>;
  end: Waypoint | null;
}

export interface PickTarget {
  role: 'start' | 'via' | 'end';
  index: number;
}

export interface AppState {
  units: 'imperial' | 'metric';
  routingProvider: 'osrm' | 'ors-hgv';
  orsApiKey: string | null;
  terrain: { enabled3d: boolean; exaggeration: number; tintOpacity: number; hillshade: boolean };
  slots: WaypointSlots;
  pickTarget: PickTarget | null;
  waypoints: Waypoint[];
  routeStatus: 'idle' | 'loading' | 'ready' | 'error';
  routes: Route[];
  activeRouteIndex: number;
  profileStatus: 'idle' | 'loading' | 'ready' | 'error';
  profile: Profile | null;
  profileProgress: number;
  hoverDistance: number | null;
  position: GeoFix | null;
  progress: RouteProgress | null;
  lookahead: Lookahead | null;
  lastFixAt: number | null;
  speedMps: number | null;
  alertsEnabled: boolean;
  liveMode: 'off' | 'gps' | 'sim';
  followMode: boolean;
  lookaheadMeters: number;
}

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe<K extends keyof AppState>(keys: K[], fn: (s: AppState) => void): () => void;
}

export const SETTINGS_KEY = 'ep:settings:v1';
const PERSISTED_KEYS = [
  'units',
  'routingProvider',
  'orsApiKey',
  'terrain',
  'lookaheadMeters',
  'alertsEnabled',
] as const;
export type PersistedSettings = Pick<AppState, (typeof PERSISTED_KEYS)[number]>;

export function defaultState(): AppState {
  return {
    units: 'imperial',
    routingProvider: 'osrm',
    orsApiKey: null,
    terrain: {
      enabled3d: true,
      exaggeration: DEFAULT_EXAGGERATION,
      tintOpacity: DEFAULT_TINT_OPACITY,
      hillshade: true,
    },
    slots: { start: null, via: [], end: null },
    pickTarget: null,
    waypoints: [],
    routeStatus: 'idle',
    routes: [],
    activeRouteIndex: 0,
    profileStatus: 'idle',
    profile: null,
    profileProgress: 0,
    hoverDistance: null,
    position: null,
    progress: null,
    lookahead: null,
    lastFixAt: null,
    speedMps: null,
    alertsEnabled: false,
    liveMode: 'off',
    followMode: false,
    lookaheadMeters: 16093,
  };
}

export function createStore(initial: AppState): Store {
  let state = initial;
  const subs = new Set<{ keys: ReadonlySet<keyof AppState>; fn: (s: AppState) => void }>();
  return {
    get: () => state,
    set(patch) {
      const changed = new Set<keyof AppState>();
      for (const k of Object.keys(patch) as (keyof AppState)[]) {
        if (state[k] !== patch[k]) changed.add(k);
      }
      if (changed.size === 0) return;
      state = { ...state, ...patch };
      for (const sub of [...subs]) {
        for (const k of sub.keys) {
          if (changed.has(k)) {
            sub.fn(state);
            break;
          }
        }
      }
    },
    subscribe(keys, fn) {
      const sub = { keys: new Set<keyof AppState>(keys), fn };
      subs.add(sub);
      return () => {
        subs.delete(sub);
      };
    },
  };
}

export function loadSettings(): Partial<PersistedSettings> {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const src = parsed as Record<string, unknown>;
    const out: Partial<PersistedSettings> = {};
    if (src.units === 'imperial' || src.units === 'metric') out.units = src.units;
    if (src.routingProvider === 'osrm' || src.routingProvider === 'ors-hgv') {
      out.routingProvider = src.routingProvider;
    }
    if (typeof src.orsApiKey === 'string' || src.orsApiKey === null) out.orsApiKey = src.orsApiKey;
    if (typeof src.alertsEnabled === 'boolean') out.alertsEnabled = src.alertsEnabled;
    if (typeof src.lookaheadMeters === 'number' && src.lookaheadMeters > 0) {
      out.lookaheadMeters = src.lookaheadMeters;
    }
    const t = src.terrain;
    if (typeof t === 'object' && t !== null) {
      const tt = t as Record<string, unknown>;
      const d = defaultState().terrain;
      out.terrain = {
        enabled3d: typeof tt.enabled3d === 'boolean' ? tt.enabled3d : d.enabled3d,
        exaggeration: typeof tt.exaggeration === 'number' ? tt.exaggeration : d.exaggeration,
        tintOpacity: typeof tt.tintOpacity === 'number' ? tt.tintOpacity : d.tintOpacity,
        hillshade: typeof tt.hillshade === 'boolean' ? tt.hillshade : d.hillshade,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSettings(state: AppState): void {
  try {
    const out: Record<string, unknown> = {};
    for (const k of PERSISTED_KEYS) out[k] = state[k];
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(out));
  } catch {
    /* storage unavailable (private mode / quota) — ignore */
  }
}
