// The diesel fill-ups kept on this device, so Trips → Fill-ups (and Money's costs) show them even when the bot cannot be reached.
// Every successful read of the bot is merged in: by id, the bot's copy wins, and nothing is ever dropped because the
// bot lacks it (a fill-up is a record of something that happened). Not confidential, so plain localStorage.
import { FILLUPS } from '../config';
import { parseFillups, type Fillup } from './fillups';

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class FillupStore {
  private map = new Map<string, Fillup>();
  private synced: string | null = null;
  /** Entered in the app and not sent yet (added), and deleted in the app and not sent yet (hidden): shown, never saved here. */
  private added: Fillup[] = [];
  private hidden: ReadonlySet<string> = new Set();
  private subs = new Set<() => void>();

  constructor(private readonly storage: KeyValue | null, private readonly key: string = FILLUPS.storageKey) {
    try {
      const raw: unknown = JSON.parse(storage?.getItem(key) ?? 'null');
      if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        const o = raw as { syncedAt?: unknown; items?: unknown };
        for (const f of parseFillups(o.items)) this.map.set(f.id, f);
        this.synced = typeof o.syncedAt === 'string' && !Number.isNaN(Date.parse(o.syncedAt)) ? o.syncedAt : null;
      }
    } catch {
      /* unreadable: start empty */
    }
  }

  /** Newest first. */
  all(): Fillup[] {
    const shown = [...this.map.values()].filter((f) => !this.hidden.has(f.id));
    return parseFillups([...shown, ...this.added.filter((f) => !this.map.has(f.id))]);
  }

  /** What the outbox still has to send (src/sync/): shown in the lists at once, not saved on the device here. */
  overlay(added: readonly Fillup[], hidden: ReadonlySet<string>): void {
    this.added = [...added];
    this.hidden = hidden;
    for (const fn of [...this.subs]) fn();
  }
  /** A fill-up deleted in the app and the bot has the delete: it is gone for good (the merge never brings it back). */
  forget(id: string): void {
    if (!this.map.delete(id)) return;
    try { this.storage?.setItem(this.key, JSON.stringify({ v: 1, syncedAt: this.synced, items: [...this.map.values()] })); } catch { /* private mode / quota */ }
    for (const fn of [...this.subs]) fn();
  }
  /** When the bot was last read successfully (ISO), or null. */
  syncedAt(): string | null { return this.synced; }

  /**
   * The bot's list, merged in. Saves and notifies once. Records the bot lacks are kept (a fill-up is a record of
   * something that happened), except those the bot lists as deleted (`removed`, on another device or in the chat).
   * Being missing from `removed` never brings one back: that list keeps only the newest 200.
   */
  merge(fromBot: readonly Fillup[], nowIso: string, removed: ReadonlySet<string> = new Set()): void {
    for (const f of fromBot) if (!removed.has(f.id)) this.map.set(f.id, f);
    for (const id of removed) this.map.delete(id);
    if (this.map.size > FILLUPS.maxKept) for (const f of parseFillups([...this.map.values()]).slice(FILLUPS.maxKept)) this.map.delete(f.id);
    this.synced = nowIso;
    try { this.storage?.setItem(this.key, JSON.stringify({ v: 1, syncedAt: this.synced, items: [...this.map.values()] })); } catch { /* private mode / quota */ }
    for (const fn of [...this.subs]) fn();
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
}

let instance: FillupStore | null = null;
/** The one store of the app: the loads service (src/loads/service.ts) writes it when it reads the bot; Trips, Today and Money read it. */
export function sharedFillups(): FillupStore {
  instance ??= new FillupStore(typeof localStorage === 'undefined' ? null : localStorage);
  return instance;
}
