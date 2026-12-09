import { TRUCK_LIVE } from '../config';
import { defaultProfile, validateProfile, type TruckProfile } from '../physics/profile';
import { newTrip, parseTrip, reduceTrip, type TripEvent, type TripState } from '../live/tripTracker';
import type { LiveResult } from '../live/livePrediction';

export interface TruckState {
  profile: TruckProfile;
  trip: TripState;
  /** True while the Truck page is open (not persisted). */
  pageActive: boolean;
  /** True when the user is tracking a trip (persisted, so tracking survives reload). */
  tracking: boolean;
  /** Latest live prediction (not persisted). */
  live: LiveResult | null;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface TruckStore {
  get(): TruckState;
  set(patch: Partial<TruckState>): void;
  dispatchTrip(event: TripEvent): void;
  /** New persistent trip id, zero totals. */
  resetTrip(nowMs: number): void;
  subscribe(fn: (s: TruckState) => void): () => void;
  /** Bounded cache (insertion-ordered LRU) for forecasts keyed by route/profile/model version. */
  cache: BoundedCache<unknown>;
}

export class BoundedCache<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly max: number) {}
  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, v: V): void {
    this.map.delete(key);
    this.map.set(key, v);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  get size(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
}

let idCounter = 0;
export function makeTripId(nowMs: number): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Math.floor(Math.random() * 1e9).toString(36)}${(idCounter++).toString(36)}`;
  return `trip-${nowMs.toString(36)}-${rand}`;
}

interface Persisted {
  version: 1;
  profile: TruckProfile;
  trip: TripState;
  tracking: boolean;
}

/** Returns validated persisted data; anything invalid falls back to defaults per field. */
export function loadTruckState(storage: KeyValueStorage | null, nowMs: number): Pick<TruckState, 'profile' | 'trip' | 'tracking'> {
  const fallback = { profile: defaultProfile(), trip: newTrip(makeTripId(nowMs), nowMs), tracking: false };
  if (!storage) return fallback;
  try {
    const raw: unknown = JSON.parse(storage.getItem(TRUCK_LIVE.storageKey) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return fallback;
    const r = raw as Record<string, unknown>;
    const trip = parseTrip(r.trip) ?? fallback.trip;
    let profile = fallback.profile;
    if (typeof r.profile === 'object' && r.profile !== null) {
      const cand = { ...defaultProfile(), ...(r.profile as Partial<TruckProfile>) };
      if (validateProfile(cand).length === 0) profile = cand;
    }
    return { profile, trip, tracking: r.tracking === true };
  } catch {
    return fallback;
  }
}

export function createTruckStore(opts: { storage?: KeyValueStorage | null; now?: () => number } = {}): TruckStore {
  const now = opts.now ?? Date.now;
  const storage = opts.storage === undefined ? safeLocalStorage() : opts.storage;
  let state: TruckState = { ...loadTruckState(storage, now()), pageActive: false, live: null };
  const subs = new Set<(s: TruckState) => void>();

  const persist = (): void => {
    if (!storage) return;
    const data: Persisted = { version: 1, profile: state.profile, trip: state.trip, tracking: state.tracking };
    try {
      storage.setItem(TRUCK_LIVE.storageKey, JSON.stringify(data));
    } catch {
      /* quota or private mode: keep working in memory */
    }
  };
  const apply = (next: TruckState, save: boolean): void => {
    state = next;
    if (save) persist();
    for (const fn of [...subs]) fn(state);
  };

  return {
    get: () => state,
    set: (patch) => apply({ ...state, ...patch }, 'profile' in patch || 'trip' in patch || 'tracking' in patch),
    dispatchTrip: (e) => {
      const trip = reduceTrip(state.trip, e);
      if (trip !== state.trip) apply({ ...state, trip }, true);
    },
    resetTrip: (nowMs) => apply({ ...state, trip: reduceTrip(state.trip, { type: 'reset', tsMs: nowMs, tripId: makeTripId(nowMs) }) }, true),
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    cache: new BoundedCache<unknown>(TRUCK_LIVE.cacheMaxEntries),
  };
}

function safeLocalStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
