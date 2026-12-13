// The recorded days kept on this device, in IndexedDB (key trip:day:<device>:<date>, PLAN §4). A day is several MB,
// so the list reads only the small summaries; a whole day is read when it is shown. The storage is injectable
// (DayDb) so the logic is tested without a browser.
import { TRIP } from '../config';
import { summarizeDay } from './track';
import { dayKey, type DaySummary, type RecordedDay } from './types';

export interface DayDb {
  summaries(): Promise<DaySummary[]>;
  get(key: string): Promise<RecordedDay | null>;
  /** Writes the day and its summary together. */
  put(day: RecordedDay, summary: DaySummary): Promise<void>;
  delete(key: string): Promise<void>;
}

export class TripStore {
  private subs = new Set<() => void>();
  constructor(private readonly db: DayDb, private readonly now: () => number = Date.now) {}

  /** Newest date first. */
  async list(): Promise<DaySummary[]> {
    return (await this.db.summaries()).sort((a, b) => b.date.localeCompare(a.date) || a.deviceId.localeCompare(b.deviceId));
  }
  get(deviceId: string, date: string): Promise<RecordedDay | null> { return this.db.get(dayKey(deviceId, date)); }

  /** Saves days (replacing the same device and date). Returns their summaries. */
  async save(days: readonly RecordedDay[]): Promise<DaySummary[]> {
    const out: DaySummary[] = [];
    for (const d of days) {
      const s = summarizeDay(d, this.now());
      await this.db.put(d, s);
      out.push(s);
    }
    if (days.length) this.emit();
    return out;
  }

  async remove(key: string): Promise<void> {
    await this.db.delete(key);
    this.emit();
  }

  subscribe(fn: () => void): () => void { this.subs.add(fn); return () => this.subs.delete(fn); }
  private emit(): void { for (const fn of [...this.subs]) fn(); }
}

/** Plain in-memory storage (tests; and the fallback when IndexedDB cannot be opened, e.g. some private modes). */
export function memoryDayDb(): DayDb {
  const days = new Map<string, RecordedDay>();
  const sums = new Map<string, DaySummary>();
  return {
    summaries: async () => [...sums.values()],
    get: async (k) => days.get(k) ?? null,
    put: async (d, s) => { days.set(s.key, d); sums.set(s.key, s); },
    delete: async (k) => { days.delete(k); sums.delete(k); },
  };
}

export const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
export const done = (tx: IDBTransaction): Promise<void> => new Promise((ok, fail) => { tx.oncomplete = () => ok(); tx.onerror = () => fail(tx.error); tx.onabort = () => fail(tx.error); });

/**
 * Opens the `ep-trip` database at `TRIP.dbVersion`, creating what is missing: "days" (the whole day) and "summaries",
 * keyed by trip:day:<device>:<date>, and "facts" (the day facts, src/work/factsStore.ts, keyed by facts:<device>:<date>).
 * Every opener of the database uses this, so the version and the stores stay in one place.
 */
export async function openTripDb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const open = factory.open(TRIP.dbName, TRIP.dbVersion);
  open.onupgradeneeded = () => {
    const db = open.result;
    for (const name of ['days', 'summaries', 'facts']) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
  };
  const db = await req(open);
  // another tab opened a newer version: let it upgrade (this tab reads the old copy until reloaded)
  db.onversionchange = () => db.close();
  return db;
}

/** IndexedDB: object stores "days" (the whole day) and "summaries", both keyed by trip:day:<device>:<date>. */
export async function indexedDayDb(factory: IDBFactory = indexedDB): Promise<DayDb> {
  const db = await openTripDb(factory);
  return {
    summaries: async () => (await req(db.transaction('summaries').objectStore('summaries').getAll())) as DaySummary[],
    get: async (k) => ((await req(db.transaction('days').objectStore('days').get(k))) as RecordedDay | undefined) ?? null,
    put: async (d, s) => {
      const tx = db.transaction(['days', 'summaries'], 'readwrite');
      tx.objectStore('days').put(d, s.key);
      tx.objectStore('summaries').put(s, s.key);
      await done(tx);
    },
    delete: async (k) => {
      const tx = db.transaction(['days', 'summaries'], 'readwrite');
      tx.objectStore('days').delete(k);
      tx.objectStore('summaries').delete(k);
      await done(tx);
    },
  };
}

let shared: Promise<TripStore> | null = null;
/** The app's one store: IndexedDB, or memory when IndexedDB is unavailable (then days last only this visit). */
export function sharedTripStore(): Promise<TripStore> {
  shared ??= indexedDayDb().then((db) => new TripStore(db), () => new TripStore(memoryDayDb()));
  return shared;
}
