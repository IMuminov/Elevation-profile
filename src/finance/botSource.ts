import { FINANCE } from '../config';
import { fetchResponse, HttpError } from '../util/http';
import { FinanceError } from './api';
import { botModel, type BotState } from './botModel';
import { createMemoryApi, iso } from './memory';

export interface BotConnection { url: string; token: string }

export function loadBotConnection(): BotConnection | null {
  try {
    const v = JSON.parse(localStorage.getItem(FINANCE.botStorageKey) ?? 'null') as Partial<BotConnection> | null;
    return v && typeof v.url === 'string' && typeof v.token === 'string' ? { url: v.url, token: v.token } : null;
  } catch { return null; }
}
export function saveBotConnection(c: BotConnection | null): void {
  try { if (c) localStorage.setItem(FINANCE.botStorageKey, JSON.stringify(c)); else localStorage.removeItem(FINANCE.botStorageKey); } catch { /* storage unavailable */ }
}
/** https origin of the bot Worker, or null. */
export function normalizeBotUrl(text: string): string | null {
  try { const u = new URL(text.trim()); return u.protocol === 'https:' ? u.origin : null; } catch { return null; }
}

/** The link the bot sends on /website: `#bot=<address>&token=<read token>` (after "#", so it never reaches a server). */
export function parseBotLink(hash: string): BotConnection | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const url = normalizeBotUrl(p.get('bot') ?? '');
  const token = (p.get('token') ?? '').trim();
  return url && /^[\w-]{32,}$/.test(token) ? { url, token } : null;
}

/** Why a bot address could not be reached, naming the right address when another one was entered. */
export function unreachableMessage(url: string): string {
  const known = FINANCE.botDefaultUrl;
  return url === known
    ? 'Could not reach the bot. Check your connection and try again.'
    : `Could not reach ${url}. Your bot's address is ${known} (the Cloudflare Worker is named weekly-net, not load-profit-bot).`;
}

export async function fetchBotState(c: BotConnection, signal?: AbortSignal): Promise<{ state: BotState | null; writer: string }> {
  try {
    const res = await fetchResponse(`${c.url}${FINANCE.botReadPath}`, { signal, timeoutMs: FINANCE.requestTimeoutMs, retries: 1, headers: { Authorization: `Bearer ${c.token}` } });
    return (await res.json()) as { state: BotState | null; writer: string };
  } catch (e) {
    if (e instanceof HttpError) {
      let j: { message?: string } = {};
      try { j = (await e.response?.json()) as typeof j; } catch { /* not JSON */ }
      const msg = e.status === 401 ? 'The read token is wrong. Check it in Connect your bot.'
        : e.status === 404 ? 'The bot does not have the Finance read endpoint yet. Deploy the latest bot version.'
        : j.message ?? `The bot answered ${e.status}.`;
      throw new FinanceError(e.status, 'bot_error', msg);
    }
    if (signal?.aborted) throw e;
    throw new FinanceError(0, 'unreachable', unreachableMessage(c.url));
  }
}

/** Real data from the Telegram bot's storage. Read-only: the current bot keeps no expenses or fuel estimates. */
export function createBotApi(c: BotConnection, today = () => iso(new Date())) {
  return createMemoryApi(async (signal) => botModel((await fetchBotState(c, signal)).state, today()), {
    readOnly: 'Read-only for now: the bot\'s current storage only keeps loads and week totals. Expenses and fuel estimates can be saved after the D1 switch.',
  });
}
