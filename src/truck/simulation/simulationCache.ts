import { TRUCK_OPT } from '../config';
import { BoundedCache } from '../state/truckStore';
import type { RouteSimulation } from './types';

/** Everything a cached simulation depends on. */
export interface SimKeyParts {
  routeId: string;
  elevationVersion: string;
  modelVersion?: string;
  /** Hash/JSON of the vehicle profile (and mass). */
  profileHash: string;
  speedMph: number;
  /** Initial/end speed and other settings, already serialised by the caller. */
  settings: string;
}

export const simKey = (p: SimKeyParts): string =>
  [p.routeId, p.elevationVersion, p.modelVersion ?? TRUCK_OPT.physicsModelVersion, p.profileHash, p.speedMph, p.settings].join('|');

/** FNV-1a hash of a JSON-serialisable value, for profile/settings parts of keys. */
export function hashOf(x: unknown): string {
  const s = JSON.stringify(x);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

/** Bounded LRU of scenario simulations. Aborted/partial results are never stored. */
export class SimulationCache {
  private readonly cache: BoundedCache<RouteSimulation>;
  constructor(max: number = TRUCK_OPT.simCacheMax) { this.cache = new BoundedCache(max); }
  get size(): number { return this.cache.size; }
  get(key: string): RouteSimulation | undefined { return this.cache.get(key); }
  set(key: string, sim: RouteSimulation): void { if (sim.status !== 'aborted') this.cache.set(key, sim); }
  clear(): void { this.cache.clear(); }
}
