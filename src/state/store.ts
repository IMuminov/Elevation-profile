import { DRY_VAN, TERRAIN_SCHEMA } from '../config';
import type { Lookahead } from '../live/lookahead';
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

/** The Map page's two views: the route on the map (its cost, tolls and the other routes), or its elevation. */
export const MAP_MODES = ['route', 'elevation'] as const;
export type MapMode = (typeof MAP_MODES)[number];

export interface AppState {
  units: 'imperial' | 'metric';
  routingProvider: 'valhalla' | 'ors-hgv';
  orsApiKey: string | null;
  terrain: {
    /** 3D terrain (the 3D button on the map). Its strength and the look's shading are fixed (MAP_LOOK). */
    enabled3d: boolean;
    /** The map's look (src/map/basemapMode.ts): the road map with height colours and shading, or USGS aerial photos. */
    basemap: Basemap;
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
  /** Driving with GPS: the position follows the route and a new route is found when the truck leaves it. */
  liveMode: 'off' | 'gps';
  followMode: boolean;
  lookaheadMeters: number;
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
  /** Which view the Map page shows: the route (with its tolls and the other routes), or its elevation. */
  mapMode: MapMode;
}

export interface Store {
  get(): AppState;
  set(patch: Partial<AppState>): void;
  subscribe<K extends keyof AppState>(keys: K[], fn: (s: AppState) => void): () => void;
}

export const BASEMAPS = ['map', 'satellite'] as const;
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
    terrain: { enabled3d: false, basemap: 'map' },
    slots: { start: null, via: [], end: null },
    pickTarget: null,
    routeSource: { kind: 'user' },
    mapMode: 'route',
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

/**
 * The saved map settings (pure). Two looks are left: the relief looks of earlier builds (`shaded`, `swiss`, `atlas`)
 * and `topo` read as `map`. Settings saved before `terrainSchema` (the six-look build) read 3D as off, once: 3D is
 * off after the update and one tap turns it on. Old fields (exaggeration, tint, hillshade, the immersive look) are dropped.
 */
export function readTerrain(t: Record<string, unknown>, schema: unknown): AppState['terrain'] {
  const d = defaultState().terrain;
  return {
    enabled3d: schema === TERRAIN_SCHEMA && typeof t.enabled3d === 'boolean' ? t.enabled3d : d.enabled3d,
    basemap: isBasemap(t.basemap) ? t.basemap : d.basemap,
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
    if (typeof src.mapMode === 'string') {
      // The old Tolls and Live views are part of Route now, so a saved one opens there.
      if ((MAP_MODES as readonly unknown[]).includes(src.mapMode)) out.mapMode = src.mapMode as MapMode;
      else if (src.mapMode === 'tolls' || src.mapMode === 'live') out.mapMode = 'route';
    }
    if (typeof src.alertsEnabled === 'boolean') out.alertsEnabled = src.alertsEnabled;
    if (typeof src.lookaheadMeters === 'number' && src.lookaheadMeters > 0) {
      out.lookaheadMeters = src.lookaheadMeters;
    }
    const t = src.terrain;
    if (typeof t === 'object' && t !== null) {
      const tt = t as Record<string, unknown>;
      out.terrain = readTerrain(tt, src.terrainSchema);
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
    out.terrainSchema = TERRAIN_SCHEMA;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(out));
  } catch {
    /* storage unavailable (private mode / quota) — ignore */
  }
}
