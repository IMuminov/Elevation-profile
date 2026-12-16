// Reads the load-board bot's saved loads and fuel estimates (GET /api/loads, POST /api/loads/:id/fuel) and its username (GET /api/bot, for the login button).
import { LOADS } from '../config';
import { fetchResponse, HttpError } from '../util/http';
import { authHeader, type LoadsAuth } from './auth';

/** One stop as the bot read it. `street`/`city`/`state`/`issues` are missing on loads saved by an older bot (see `placeOf`). */
export interface Stop {
  when: string | null; address: string | null; zip: string | null;
  street?: string | null; city?: string | null; state?: string | null; issues?: string[];
  /** The exact point the bot found for this address (bot 2026-12-16d). Unchecked: read it only through `pinOf` (src/loads/pin.ts). */
  pin?: unknown;
}
export interface Load {
  id: string; loadNo: string | null; broker: string | null;
  pickup: Stop | null; delivery: Stop | null;
  miles: { deadhead: number | null; loaded: number | null; total: number | null };
  rate: number | null; weight: string | null; equipment: string | null; commodity: string | null;
  text?: string; addedAt?: string; updatedAt?: string;
  /** Set from a pay settlement (src/money/settled.ts): the statement's id, the rate typed before it, and its pay week's Monday. */
  settlementId?: string; typedRate?: number | null; settledWeek?: string;
  /** Picked up / Delivered tapped in the bot (Weeks Part 11), the same format as `addedAt`. Missing on older loads. */
  pickedUpAt?: string; deliveredAt?: string;
  /** A scale ticket's gross pounds (⚖️ Weight in the bot), when the bot carries one (Weeks Part 3, §4.5). */
  scaleLbs?: number;
  /** A change made in the app that the bot does not have yet (src/sync/applyPending.ts). */
  pending?: boolean;
}

/** kind 'login': log in with Telegram (again); 'other': show the message. */
export class LoadsError extends Error {
  constructor(public readonly kind: 'login' | 'other', message: string) { super(message); this.name = 'LoadsError'; }
}

async function call<T>(path: string, auth: LoadsAuth | null, signal?: AbortSignal, post?: unknown): Promise<T> {
  try {
    const headers: Record<string, string> = auth ? { Authorization: authHeader(auth) } : {};
    if (post !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetchResponse(`${LOADS.api}${path}`, {
      signal, timeoutMs: LOADS.requestTimeoutMs, retries: 1, headers,
      ...(post !== undefined ? { method: 'POST', body: JSON.stringify(post) } : {}),
    });
    return (await res.json()) as T;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e instanceof HttpError) {
      let msg = '';
      try { msg = ((await e.response?.json()) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
      throw new LoadsError(e.status === 401 ? 'login' : 'other', msg || `The bot answered ${e.status}.`);
    }
    throw new LoadsError('other', 'Could not reach the bot. Check your connection and try again.');
  }
}

const get = <T>(path: string, auth: LoadsAuth | null, signal?: AbortSignal): Promise<T> => call<T>(path, auth, signal);

/** The loads, the fuel estimates and the diesel fill-ups the bot has saved (`fuel` and `fuelups` are undefined on an older bot).
 *  `fuelups` is unchecked: src/fuel/fillups.ts parses it; `settlements` (the carrier's pay statements): src/money/settlement.ts. */
export interface LoadsData { loads: Load[]; fuel?: Record<string, unknown>; fuelups?: unknown; settlements?: unknown;
  /** What the app derives and the owner corrects (Weeks Part 10; src/work/sync.ts reads it); undefined on an older bot. */ work?: unknown;
  /** Ids of fill-ups deleted on any device or in the chat (the newest 200); undefined on a bot before 2026-12-16b. */ removedFuelups?: unknown }
export const fetchLoadsData = (auth: LoadsAuth, signal?: AbortSignal): Promise<LoadsData> => get<LoadsData>('/loads', auth, signal);
export const fetchLoads = async (auth: LoadsAuth, signal?: AbortSignal): Promise<Load[]> => (await fetchLoadsData(auth, signal)).loads;
export const fetchBotUsername = async (): Promise<string> => (await get<{ username: string }>('/bot', null)).username;

/** Saves a load's fuel estimate on the bot. `saved: false` means the bot already had one for the same addresses (`record`). */
export const postFuel = (auth: LoadsAuth, id: string, record: unknown, replace: boolean, signal?: AbortSignal): Promise<{ saved: boolean; record: unknown }> =>
  call(`/loads/${encodeURIComponent(id)}/fuel${replace ? '?replace=1' : ''}`, auth, signal, record);

/**
 * Exchanges the code from the bot's /app for a device login. A wrong, expired or used code throws `LoadsError('other')`
 * with the bot's own message; a 404 means the bot is older than the code login.
 */
export async function claimDevice(code: string, name: string, signal?: AbortSignal): Promise<LoadsAuth> {
  try {
    const res = await fetchResponse(`${LOADS.api}/device/claim`, {
      signal, timeoutMs: LOADS.requestTimeoutMs, retries: 0, method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name }),
    });
    const body = (await res.json()) as { token?: unknown };
    if (typeof body.token !== 'string' || !body.token) throw new LoadsError('other', 'The bot did not send a login. Try again.');
    return { kind: 'dev', value: body.token };
  } catch (e) {
    if (signal?.aborted || e instanceof LoadsError) throw e;
    if (e instanceof HttpError) {
      if (e.status === 404) throw new LoadsError('other', 'This needs a newer bot. Use the Telegram button for now.');
      let msg = '';
      try { msg = ((await e.response?.json()) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
      throw new LoadsError('other', msg || `The bot answered ${e.status}.`);
    }
    throw new LoadsError('other', 'Could not reach the bot. Check your connection and try again.');
  }
}

/** Sends one change from the outbox. Never throws: `status` is null when the bot could not be reached. */
export async function postChange(path: string, body: unknown, auth: LoadsAuth, signal?: AbortSignal): Promise<{ status: number | null; message: string }> {
  try {
    const res = await fetchResponse(`${LOADS.api}${path}`, {
      signal, timeoutMs: LOADS.requestTimeoutMs, retries: 0, method: 'POST',
      headers: { Authorization: authHeader(auth), 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
    });
    return { status: res.status, message: '' };
  } catch (e) {
    if (e instanceof HttpError) {
      let message = '';
      try { message = ((await e.response?.json()) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
      return { status: e.status, message };
    }
    return { status: null, message: '' };
  }
}
