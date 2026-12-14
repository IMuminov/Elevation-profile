// The app's one outbox and offline copy, wired to the device (IndexedDB), the bot and the connection. Nothing here runs
// until something asks for it; `startSync()` (main.ts) turns on the triggers.
import { parseFillups } from '../fuel/fillups';
import { sharedFillups } from '../fuel/fillupStore';
import { postChange, type LoadsData } from '../loads/api';
import { loadAuth } from '../loads/auth';
import { SYNC } from '../config';
import { applyPending, deletedFillupIds, targetId } from './applyPending';
import { createOutbox, type Outbox } from './outbox';
import { defaultStores } from './store';

const stores = defaultStores();
let box: Outbox | null = null;
let sentHandler: () => void = () => undefined;

/** Called once at the end of a flush that sent something (main.ts: re-read the loads). */
export const onOutboxSent = (fn: () => void): void => { sentHandler = fn; };

export function sharedOutbox(): Outbox {
  box ??= createOutbox({
    store: stores.changes,
    send: (c, auth) => postChange(c.path, c.body, auth),
    auth: loadAuth,
    now: () => Date.now(),
    online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    onSent: () => sentHandler(),
    onChangeSent: (c) => { if (c.kind === 'fuelup.delete') { const id = targetId(c.path); if (id) sharedFillups().forget(id); } },
  });
  return box;
}

/** The last good `GET /api/loads` answer, for the loads service (`cache` dependency). */
export const loadsCopy = {
  async load(): Promise<{ data: LoadsData; asOf: number } | null> {
    const v = await stores.kv.get<{ data?: LoadsData; asOf?: number }>(SYNC.loadsKey);
    return v && v.data && typeof v.asOf === 'number' && Array.isArray(v.data.loads) ? { data: v.data, asOf: v.asOf } : null;
  },
  save: (data: LoadsData, asOf: number): Promise<void> => stores.kv.set(SYNC.loadsKey, { data, asOf }),
  clear: (): Promise<void> => stores.kv.remove(SYNC.loadsKey),
};

/** Shows the waiting fill-ups in the lists (and hides the ones deleted in the app) until the bot has them. */
function overlayFillups(box: Outbox): void {
  const q = box.changes();
  const added = parseFillups(applyPending({ loads: [], fuelups: [] }, q, new Date()).fuelups);
  sharedFillups().overlay(added, deletedFillupIds(q));
}

let started = false;
/** Reads the saved changes, shows them, and sends them: now, when the connection returns, when the app comes to the front, and every minute. */
export function startSync(): void {
  if (started) return;
  started = true;
  const outbox = sharedOutbox();
  outbox.subscribe(() => overlayFillups(outbox));
  void outbox.load().then(() => outbox.flush());
  const tryNow = (force: boolean): void => { if (outbox.changes().some((c) => c.state === 'waiting')) void outbox.flush(force); };
  window.addEventListener('online', () => tryNow(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tryNow(true); });
  window.setInterval(() => tryNow(false), SYNC.flushEveryMs);
}
