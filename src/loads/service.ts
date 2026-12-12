// The loads the Telegram load-board bot saved: fetched after "Log in with Telegram", kept for every page that shows
// them (Money, Today, Trips). No DOM: the pages subscribe and draw. One request at a time.
import { parseFillups } from '../fuel/fillups';
import { sharedFillups, type FillupStore } from '../fuel/fillupStore';
import { applySettledFuel, applySettledLoads } from '../money/settled';
import { parseSettlements, sharedSettlements } from '../money/settlement';
import { fetchLoadsData, LoadsError, type Load, type LoadsData } from './api';
import { loadAuth, saveAuth, type LoadsAuth } from './auth';
import type { FuelView } from './fuelService';

export interface LoadsStatus {
  /** `updating` while a request runs; `error` when the last one failed (the saved loads, if any, still show). */
  phase: 'idle' | 'updating' | 'updated' | 'error';
  /** "Updated 3:04 PM", "Not updated: …" or the error text; empty when there is nothing to say. */
  text: string;
  /** Why the login was dropped (the bot refused it); shown on the login screen. */
  loginNote: string;
}

export interface LoadsService {
  /** The loads as last read (empty when logged out or never reached). */
  current(): Load[];
  status(): LoadsStatus;
  /** The saved loads, fetching them first if this device has none yet (empty when logged out or unreachable). */
  ready(): Promise<Load[]>;
  /** Reads the bot now (sharing a request already under way); true when it answered. The fill-ups it holds go to the local store. */
  sync(): Promise<boolean>;
  /** Reads the bot now; when logged out it only clears the loads. */
  refresh(): Promise<void>;
  subscribe(fn: () => void): () => void;
}

export interface LoadsServiceDeps {
  /** Saved fuel estimates and their background job; the bot's estimates and the loads are handed to it. */
  fuel?: Pick<FuelView, 'hydrate' | 'setLoads'>;
  /** Where the bot's diesel fill-ups are kept on this device (default: the app's shared store). */
  fillups?: FillupStore;
  fetch?(auth: LoadsAuth, signal: AbortSignal): Promise<LoadsData>;
  now?(): Date;
}

export function createLoadsService(deps: LoadsServiceDeps = {}): LoadsService {
  const fetchData = deps.fetch ?? fetchLoadsData;
  const now = deps.now ?? (() => new Date());
  const fillupStore = deps.fillups ?? sharedFillups();
  const subs = new Set<() => void>();
  let loads: Load[] = [];
  let reached = false;
  let status: LoadsStatus = { phase: 'idle', text: '', loginNote: '' };
  let ctl: AbortController | null = null;
  let inflight: Promise<void> | null = null;

  const emit = (): void => { for (const fn of [...subs]) fn(); };
  const set = (phase: LoadsStatus['phase'], text: string, loginNote = ''): void => { status = { phase, text, loginNote }; emit(); };

  async function fetchAll(): Promise<void> {
    const auth = loadAuth();
    reached = false;
    if (!auth) { loads = []; set('idle', '', status.loginNote); return; }
    ctl?.abort();
    const c = (ctl = new AbortController());
    set('updating', 'Updating…');
    try {
      const data = await fetchData(auth, c.signal);
      // the pay settlements first: what they charged and paid supersedes what was typed (src/money/settled.ts)
      if (data.settlements !== undefined) sharedSettlements().set(parseSettlements(data.settlements));
      const settled = sharedSettlements().all();
      loads = applySettledLoads(data.loads, settled);
      if (data.fuelups !== undefined) fillupStore.merge(applySettledFuel(parseFillups(data.fuelups), settled), now().toISOString()); // an older bot has none to give
      reached = true;
      deps.fuel?.hydrate(data.fuel); // the bot's estimates first, so nothing it already has is calculated again
      deps.fuel?.setLoads(loads);
      set('updated', `Updated ${now().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`);
    } catch (e) {
      if (c.signal.aborted) return;
      if (e instanceof LoadsError && e.kind === 'login') { saveAuth(null); loads = []; set('idle', '', e.message); return; }
      const msg = e instanceof Error ? e.message : 'Could not load';
      set('error', loads.length ? `Not updated: ${msg}` : msg);
    }
  }
  const refresh = (): Promise<void> => (inflight ??= fetchAll().finally(() => { inflight = null; }));

  return {
    current: () => loads,
    status: () => status,
    refresh,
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
