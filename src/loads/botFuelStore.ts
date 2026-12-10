// Fuel estimates kept on the load-board bot, so every device shows the same number (PLAN D1 = a). The device keeps a
// local copy (LocalFuelStore) for instant display and offline use; the bot is the shared truth:
//  - `hydrate` (after every GET /api/loads) takes the bot's records over the local ones, and uploads local records the
//    bot does not have yet (estimates made before this existed, or while offline);
//  - `put` saves locally first, then on the bot; if the bot already had an estimate for the same addresses (another
//    device was first) its record is adopted.
import type { LoadsAuth } from './auth';
import { parseFuelRecord, type FuelRecord } from './fuelRecord';
import type { FuelStore, LocalFuelStore } from './fuelStore';

export interface BotFuelDeps {
  auth(): LoadsAuth | null;
  send(auth: LoadsAuth, id: string, record: FuelRecord, replace: boolean): Promise<{ saved: boolean; record: unknown }>;
}

export class BotFuelStore implements FuelStore {
  /** Records the bot has not confirmed yet (id → whether it must replace). Kept in memory; retried at the next hydrate. */
  private pending = new Map<string, boolean>();
  private supported = false;
  private flushing: Promise<void> = Promise.resolve();

  constructor(private readonly local: LocalFuelStore, private readonly bot: BotFuelDeps) {}

  get(id: string): FuelRecord | null { return this.local.get(id); }
  all(): ReadonlyMap<string, FuelRecord> { return this.local.all(); }
  subscribe(fn: () => void): () => void { return this.local.subscribe(fn); }

  async put(r: FuelRecord, opts: { replace?: boolean } = {}): Promise<boolean> {
    const saved = await this.local.put(r, opts);
    if (saved) {
      this.pending.set(r.loadId, (this.pending.get(r.loadId) ?? false) || !!opts.replace);
      void this.flush();
    }
    return saved;
  }

  /** `remote` is the `fuel` object of GET /api/loads; undefined when the bot has no fuel storage (nothing is uploaded then). */
  hydrate(remote: Record<string, unknown> | undefined): void {
    this.supported = remote !== undefined;
    if (!remote) return;
    const theirs = new Map<string, FuelRecord>();
    for (const [id, v] of Object.entries(remote)) {
      const r = parseFuelRecord(v);
      if (r && r.loadId === id) theirs.set(id, r);
    }
    // the bot wins, except for a change of ours it has not accepted yet
    this.local.merge([...theirs.values()].filter((r) => !this.pending.has(r.loadId)));
    for (const id of this.local.all().keys()) {
      if (!theirs.has(id) && !this.pending.has(id)) this.pending.set(id, false);
    }
    void this.flush();
  }

  /** Sends the pending records one after the other; a failure keeps them for the next hydrate. */
  flush(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      const auth = this.bot.auth();
      if (!auth || !this.supported) return;
      for (const [id, replace] of [...this.pending]) {
        const r = this.local.get(id);
        if (!r) { this.pending.delete(id); continue; }
        try {
          const res = await this.bot.send(auth, id, r, replace);
          this.pending.delete(id);
          const theirs = res.saved ? null : parseFuelRecord(res.record);
          if (theirs && JSON.stringify(theirs) !== JSON.stringify(r)) this.local.merge([theirs]);
        } catch {
          return; // offline or the bot said no: try again later
        }
      }
    });
    return this.flushing;
  }
}
