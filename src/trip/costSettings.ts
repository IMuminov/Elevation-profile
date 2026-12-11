// The costs the owner types (PLAN Part 10.3, pure + a tiny store): weekly fixed costs, a per-mile maintenance reserve, DEF
// price, and the tolls paid on each load. Saved on this device; nothing here is guessed except the DEF fallbacks.
import { TRIP } from '../config';
import type { KeyValueStorage } from '../truck/state/truckStore';

export const FIXED_KEYS = ['truckPayment', 'insurance', 'permits', 'iftaFee', 'other'] as const;
export type FixedKey = (typeof FIXED_KEYS)[number];
export const FIXED_LABEL: Record<FixedKey, string> = {
  truckPayment: 'Truck payment', insurance: 'Insurance', permits: 'Permits and plates', iftaFee: 'IFTA fee paid to the carrier', other: 'Other weekly costs',
};

export interface CostSettings {
  /** $ per week. */
  fixedWeekly: Record<FixedKey, number>;
  /** Maintenance reserve ($ per mile driven). */
  maintPerMile: number;
  /** DEF price ($/gal); null = the assumed price. */
  defPerGal: number | null;
  /** Tolls paid per load id ($). */
  tolls: Record<string, number>;
}

export const defaultCosts = (): CostSettings => ({ fixedWeekly: { truckPayment: 0, insurance: 0, permits: 0, iftaFee: 0, other: 0 }, maintPerMile: 0, defPerGal: null, tolls: {} });

const usd = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= TRIP.costs.maxUsd ? x : null);

export function parseCosts(raw: unknown): CostSettings {
  const out = defaultCosts();
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  const fw = typeof r.fixedWeekly === 'object' && r.fixedWeekly !== null ? (r.fixedWeekly as Record<string, unknown>) : {};
  for (const k of FIXED_KEYS) out.fixedWeekly[k] = usd(fw[k]) ?? 0;
  out.maintPerMile = usd(r.maintPerMile) ?? 0;
  out.defPerGal = usd(r.defPerGal);
  if (typeof r.tolls === 'object' && r.tolls !== null) for (const [id, v] of Object.entries(r.tolls)) { const n = usd(v); if (n !== null) out.tolls[id] = n; }
  return out;
}

/** A box's text → dollars: "" = none (null), "1,200" and "$1200" read, anything else (negative, text) is an error. */
export function parseUsd(text: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '');
  if (t === '') return { ok: true, value: null };
  const v = Number(t);
  if (!Number.isFinite(v) || v < 0) return { ok: false, error: 'Enter a dollar amount, 0 or more.' };
  if (v > TRIP.costs.maxUsd) return { ok: false, error: `Enter at most $${TRIP.costs.maxUsd.toLocaleString('en-US')}.` };
  return { ok: true, value: v };
}

export interface CostStore { get(): CostSettings; set(next: CostSettings): void; subscribe(fn: () => void): () => void }

export function createCostStore(storage: KeyValueStorage | null): CostStore {
  let state = defaultCosts();
  try { if (storage) state = parseCosts(JSON.parse(storage.getItem(TRIP.costs.storageKey) ?? 'null')); } catch { state = defaultCosts(); }
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      state = parseCosts(next);
      try { storage?.setItem(TRIP.costs.storageKey, JSON.stringify(state)); } catch { /* private mode / quota: kept this session */ }
      for (const fn of [...subs]) fn();
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
let shared: CostStore | null = null;
export const sharedCostStore = (): CostStore => (shared ??= createCostStore(typeof localStorage === 'undefined' ? null : localStorage));
