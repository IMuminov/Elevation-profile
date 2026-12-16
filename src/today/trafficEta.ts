// When to ask the bot for the traffic ETA (every 10 minutes while a load is live and the truck's place is known), and
// what is shown. The asking is injected, so the timing is unit-tested without the network.
import { TRAFFIC_ETA } from '../config';
import type { LngLat } from '../types';
import { TrafficEtaError, type TrafficEta } from './etaApi';

export interface EtaTarget { loadId: string; from: LngLat | null; to: LngLat | null; weightKg: number; maxMph: number | null }

export interface TrafficEtaClock {
  /** Called often (every counter tick): asks when due. */
  update(t: EtaTarget | null): void;
  /** The answer for this load while it is fresh, else null. */
  current(loadId: string): TrafficEta | null;
}

export function createTrafficEtaClock(deps: { ask(from: LngLat, to: LngLat, weightKg: number, maxMph: number | null): Promise<TrafficEta>; now(): number; changed?(): void }): TrafficEtaClock {
  const got = new Map<string, TrafficEta>();
  let nextAt = new Map<string, number>(); // per load: not before this time
  let busy = false;
  let off = false; // the bot cannot give one: not asked again this visit
  return {
    update(t) {
      if (off || busy || !t || !t.from || !t.to) return;
      const now = deps.now();
      if (now < (nextAt.get(t.loadId) ?? -Infinity)) return;
      busy = true;
      void deps.ask(t.from, t.to, t.weightKg, t.maxMph).then((eta) => {
        got.set(t.loadId, eta);
        nextAt = new Map([[t.loadId, deps.now() + TRAFFIC_ETA.refreshMs]]);
        deps.changed?.();
      }, (e: unknown) => {
        if (e instanceof TrafficEtaError && e.kind === 'off') off = true;
        nextAt.set(t.loadId, deps.now() + (e instanceof TrafficEtaError && e.kind === 'no_route' ? TRAFFIC_ETA.refreshMs : TRAFFIC_ETA.retryMs));
      }).finally(() => { busy = false; });
    },
    current(loadId) {
      const e = got.get(loadId);
      return e && deps.now() - e.askedAt <= TRAFFIC_ETA.staleMs ? e : null;
    },
  };
}

/** The arrival time of an answer (epoch ms). Pure. */
export const trafficArrival = (e: TrafficEta): number => e.askedAt + e.travelTimeS * 1000;

/**
 * Where the traffic ETA is to, in words, so a wrong end point shows: "to Oak Creek, WI", and when the street address
 * was not found, "(city centre)" or "(ZIP centre)". Pure.
 */
export function destinationText(label: string, found: 'map' | 'address' | 'city' | 'zip'): string {
  return `to ${label}${found === 'city' ? ' (city centre: address not found)' : found === 'zip' ? ' (ZIP centre: address not found)' : ''}`;
}
