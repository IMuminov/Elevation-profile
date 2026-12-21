// The loads the Telegram load-board bot saved: fetched after "Log in with Telegram", kept for every page that shows
// them (Money, Today, Trips). No DOM: the pages subscribe and draw. One request at a time.
import { parseFillups } from '../fuel/fillups';
import { sharedFillups, type FillupStore } from '../fuel/fillupStore';
import { applySettledFuel, applySettledLoads } from '../money/settled';
import { parseSettlements, sharedSettlements } from '../money/settlement';
import { linkStatementLoads } from '../money/statementLinks';
import { fetchLoadsData, LoadsError, type Load, type LoadsData } from './api';
import { loadAuth, saveAuth, type LoadsAuth } from './auth';
import type { FuelView } from './fuelService';
import { applyPending } from '../sync/applyPending';
import type { Outbox } from '../sync/outbox';

export interface LoadsStatus {
  /** `updating` while a request runs; `error` when the last one failed (the saved loads, if any, still show). */
  phase: 'idle' | 'updating' | 'updated' | 'error';
  /** "Updated 3:04 PM", "Not updated: …" or the error text; empty when there is nothing to say. */
  text: string;
  /** Why the login was dropped (the bot refused it); shown on the login screen. */
  loginNote: string;
  /** A Telegram login is saved on this device (read when asked: the login screen saves it outside the service). */
  loggedIn: boolean;
  /** When the bot last answered (epoch ms); null when it has not this session. */
  readAt: number | null;
  /** When the data shown was read from the bot (epoch ms); null when there is none. */
  asOf: number | null;
  /** The data shown is the copy kept on this device (the bot could not be reached, or has not answered yet). */
  stale: boolean;
}

export interface LoadsService {
  /** The loads as last read (empty when logged out or never reached). */
  current(): Load[];
  status(): LoadsStatus;
  /** The saved loads, fetching them first if this device has none yet (empty when logged out or unreachable). */
  ready(): Promise<Load[]>;
  /** Reads the bot now (sharing a request already under way); true when it answered. The fill-ups it holds go to the local store. */
  sync(): Promise<boolean>;
  /** Reads the bot now, sharing a read under way unless `fresh` (after a change was sent); when logged out it only clears the loads. */
  refresh(opts?: { fresh?: boolean }): Promise<void>;
  /**
   * Reads the bot unless a read began less than `minGapMs` ago (then shares or skips it): for a page opening or the app
   * coming back, so two pages, or a page and its poll, do not ask twice in a row.
   */
  refreshIfStale(minGapMs: number): Promise<void>;
  subscribe(fn: () => void): () => void;
}

export interface LoadsServiceDeps {
  /** Saved fuel estimates and their background job; the bot's estimates and the loads are handed to it. */
  fuel?: Pick<FuelView, 'hydrate' | 'setLoads'>;
  /** Where the bot's diesel fill-ups are kept on this device (default: the app's shared store). */
  fillups?: FillupStore;
  /** The bot's copy of the corrections, trip records and costs (`work`, Weeks Part 10) is handed to it on every read. */
  work?: { hydrate(work: unknown): void };
  /** The last good answer, kept on the device so the app opens with data and no signal (src/sync/shared.ts). */
  cache?: { load(): Promise<{ data: LoadsData; asOf: number } | null>; save(data: LoadsData, asOf: number): Promise<void>; clear(): Promise<void> };
  /** Changes made in the app that the bot does not have yet: shown in the loads at once. */
  outbox?: Pick<Outbox, 'changes' | 'subscribe'>;
  fetch?(auth: LoadsAuth, signal: AbortSignal): Promise<LoadsData>;
  now?(): Date;
}

