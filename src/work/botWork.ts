// The bot's copy of what this app derives and the owner corrects (docs/WEEKS_TRIPS_PLAN.md §5.3, Part 10; load-board-bot
// src/work.js and src/facts.js): hand corrections, trip enrichment, costs with the mileage log, day facts. Every call
// goes through `util/http`. A bot without these calls answers 404 (`BotWorkError` kind `missing`): everything then
// stays on this device.
import { LOADS, TRIP } from '../config';
import { authHeader, type LoadsAuth } from '../loads/auth';
import { fetchResponse, HttpError } from '../util/http';

/** `missing`: the bot has no such call (older bot); `conflict`: costs changed elsewhere (`stored` holds the bot's copy). */
export class BotWorkError extends Error {
  constructor(public readonly kind: 'missing' | 'conflict' | 'login' | 'other', message: string, public readonly stored: unknown = null) {
    super(message);
    this.name = 'BotWorkError';
  }
}

/** One set of facts the bot keeps. */
export interface RemoteFacts { device: string; date: string; rows: number; madeAt: number }

async function call(path: string, auth: LoadsAuth, init: { method?: string; body?: BodyInit; type?: string; signal?: AbortSignal } = {}): Promise<Response> {
  const headers: Record<string, string> = { Authorization: authHeader(auth) };
  if (init.type) headers['Content-Type'] = init.type;
  try {
    // writes are not retried here: the sync tries again at its next run
    return await fetchResponse(`${LOADS.api}${path}`, { method: init.method ?? 'GET', body: init.body, headers, signal: init.signal, timeoutMs: TRIP.requestTimeoutMs, retries: init.method ? 0 : 1 });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    if (e instanceof HttpError) {
      let body: { message?: string; costs?: unknown } = {};
      try { body = (await e.response?.json()) as typeof body; } catch { /* not JSON */ }
      if (e.status === 404 || e.status === 405) throw new BotWorkError('missing', 'The bot does not keep this yet.');
      if (e.status === 409) throw new BotWorkError('conflict', body.message ?? 'Changed on another device.', body.costs ?? null);
      if (e.status === 401) throw new BotWorkError('login', 'Log in with Telegram again.');
      throw new BotWorkError('other', body.message ?? `The bot answered ${e.status}.`);
    }
    throw new BotWorkError('other', 'Could not reach the bot.');
  }
}
const postJson = async (path: string, auth: LoadsAuth, body: unknown, signal?: AbortSignal): Promise<unknown> =>
  (await call(path, auth, { method: 'POST', body: JSON.stringify(body), type: 'application/json', signal })).json();

/** A correction: the moments it has, and `clear` for those it has not (so the bot ends where this device is). */
export const postEdit = (auth: LoadsAuth, loadId: string, body: unknown, signal?: AbortSignal): Promise<unknown> =>
  postJson(`/work/edits/${encodeURIComponent(loadId)}`, auth, body, signal);
/** The moments the Trip Logger saw at a load's exact pins (bot 2026-12-16e: `POST /api/work/seen/:loadId`). */
export const postSeen = (auth: LoadsAuth, loadId: string, body: unknown, signal?: AbortSignal): Promise<unknown> =>
  postJson(`/work/seen/${encodeURIComponent(loadId)}`, auth, body, signal);
export const postEnrich = (auth: LoadsAuth, loadId: string, record: unknown, signal?: AbortSignal): Promise<unknown> =>
  postJson(`/work/enrich/${encodeURIComponent(loadId)}`, auth, record, signal);
/** Saves the costs and the mileage log; resolves to the bot's new copy `{ v, rev, costs, mileage }`. */
export const postCosts = async (auth: LoadsAuth, body: { v: 1; baseRev: number; costs: unknown; mileage: unknown }, signal?: AbortSignal): Promise<unknown> =>
  ((await postJson('/work/costs', auth, body, signal)) as { costs?: unknown }).costs ?? null;

/** Text → gzip bytes (plain bytes where the browser cannot compress: the bot reads both). */
export async function gzipText(text: string): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function putFacts(auth: LoadsAuth, facts: { deviceId: string; date: string }, signal?: AbortSignal): Promise<void> {
  const body = await gzipText(JSON.stringify(facts));
  await call(`/trip/facts/${encodeURIComponent(facts.deviceId)}/${facts.date}`, auth, { method: 'PUT', body: body as unknown as BodyInit, type: 'application/json', signal });
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** The bot's list of facts, read field by field. */
export function parseRemoteFacts(x: unknown): RemoteFacts[] {
  const list = isObj(x) && Array.isArray(x.facts) ? x.facts : [];
  return list.filter((f): f is RemoteFacts => isObj(f) && typeof f.device === 'string' && typeof f.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.date)
    && typeof f.rows === 'number' && Number.isFinite(f.rows) && typeof f.madeAt === 'number' && Number.isFinite(f.madeAt))
    .map((f) => ({ device: f.device, date: f.date, rows: f.rows, madeAt: f.madeAt }));
}
export async function listFacts(auth: LoadsAuth, range: { from?: string; to?: string } = {}, signal?: AbortSignal): Promise<RemoteFacts[]> {
  const q = new URLSearchParams();
  if (range.from) q.set('from', range.from);
  if (range.to) q.set('to', range.to);
  const s = q.toString();
  return parseRemoteFacts(await (await call(`/trip/facts${s ? `?${s}` : ''}`, auth, { signal })).json());
}
/** One day's facts as the bot keeps them (unchecked: `parseFacts` reads them). */
export async function getFacts(auth: LoadsAuth, device: string, date: string, signal?: AbortSignal): Promise<unknown> {
  return (await call(`/trip/facts/${encodeURIComponent(device)}/${date}`, auth, { signal })).json();
}
