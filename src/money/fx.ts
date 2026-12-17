// US dollar → Uzbek so'm: the rate of the day from the Central Bank of Uzbekistan (else a fallback source), kept on this
// device and fetched again once the saved one is from an earlier day. Parsers and staleness are pure; the service takes
// its fetch, storage and clock injected.
import { FX } from '../config';
import { fetchJson } from '../util/http';

export interface FxRate {
  /** So'm for one US dollar. */
  uzsPerUsd: number;
  /** The day the source quotes the rate for (yyyy-mm-dd). */
  date: string;
  source: 'CBU' | 'ER-API';
  /** When this device fetched it (epoch ms). */
  fetchedAt: number;
}

const sane = (n: number): boolean => Number.isFinite(n) && n >= FX.sane.min && n <= FX.sane.max;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isoDay = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The bank's answer: an array with the USD row; `Rate` is a string, `Date` is dd.mm.yyyy. */
export function parseCbu(json: unknown, fetchedAt: number): FxRate | null {
  if (!Array.isArray(json)) return null;
  const row: unknown = json.find((r: unknown) => isRecord(r) && r.Ccy === 'USD');
  if (!isRecord(row)) return null;
  const nominal = Number(row.Nominal ?? 1) || 1;
  const rate = Number(row.Rate) / nominal;
  const m = typeof row.Date === 'string' ? /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(row.Date) : null;
  if (!sane(rate)) return null;
  return { uzsPerUsd: rate, date: m ? `${m[3]}-${m[2]}-${m[1]}` : isoDay(fetchedAt), source: 'CBU', fetchedAt };
}

/** The fallback's answer: `{ result: 'success', rates: { UZS }, time_last_update_unix }`. */
export function parseErApi(json: unknown, fetchedAt: number): FxRate | null {
  if (!isRecord(json) || json.result !== 'success' || !isRecord(json.rates)) return null;
  const rate = Number(json.rates.UZS);
  if (!sane(rate)) return null;
  const at = typeof json.time_last_update_unix === 'number' ? json.time_last_update_unix * 1000 : fetchedAt;
  return { uzsPerUsd: rate, date: isoDay(at), source: 'ER-API', fetchedAt };
}

/** A saved rate, checked; null when missing or damaged. */
export function parseSaved(raw: string | null): FxRate | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRecord(v) || typeof v.uzsPerUsd !== 'number' || !sane(v.uzsPerUsd) || typeof v.date !== 'string' || typeof v.fetchedAt !== 'number') return null;
    return { uzsPerUsd: v.uzsPerUsd, date: v.date, source: v.source === 'ER-API' ? 'ER-API' : 'CBU', fetchedAt: v.fetchedAt };
  } catch { return null; }
}

/** Fetch again when there is no rate or it was fetched on an earlier day (device time). */
export const isStale = (r: FxRate | null, now: number): boolean => r === null || isoDay(r.fetchedAt) !== isoDay(now);

export interface FxDeps {
  getJson(url: string): Promise<unknown>;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  now(): number;
}

export interface FxService {
  /** The rate on hand (maybe yesterday's while today's loads); null before the first fetch ever succeeds. */
  get(): FxRate | null;
  /** Fetch when stale (or always with `force`); resolves to the rate on hand. Never throws. */
  refresh(force?: boolean): Promise<FxRate | null>;
  subscribe(fn: () => void): () => void;
}

export function createFxService(deps: FxDeps): FxService {
  let rate = parseSaved(deps.storage.getItem(FX.storageKey));
  let inFlight: Promise<FxRate | null> | null = null;
  const subs = new Set<() => void>();
  const tryUrl = async (url: string, parse: (j: unknown, at: number) => FxRate | null): Promise<FxRate | null> => {
    try { return parse(await deps.getJson(url), deps.now()); } catch { return null; }
  };
  return {
    get: () => rate,
    refresh(force = false) {
      if (!force && !isStale(rate, deps.now())) return Promise.resolve(rate);
      inFlight ??= (async () => {
        const got = (await tryUrl(FX.cbuUrl, parseCbu)) ?? (await tryUrl(FX.fallbackUrl, parseErApi));
        if (got) {
          rate = got;
          try { deps.storage.setItem(FX.storageKey, JSON.stringify(got)); } catch { /* storage full or blocked: keep it in memory */ }
          subs.forEach((f) => f());
        }
        inFlight = null;
        return rate;
      })();
      return inFlight;
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

let shared: FxService | null = null;
/** The app's one rate service (localStorage, the real network). */
export function sharedFx(): FxService {
  shared ??= createFxService({ getJson: (url) => fetchJson<unknown>(url, { timeoutMs: FX.timeoutMs, retries: 1 }), storage: localStorage, now: () => Date.now() });
  return shared;
}

/** `8,166K`: the amount in so'm, in whole thousands with K (under a thousand: as it is). A negative amount keeps its sign in front. */
export function formatUzs(n: number): string {
  // in thousands with K and no "UZS" (owner, 2026-12-17: 8,166,000 → "8,166K"); under a thousand as it is
  const v = Math.round(Math.abs(n));
  const k = Math.round(v / 1000);
  return `${n < 0 && v > 0 ? '−' : ''}${v < 1000 ? String(v) : `${k.toLocaleString('en-US')}K`}`;
}
