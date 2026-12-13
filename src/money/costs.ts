// The costs the owner types (pure + a tiny store): weekly fixed costs, custom weekly rows, costs added by hand (parking,
// scales, repairs, other), a per-mile maintenance reserve, and the tolls paid on each load. Saved on this device (behind
// `CostStore`, so a bot store can be added); nothing here is guessed. The truck takes no DEF (owner, 2026-12-13).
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
  /** Tolls paid per load id ($). */
  tolls: Record<string, number>;
  /** Named weekly costs the owner added ($ per week each). */
  customWeekly: CustomCost[];
  /** One-off expenses (repairs, lumper …), each on a date ('YYYY-MM-DD'). */
  oneOffs: OneOffExpense[];
}

export interface CustomCost { id: string; name: string; usdPerWeek: number }
/** What a cost added by hand was for (docs/WEEKS_TRIPS_PLAN.md §4.7); absent reads as `other`. */
export type CostKind = 'parking' | 'scale' | 'repair' | 'other';
export const COST_KINDS: readonly CostKind[] = ['parking', 'scale', 'repair', 'other'];
export const COST_KIND_LABEL: Record<CostKind, string> = { parking: 'Parking', scale: 'Scale', repair: 'Repair', other: 'Other' };
/** A cost added by hand: counted once, in the week of its date, on no trip. */
export interface OneOffExpense { id: string; date: string; name: string; usd: number; kind?: CostKind }
/** The kind of a cost added by hand (absent: other). */
export const kindOf = (e: Pick<OneOffExpense, 'kind'>): CostKind => e.kind ?? 'other';

export const defaultCosts = (): CostSettings => ({ fixedWeekly: { truckPayment: 0, insurance: 0, permits: 0, iftaFee: 0, other: 0 }, maintPerMile: 0, tolls: {}, customWeekly: [], oneOffs: [] });

const usd = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= TRIP.costs.maxUsd ? x : null);

export function parseCosts(raw: unknown): CostSettings {
  const out = defaultCosts();
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  const fw = typeof r.fixedWeekly === 'object' && r.fixedWeekly !== null ? (r.fixedWeekly as Record<string, unknown>) : {};
  for (const k of FIXED_KEYS) out.fixedWeekly[k] = usd(fw[k]) ?? 0;
  out.maintPerMile = usd(r.maintPerMile) ?? 0;
  // a stored `defPerGal` (the DEF price of earlier versions) is ignored: the truck takes no DEF
  if (typeof r.tolls === 'object' && r.tolls !== null) for (const [id, v] of Object.entries(r.tolls)) { const n = usd(v); if (n !== null) out.tolls[id] = n; }
  if (Array.isArray(r.customWeekly)) {
    for (const x of r.customWeekly.slice(0, TRIP.costs.maxCustomRows)) {
      const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
      const v = usd(o.usdPerWeek);
      if (typeof o.id === 'string' && o.id && typeof o.name === 'string' && v !== null) out.customWeekly.push({ id: o.id, name: o.name.slice(0, TRIP.costs.maxNameLength), usdPerWeek: v });
    }
  }
  if (Array.isArray(r.oneOffs)) {
    for (const x of r.oneOffs.slice(0, TRIP.costs.maxOneOffs)) {
      const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
      const v = usd(o.usd);
      if (typeof o.id === 'string' && o.id && typeof o.name === 'string' && typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && v !== null) {
        const kind = COST_KINDS.find((k) => k === o.kind);
        out.oneOffs.push({ id: o.id, date: o.date, name: o.name.slice(0, TRIP.costs.maxNameLength), usd: v, ...(kind ? { kind } : {}) });
      }
    }
  }
  return out;
}

/** A weekly row for the truck mileage (an earlier Finance button made one); not counted once the per-mile rate is known. */
export const isMileageRow = (x: CustomCost): boolean => x.name.trim().toLowerCase() === 'truck mileage';
/** Everything typed per week, in dollars: the five fixed rows plus the custom rows (`perMileKnown`: minus a truck mileage row). */
export const weeklyFixedTotal = (c: CostSettings, perMileKnown = false): number =>
  FIXED_KEYS.reduce((t, k) => t + c.fixedWeekly[k], 0) + c.customWeekly.reduce((t, x) => t + (perMileKnown && isMileageRow(x) ? 0 : x.usdPerWeek), 0);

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
