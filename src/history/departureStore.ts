import { done, req } from '../trip/tripStore';
import type { DepartureForecast } from './departure';
import { freezeDeparture } from './departure';
import type { At } from '../work/types';
import { HISTORY } from '../config';

export interface DepartureDb {
  candidates(scope: string, trip: string): Promise<DepartureForecast[]>;
  putCandidate(forecast: DepartureForecast): Promise<void>;
  original(scope: string, trip: string): Promise<DepartureForecast | null>;
  addOriginal(forecast: DepartureForecast): Promise<void>;
}
const keyFor = (scope: string, trip: string) => JSON.stringify([scope, trip]);
const idFor = (f: DepartureForecast) => JSON.stringify([f.scope, f.tripId, f.id]);

export function memoryDepartureDb(): DepartureDb {
  const candidates = new Map<string, DepartureForecast>(),
    originals = new Map<string, DepartureForecast>();
  return {
    candidates: async (scope, trip) =>
      [...candidates.values()]
        .filter((f) => f.scope === scope && f.tripId === trip)
        .map((f) => structuredClone(f)),
    putCandidate: async (f) => {
      if (!candidates.has(idFor(f))) candidates.set(idFor(f), structuredClone(f));
    },
    original: async (scope, trip) => structuredClone(originals.get(keyFor(scope, trip)) ?? null),
    addOriginal: async (f) => {
      const k = keyFor(f.scope, f.tripId);
      if (!originals.has(k)) originals.set(k, structuredClone(f));
    },
  };
}

export async function indexedDepartureDb(factory: IDBFactory = indexedDB): Promise<DepartureDb> {
  const open = factory.open(HISTORY.departureDbName, 1);
  open.onupgradeneeded = () => {
    const candidates = open.result.createObjectStore('candidates');
    candidates.createIndex('trip', ['scope', 'tripId']);
    open.result.createObjectStore('originals');
  };
  const db = await req(open);
  db.onversionchange = () => db.close();
  return {
    candidates: async (scope, trip) =>
      (await req(
        db.transaction('candidates').objectStore('candidates').index('trip').getAll([scope, trip]),
      )) as DepartureForecast[],
    putCandidate: async (f) => {
      const tx = db.transaction('candidates', 'readwrite'),
        store = tx.objectStore('candidates');
      const existing = await req(store.getKey(idFor(f)));
      if (existing === undefined) store.add(f, idFor(f));
      await done(tx);
    },
    original: async (scope, trip) =>
      ((await req(db.transaction('originals').objectStore('originals').get(keyFor(scope, trip)))) as
        DepartureForecast | undefined) ?? null,
    addOriginal: async (f) => {
      const tx = db.transaction('originals', 'readwrite'),
        store = tx.objectStore('originals'),
        key = keyFor(f.scope, f.tripId);
      const existing = await req(store.getKey(key));
      if (existing === undefined) store.add(f, key);
      await done(tx);
    },
  };
}
export async function lockDeparture(
  db: DepartureDb,
  scope: string,
  trip: string,
  departure: At,
): Promise<DepartureForecast | null> {
  const existing = await db.original(scope, trip);
  if (existing) return existing;
  const locked = freezeDeparture(await db.candidates(scope, trip), departure);
  if (!locked) return null;
  await db.addOriginal(locked);
  return db.original(scope, trip);
}
let shared: Promise<DepartureDb> | null = null;
export const sharedDepartureDb = () => (shared ??= indexedDepartureDb());
