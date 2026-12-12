// What the Trips analysis measured for each load (fuel gallons and dollars, DEF), kept on this device so Loads and
// Finance can use it without running the fuel model. Written by the trips view after `loadInsights`.
import { TRIP } from '../config';
import type { KeyValueStorage } from '../truck/state/truckStore';

export interface MeasuredLoad {
  /** Gallons burned over the load's loaded miles and the empty miles before its pickup. */
  fuelGal: number;
  /** Fuel dollars at the fill-up price; null when no price was known (such an entry is not stored). */
  fuelUsd: number;
  /** DEF dollars for those gallons. */
  defUsd: number;
  loadedMiles: number;
  /** Share (0–1) of the gallons that come from fill-ups; the rest is the fuel model alone. 0 for entries saved before it existed. */
  measuredShare: number;
}

export interface MeasuredStore {
  get(loadId: string): MeasuredLoad | null;
  /** Replace the entries of these loads (others are kept). A load mapped to null is removed. Returns true if anything changed. */
  update(entries: Record<string, MeasuredLoad | null>): boolean;
  subscribe(fn: () => void): () => void;
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);

export function parseMeasured(raw: unknown): Record<string, MeasuredLoad> {
  const out: Record<string, MeasuredLoad> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [id, v] of Object.entries(raw)) {
    const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
    const fuelGal = num(o.fuelGal), fuelUsd = num(o.fuelUsd), defUsd = num(o.defUsd), loadedMiles = num(o.loadedMiles);
    const share = num(o.measuredShare);
    if (fuelGal !== null && fuelUsd !== null && defUsd !== null && loadedMiles !== null) out[id] = { fuelGal, fuelUsd, defUsd, loadedMiles, measuredShare: share === null ? 0 : Math.min(1, share) };
  }
  return out;
}

export function createMeasuredStore(storage: KeyValueStorage | null): MeasuredStore {
  let state: Record<string, MeasuredLoad> = {};
  try { if (storage) state = parseMeasured(JSON.parse(storage.getItem(TRIP.costs.measuredStorageKey) ?? 'null')); } catch { state = {}; }
  const subs = new Set<() => void>();
  return {
    get: (id) => state[id] ?? null,
    update(entries) {
      const next = { ...state };
      for (const [id, v] of Object.entries(entries)) { if (v === null) delete next[id]; else next[id] = v; }
      const ids = Object.keys(next);
      for (const id of ids.slice(0, Math.max(0, ids.length - TRIP.costs.maxMeasuredLoads))) delete next[id]; // oldest first
      if (JSON.stringify(next) === JSON.stringify(state)) return false;
      state = next;
      try { storage?.setItem(TRIP.costs.measuredStorageKey, JSON.stringify(state)); } catch { /* private mode / quota: kept this session */ }
      for (const fn of [...subs]) fn();
      return true;
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

let shared: MeasuredStore | null = null;
export const sharedMeasuredStore = (): MeasuredStore => (shared ??= createMeasuredStore(typeof localStorage === 'undefined' ? null : localStorage));
