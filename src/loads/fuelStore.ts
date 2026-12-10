// Where saved fuel estimates live. Part 4 keeps them on this device; the interface lets a bot-backed store replace it.
import { LOADS_UI } from '../config';
import { parseFuelRecord, type FuelRecord } from './fuelRecord';

export interface FuelStore {
  get(id: string): FuelRecord | null;
  all(): ReadonlyMap<string, FuelRecord>;
  /** Saves a record. An existing one is never overwritten unless `replace` is set; resolves to whether it was saved. */
  put(r: FuelRecord, opts?: { replace?: boolean }): Promise<boolean>;
  subscribe(fn: () => void): () => void;
}

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class LocalFuelStore implements FuelStore {
  private map = new Map<string, FuelRecord>();
  private subs = new Set<() => void>();

  constructor(private readonly storage: KeyValue | null, private readonly key: string = LOADS_UI.fuelKey) {
    try {
      const raw: unknown = JSON.parse(storage?.getItem(key) ?? 'null');
      if (typeof raw === 'object' && raw !== null) {
        for (const [id, v] of Object.entries(raw)) {
          const r = parseFuelRecord(v);
          if (r && r.loadId === id) this.map.set(id, r);
        }
      }
    } catch {
      /* unreadable: start empty */
    }
  }

  get(id: string): FuelRecord | null { return this.map.get(id) ?? null; }
  all(): ReadonlyMap<string, FuelRecord> { return this.map; }

  async put(r: FuelRecord, opts: { replace?: boolean } = {}): Promise<boolean> {
    if (this.map.has(r.loadId) && !opts.replace) return false;
    this.map.set(r.loadId, r);
    this.persist();
    this.emit();
    return true;
  }

  /** Takes records from elsewhere (the bot) as they are, replacing local ones; saves and notifies once. */
  merge(records: Iterable<FuelRecord>): void {
    let changed = false;
    for (const r of records) {
      if (JSON.stringify(this.map.get(r.loadId)) === JSON.stringify(r)) continue;
      this.map.set(r.loadId, r);
      changed = true;
    }
    if (!changed) return;
    this.persist();
    this.emit();
  }

  private persist(): void {
    try { this.storage?.setItem(this.key, JSON.stringify(Object.fromEntries(this.map))); } catch { /* private mode / quota */ }
  }
  private emit(): void { for (const fn of [...this.subs]) fn(); }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
}
