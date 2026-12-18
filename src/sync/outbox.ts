// The outbox: changes are saved on the device first, shown at once, and sent in order (PLAN §8). The store, the network,
// the clock and the connection are injected, so this is tested without a browser.
import type { LoadsAuth } from '../loads/auth';
import { backoffMs, compact, discard, enqueue, next, outcomeOf, reopen, settle } from './queue';
import type { ChangeStore } from './store';
import type { Change, ChangeKind } from './types';

export interface OutboxDeps {
  store: ChangeStore;
  send(c: Change, auth: LoadsAuth): Promise<{ status: number | null; message: string }>;
  auth(): LoadsAuth | null;
  now(): number;
  online(): boolean;
  /** Called once at the end of a flush that sent something: the page re-reads the loads. */
  onSent(): void;
  /** Called for each change the bot accepted, before `onSent`. */
  onChangeSent?(c: Change): void;
  uuid?(): string;
}

export interface Outbox {
  /** Saves the change on the device and starts sending it; answers its id. */
  add(kind: ChangeKind, path: string, body: unknown, opts?: { holdMs?: number }): Promise<string>;
  /** True while the change waits out its hold (never tried): Undo can still drop it. */
  undoable(id: string): boolean;
  changes(): Change[];
  subscribe(fn: () => void): () => void;
  /** Sends what waits. `force` skips the wait between tries (the connection just came back, or the app came to the front). */
  flush(force?: boolean): Promise<void>;
  discard(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  /** Forgets everything (logout). */
  clear(): Promise<void>;
  /** Reads the saved changes from the device (once, at start). */
  load(): Promise<void>;
}

export function createOutbox(d: OutboxDeps): Outbox {
  let q: Change[] = [];
  let loaded: Promise<void> | null = null;
  let running: Promise<void> | null = null;
  /** The change whose request is out right now (never compacted away under it). */
  let sending: string | null = null;
  const subs = new Set<() => void>();
  const lastTry = new Map<string, number>();
  const emit = (): void => { for (const fn of [...subs]) fn(); };
  const uuid = d.uuid ?? (() => crypto.randomUUID());
  let wake: ReturnType<typeof setTimeout> | null = null;
  /** Tries again when a held change's Undo window is over. */
  const wakeAt = (t: number): void => {
    if (wake !== null) clearTimeout(wake);
    wake = setTimeout(() => { wake = null; void self.flush(); }, Math.max(0, t - d.now()) + 50);
  };
  const load = (): Promise<void> => (loaded ??= d.store.all().then((all) => { q = all; emit(); }, () => undefined));

  /** Makes the device's copy equal to `q` (what `before` had and `q` lacks is removed). */
  async function persist(before: Change[]): Promise<void> {
    const ids = new Set(q.map((c) => c.id));
    for (const c of before) if (!ids.has(c.id)) await d.store.remove(c.id);
    for (const c of q) await d.store.put(c);
  }

  async function run(): Promise<void> {
    await load();
    let sent = false;
    for (;;) {
      const auth = d.auth();
      const c = next(q);
      if (!auth || !c || !d.online()) break;
      if (d.now() - (lastTry.get(c.id) ?? -Infinity) < backoffMs(c.tries)) break;
      if (c.holdUntil !== undefined && d.now() < c.holdUntil) { wakeAt(c.holdUntil); break; } // its Undo window
      lastTry.set(c.id, d.now());
      sending = c.id;
      const r = await d.send(c, auth).finally(() => { sending = null; });
      const o = outcomeOf(r.status, r.message);
      const before = q;
      q = settle(q, c.id, o);
      await persist(before);
      emit();
      if (o.kind === 'sent') { sent = true; d.onChangeSent?.(c); continue; }
      if (o.kind === 'refused') continue; // a refused change does not block the rest
      break; // retry / login: nothing after it is sent before it
    }
    if (sent) d.onSent();
  }

  const self: Outbox = {
    async add(kind, path, body, opts = {}) {
      await load();
      const before = q;
      const id = uuid();
      const hold = opts.holdMs && opts.holdMs > 0 ? { holdUntil: d.now() + opts.holdMs } : {};
      q = compact(enqueue(q, { id, kind, path, body, createdAt: d.now(), tries: 0, state: 'waiting', ...hold }), sending);
      await persist(before);
      emit();
      void self.flush();
      return id;
    },
    changes: () => q,
    undoable: (id) => q.some((c) => c.id === id && c.state === 'waiting' && c.tries === 0 && c.id !== sending),
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    flush(force = false) {
      if (force) lastTry.clear();
      // a forced flush asked while one is under way (it may be about to fail) goes again once that one is done
      if (running && force) { const prev = running; running = prev.then(() => run()).finally(() => { running = null; }); return running; }
      running ??= run().finally(() => { running = null; });
      return running;
    },
    async discard(id) {
      await load();
      const before = q;
      q = discard(q, id);
      await persist(before);
      emit();
    },
    async retry(id) {
      await load();
      lastTry.delete(id);
      q = reopen(q, id);
      await persist(q);
      emit();
      await self.flush();
    },
    async clear() {
      q = [];
      lastTry.clear();
      await d.store.clear();
      emit();
    },
    load,
  };
  return self;
}
