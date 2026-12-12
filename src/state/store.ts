import { DRY_VAN, DEFAULT_EXAGGERATION, DEFAULT_TINT_OPACITY, EXAGGERATION_SCHEMA } from '../config';
import { migrateExaggeration } from './migrate';
import type { Lookahead } from '../live/lookahead';
import type { DroneMode } from '../map/droneMath';
import type { GeoFix, LngLat, Profile, Route, RouteProgress, Waypoint } from '../types';

export type { LngLat };

export type Smoothing = 'low' | 'medium' | 'high';

/** Vehicle dimensions for ORS HGV, SI units (metres / tonnes); null = unset. */
export interface Vehicle {
  height: number | null;
  weight: number | null;
  length: number | null;
  width: number | null;
}

export interface WaypointSlots {
  start: Waypoint | null;
  via: Array<Waypoint | null>;
  end: Waypoint | null;
}

export interface PickTarget {
  role: 'start' | 'via' | 'end';
  index: number;
}

export const MAP_MODES = ['route', 'elevation', 'tolls', 'live'] as const;
export type MapMode = (typeof MAP_MODES)[number];

export interface AppState {
  units: 'imperial' | 'metric';
  routingProvider: 'valhalla' | 'ors-hgv';
  orsApiKey: string | null;
  terrain: {
    enabled3d: boolean;
    exaggeration: number;
    tintOpacity: number;
    hillshade: boolean;
    /** The map's look (src/map/basemapMode.ts): the vector map, USGS aerial photos, or the USGS topo map. */
    basemap: Basemap;
    /** The immersive view keeps its own look (satellite unless the driver picks another). */
    immersiveBasemap: Basemap;
  };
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
  smoothing: Smoothing;
  vehicle: Vehicle;
  online: boolean;
  liveMode: 'off' | 'gps' | 'sim';
  followMode: boolean;
  lookaheadMeters: number;
  /** Layout state: the elevation chart fills the map workspace (camera, chart window and live follow are kept). */
  elevationExpanded: boolean;
  /** Who set the waypoints: the user, or the app from a load (so it never replaces a route the user made). */
  routeSource: { kind: 'user' } | { kind: 'load'; loadId: string };
  /** Automatic reroute while driving (src/live/autoReroute.ts): a new route is being asked for, or the last try failed. */
  rerouteStatus: 'idle' | 'loading' | 'failed';
  /**
   * Length (m) of this trip's first route once automatic reroutes replaced it (each new route starts where the truck is
   * and may take other roads); null for a route the user or a load set. Whole-trip counters use it with the miles left
   * on the current route (src/live/tripDistance.ts).
   */
  tripPlannedM: number | null;
  /** Which panel the Map page shows: the route, its elevation, tolls, or live driving. */
  mapMode: MapMode;
  /** Immersive view of the Map page: only the map and its camera controls (src/map/immersiveControl.ts). Not saved. */
  immersive: boolean;
  /** The immersive view's drone camera, when one is flying (src/map/droneController.ts). Not saved. */
  drone: DroneMode | null;
}

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe<K extends keyof AppState>(keys: K[], fn: (s: AppState) => void): () => void;
}

export const BASEMAPS = ['map', 'shaded', 'swiss', 'atlas', 'satellite', 'topo'] as const;
export type Basemap = (typeof BASEMAPS)[number];
export const isBasemap = (v: unknown): v is Basemap => (BASEMAPS as readonly unknown[]).includes(v);

export const SETTINGS_KEY = 'ep:settings:v1';
const PERSISTED_KEYS = [
  'units',
  'routingProvider',
  'orsApiKey',
  'terrain',
  'lookaheadMeters',
  'alertsEnabled',
  'smoothing',
  'vehicle',
  'mapMode',
] as const;
export type PersistedSettings = Pick<AppState, (typeof PERSISTED_KEYS)[number]>;

export function defaultState(): AppState {
  return {
    units: 'imperial',
    routingProvider: 'valhalla',
    orsApiKey: null,
    terrain: {
      enabled3d: true,
      exaggeration: DEFAULT_EXAGGERATION,
      tintOpacity: DEFAULT_TINT_OPACITY,
      hillshade: true,
      basemap: 'map',
      immersiveBasemap: 'satellite',
    },
    slots: { start: null, via: [], end: null },
    pickTarget: null,
    routeSource: { kind: 'user' },
    mapMode: 'route',
    immersive: false,
    drone: null,
    rerouteStatus: 'idle',
    tripPlannedM: null,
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
    smoothing: 'medium',
    vehicle: { ...DRY_VAN },
    online: true,
    liveMode: 'off',
    followMode: false,
    lookaheadMeters: 16093,
    elevationExpanded: true, // the elevation is the point of the app: open with the chart full screen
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
    if (src.routingProvider === 'valhalla' || src.routingProvider === 'ors-hgv') {
      out.routingProvider = src.routingProvider;
    }
    if (typeof src.orsApiKey === 'string' || src.orsApiKey === null) out.orsApiKey = src.orsApiKey;
    if (src.smoothing === 'low' || src.smoothing === 'medium' || src.smoothing === 'high') {
      out.smoothing = src.smoothing;
    }
    if (typeof src.vehicle === 'object' && src.vehicle !== null) {
      const v = src.vehicle as Record<string, unknown>;
      const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);
      out.vehicle = {
        height: num(v.height) ?? DRY_VAN.height,
        weight: num(v.weight) ?? DRY_VAN.weight,
        length: num(v.length) ?? DRY_VAN.length,
        width: num(v.width) ?? DRY_VAN.width,
      };
    }
    if ((MAP_MODES as readonly unknown[]).includes(src.mapMode)) out.mapMode = src.mapMode as MapMode;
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
        exaggeration: migrateExaggeration(tt.exaggeration, src.exagSchema, src.roadPalette),
        tintOpacity: typeof tt.tintOpacity === 'number' && (src.roadPalette === true || tt.tintOpacity !== 0.55) ? tt.tintOpacity : d.tintOpacity,
        hillshade: typeof tt.hillshade === 'boolean' ? tt.hillshade : d.hillshade,
        basemap: isBasemap(tt.basemap) ? tt.basemap : d.basemap,
        immersiveBasemap: isBasemap(tt.immersiveBasemap) ? tt.immersiveBasemap : d.immersiveBasemap,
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
    out.roadPalette = true;
    out.exagSchema = EXAGGERATION_SCHEMA;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(out));
  } catch {
    /* storage unavailable (private mode / quota) — ignore */
  }
}
