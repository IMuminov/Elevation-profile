// Reads recorded days from the load-board bot (load-board-bot src/trip.js; docs/trip-logger/UPLOAD.md → Receiver).
// A day is read in "raw" mode: the list of stored objects, each fetched as stored and merged here. Merging a whole
// driving day on the Worker costs more CPU than Cloudflare's free plan allows (DECISIONS 2026-12-11, Trip Part 2).
import { TRIP } from '../config';
import { authHeader, type LoadsAuth } from '../loads/auth';
import { fetchResponse, HttpError } from '../util/http';
import { mergeDayRows, parseBotDayObjects, parseBotDays, parseColumnar, recordedDay, type BotDayInfo, type DayRows } from './parse';
import type { RecordedDay } from './types';

/** kind 'login': log in with Telegram again (on the Loads page); 'setup': the bot has no trip storage yet. */
export class TripBotError extends Error {
  constructor(public readonly kind: 'login' | 'setup' | 'other', message: string) { super(message); this.name = 'TripBotError'; }
}

async function get(path: string, auth: LoadsAuth, signal?: AbortSignal): Promise<unknown> {
  try {
    const res = await fetchResponse(`${TRIP.api}${path}`, { signal, timeoutMs: TRIP.requestTimeoutMs, retries: 1, headers: { Authorization: authHeader(auth) } });
    return (await res.json()) as unknown;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e instanceof HttpError) {
      let msg = '';
      try { msg = ((await e.response?.json()) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
      if (e.status === 401) throw new TripBotError('login', 'Log in with Telegram again on the Loads page.');
      if (e.status === 503) throw new TripBotError('setup', msg || 'The bot has no trip storage set up yet.');
      throw new TripBotError('other', msg || `The bot answered ${e.status}.`);
    }
    if (e instanceof TripBotError) throw e;
    throw new TripBotError('other', 'Could not reach the bot. Check your connection and try again.');
  }
}

/** The local zone of this device (the bot cuts days at its midnight). */
export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** The days the phone has uploaded, newest first. */
export async function fetchBotDays(auth: LoadsAuth, tz = deviceZone(), signal?: AbortSignal): Promise<BotDayInfo[]> {
  return parseBotDays(await get(`/days?tz=${encodeURIComponent(tz)}`, auth, signal)).days;
}

/** Runs `fn` over `items`, at most `n` at a time, keeping the order. */
async function inOrder<T, R>(items: readonly T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/** One local day from the bot (the device with the most points that day unless `device` is given). */
export async function fetchBotDay(auth: LoadsAuth, date: string, opts: { tz?: string; device?: string; signal?: AbortSignal } = {}): Promise<RecordedDay> {
  const tz = opts.tz ?? deviceZone();
  const q = `tz=${encodeURIComponent(tz)}${opts.device ? `&device=${encodeURIComponent(opts.device)}` : ''}&raw=1`;
  const head = parseBotDayObjects(await get(`/day/${encodeURIComponent(date)}?${q}`, auth, opts.signal));
  // oldest upload first, so a later copy of a row wins in the merge (as on the bot)
  const sets: DayRows[] = await inOrder(head.keys, TRIP.objectConcurrency, async (key) =>
    parseColumnar(await get(`/object?key=${encodeURIComponent(key)}`, auth, opts.signal)));
  return recordedDay(head.date, head.device, 'bot', head.tz ?? tz, mergeDayRows(sets, head.from, head.to));
}