export function createLoadsService(deps: LoadsServiceDeps = {}): LoadsService {
  const fetchData = deps.fetch ?? fetchLoadsData;
  const now = deps.now ?? (() => new Date());
  const fillupStore = deps.fillups ?? sharedFillups();
  const subs = new Set<() => void>();
  let loads: Load[] = [];
  /** The data as last read (or restored from the device's copy), before the waiting changes are applied. */
  let raw: LoadsData | null = null;
  let rawAsOf: number | null = null;
  let fromCopy = false;
  let reached = false;
  let status: Omit<LoadsStatus, 'loggedIn' | 'asOf' | 'stale'> = { phase: 'idle', text: '', loginNote: '', readAt: null };
  let startedAt: number | null = null;
  let ctl: AbortController | null = null;
  let inflight: Promise<void> | null = null;

  const emit = (): void => { for (const fn of [...subs]) fn(); };
  const set = (phase: LoadsStatus['phase'], text: string, loginNote = '', readAt = status.readAt): void => { status = { phase, text, loginNote, readAt }; emit(); };

  /** The loads to show: what was read, with the waiting changes applied (placeholders for loads still being read). */
  function recompute(): void {
    if (!raw) { loads = []; return; }
    const applied = deps.outbox ? applyPending(raw, deps.outbox.changes(), now()) : raw;
    loads = applySettledLoads(applied.loads, sharedSettlements().all());
  }
  deps.outbox?.subscribe(() => { if (raw) { recompute(); emit(); } });

  /** The copy kept on this device, shown until (and unless) the bot answers. */
  async function showCopy(): Promise<void> {
    if (!deps.cache || raw) return;
    const c = await deps.cache.load().catch(() => null);
    if (!c || raw || !loadAuth()) return; // the bot answered first, or the person logged out
    raw = c.data; rawAsOf = c.asOf; fromCopy = true;
    recompute();
    emit();
  }

  async function fetchAll(): Promise<void> {
    const auth = loadAuth();
    reached = false;
    if (!auth) { raw = null; rawAsOf = null; fromCopy = false; loads = []; void deps.cache?.clear().catch(() => undefined); set('idle', '', status.loginNote, null); return; }
    const copy = showCopy();
    ctl?.abort();
    const c = (ctl = new AbortController());
    startedAt = now().getTime();
    set('updating', 'Updating…');
    try {
      const data = await fetchData(auth, c.signal);
      if (c !== ctl) return; // a newer read started meanwhile: its answer is the one that counts
      raw = data; rawAsOf = now().getTime(); fromCopy = false;
      void deps.cache?.save(data, rawAsOf).catch(() => undefined);
      // the pay settlements first: what they charged and paid supersedes what was typed (src/money/settled.ts)
      if (data.settlements !== undefined) sharedSettlements().set(linkStatementLoads(parseSettlements(data.settlements), data.loads));
      const settled = sharedSettlements().all();
      recompute();
      const removed = new Set(Array.isArray(data.removedFuelups) ? data.removedFuelups.filter((x): x is string => typeof x === 'string') : []); // empty from an older bot
      if (data.fuelups !== undefined) fillupStore.merge(applySettledFuel(parseFillups(data.fuelups), settled, removed), now().toISOString(), removed); // an older bot has none to give
      reached = true;
      deps.fuel?.hydrate(data.fuel); // the bot's estimates first, so nothing it already has is calculated again
      deps.fuel?.setLoads(loads.filter((l) => !l.pending || !l.id.startsWith('pending-')));
      deps.work?.hydrate(data.work);
      const t = now();
      set('updated', `Updated ${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`, '', t.getTime());
    } catch (e) {
      if (c.signal.aborted) return;
      if (e instanceof LoadsError && e.kind === 'login') { saveAuth(null); raw = null; rawAsOf = null; fromCopy = false; loads = []; void deps.cache?.clear().catch(() => undefined); set('idle', '', e.message, null); return; }
      await copy; // no answer: what the device kept is shown (stale)
      const msg = e instanceof Error ? e.message : 'Could not load';
      set('error', loads.length ? `Not updated: ${msg}` : msg);
    }
  }
  // `fresh`: a read started before now may predate a change just sent (its answer would undo it), so start a new one
  const refresh = (opts?: { fresh?: boolean }): Promise<void> => {
    if (inflight && opts?.fresh !== true) return inflight;
    const p: Promise<void> = fetchAll().finally(() => { if (inflight === p) inflight = null; });
    inflight = p;
    return p;
  };

  return {
    current: () => loads,
    status: () => ({ ...status, loggedIn: loadAuth() !== null, asOf: rawAsOf, stale: raw !== null && (fromCopy || status.phase === 'error') }),
    refresh,
    refreshIfStale(minGapMs) {
      if (inflight) return inflight;
      if (startedAt !== null && now().getTime() - startedAt < minGapMs && loadAuth()) return Promise.resolve();
      return refresh();
    },
    async ready() {
      if (!loads.length && loadAuth()) await refresh();
      return loads;
    },
    async sync() {
      if (loadAuth()) await refresh();
      return reached;
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}
