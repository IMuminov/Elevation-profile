// Weather already fetched, kept in IndexedDB so a day seen before costs no calls (PLAN Part 7.1). Injectable: tests and
// browsers without IndexedDB use the in-memory one.
import { WEATHER } from '../config';
import type { WeatherSeries } from './types';

export interface WeatherCache {
  get(key: string): Promise<WeatherSeries[] | null>;
  put(key: string, series: WeatherSeries[]): Promise<void>;
}

export function memoryWeatherCache(): WeatherCache {
  const m = new Map<string, WeatherSeries[]>();
  return { get: async (k) => m.get(k) ?? null, put: async (k, s) => { m.set(k, s); } };
}

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

export async function indexedWeatherCache(factory: IDBFactory = indexedDB, now: () => number = Date.now): Promise<WeatherCache> {
  const open = factory.open(WEATHER.cacheDb, 1);
  open.onupgradeneeded = () => { open.result.createObjectStore('series'); };
  const db = await req(open);
  return {
    async get(key) {
      const row = (await req(db.transaction('series').objectStore('series').get(key))) as { at: number; series: WeatherSeries[] } | undefined;
      return row && now() - row.at < WEATHER.cacheTtlMs ? row.series : null;
    },
    async put(key, series) {
      const tx = db.transaction('series', 'readwrite');
      tx.objectStore('series').put({ at: now(), series }, key);
      await new Promise<void>((ok, fail) => { tx.oncomplete = () => ok(); tx.onerror = () => fail(tx.error); });
    },
  };
}

/** A cache that never fails the weather: any storage error reads as "not cached" and writes are dropped. */
export function safeCache(inner: Promise<WeatherCache>): WeatherCache {
  return {
    get: async (k) => { try { return await (await inner).get(k); } catch { return null; } },
    put: async (k, s) => { try { await (await inner).put(k, s); } catch { /* storage full or blocked: carry on without it */ } },
  };
}
