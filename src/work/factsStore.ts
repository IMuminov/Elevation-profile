// The day facts kept on this device (docs/WEEKS_TRIPS_PLAN.md §5.1): IndexedDB store `facts` in the `ep-trip`
// database, keyed facts:<device>:<date>. Tens of kilobytes a day, so the work model reads them all. The storage is
// injectable (`FactsDb`), like the recorded days' `DayDb`, so the logic is tested without a browser.
import { done, openTripDb, req } from '../trip/tripStore';
import { factsKey, parseFacts, type DayFacts } from './dayFacts';

export interface FactsDb {
  all(): Promise<unknown[]>;
  put(key: string, facts: DayFacts): Promise<void>;
  delete(key: string): Promise<void>;
}

export class FactsStore {
  private subs = new Set<() => void>();
  private cache: DayFacts[] | null = null;
  constructor(private readonly db: FactsDb) {}

  /** Every stored set that reads as facts of this version (others are left out: they are made again). */
  async all(): Promise<DayFacts[]> {
    this.cache ??= (await this.db.all()).map(parseFacts).filter((f): f is DayFacts => f !== null);
    return this.cache;
  }
  /** What `all` read last; empty before the first read. */
  current(): readonly DayFacts[] { return this.cache ?? []; }

  async put(facts: DayFacts): Promise<void> {
    const key = factsKey(facts.deviceId, facts.date);
    await this.db.put(key, facts);
    const before = this.cache ?? await this.all();
    this.cache = [...before.filter((f) => factsKey(f.deviceId, f.date) !== key), facts];
    this.emit();
  }

  subscribe(fn: () => void): () => void { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit(): void { for (const fn of [...this.subs]) fn(); }
}

/** Plain memory (tests; and when IndexedDB cannot be opened: the facts last this visit). */
export function memoryFactsDb(): FactsDb {
  const m = new Map<string, DayFacts>();
  return { all: async () => [...m.values()], put: async (k, f) => { m.set(k, f); }, delete: async (k) => { m.delete(k); } };
}

/** IndexedDB, the store `facts` of the `ep-trip` database (added by `openTripDb` at version 2). */
export async function indexedFactsDb(factory: IDBFactory = indexedDB): Promise<FactsDb> {
  const db = await openTripDb(factory);
  return {
    all: async () => (await req(db.transaction('facts').objectStore('facts').getAll())) as unknown[],
    put: async (k, f) => { const tx = db.transaction('facts', 'readwrite'); tx.objectStore('facts').put(f, k); await done(tx); },
    delete: async (k) => { const tx = db.transaction('facts', 'readwrite'); tx.objectStore('facts').delete(k); await done(tx); },
  };
}

let shared: Promise<FactsStore> | null = null;
/** The app's one facts store. */
export function sharedFactsStore(): Promise<FactsStore> {
  shared ??= indexedFactsDb().then((db) => new FactsStore(db), () => new FactsStore(memoryFactsDb()));
  return shared;
}
