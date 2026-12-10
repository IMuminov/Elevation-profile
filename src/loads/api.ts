// Reads the load-board bot's saved loads (GET /api/loads) and its username (GET /api/bot, for the login button).
import { LOADS } from '../config';
import { fetchResponse, HttpError } from '../util/http';
import { authHeader, type LoadsAuth } from './auth';

export interface Stop { when: string | null; address: string | null; zip: string | null }
export interface Load {
  id: string; loadNo: string | null; broker: string | null;
  pickup: Stop | null; delivery: Stop | null;
  miles: { deadhead: number | null; loaded: number | null; total: number | null };
  rate: number | null; weight: string | null; equipment: string | null; commodity: string | null;
  text?: string; addedAt?: string; updatedAt?: string;
}

/** kind 'login': log in with Telegram (again); 'other': show the message. */
export class LoadsError extends Error {
  constructor(public readonly kind: 'login' | 'other', message: string) { super(message); this.name = 'LoadsError'; }
}

async function get<T>(path: string, auth: LoadsAuth | null, signal?: AbortSignal): Promise<T> {
  try {
    const res = await fetchResponse(`${LOADS.api}${path}`, { signal, timeoutMs: LOADS.requestTimeoutMs, retries: 1, headers: auth ? { Authorization: authHeader(auth) } : {} });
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

export const fetchLoads = async (auth: LoadsAuth, signal?: AbortSignal): Promise<Load[]> => (await get<{ loads: Load[] }>('/loads', auth, signal)).loads;
export const fetchBotUsername = async (): Promise<string> => (await get<{ username: string }>('/bot', null)).username;
