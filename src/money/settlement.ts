// The carrier's weekly pay settlements (driver pay statements), as the bot returns them in GET /api/loads → `settlements`.
// The figures are typed in on the bot (a private repo); nothing about them is in this bundle. Parsed strictly, kept in
// memory for the session (re-read with the loads). Pure parser + a tiny store.

export type DeductionKind = 'deposit' | 'insurance' | 'ifta' | 'eld' | 'fee' | 'rental' | 'mileage' | 'fuel' | 'toll' | 'other';
const KINDS: readonly DeductionKind[] = ['deposit', 'insurance', 'ifta', 'eld', 'fee', 'rental', 'mileage', 'fuel', 'toll', 'other'];

export interface SettlementLoad {
  loadNo: string; from: string; to: string; pickupDate: string; grossUsd: number; emptyMiles: number; paidUsd: number;
  /** The number printed on the statement, when the line was tied to an app load under another number. */
  printedLoadNo?: string;
}
export interface SettlementDeduction {
  type: string; description: string; kind: DeductionKind; usd: number; from?: string; to?: string;
  /** Truck mileage only: what the carrier charges per truck mile ($0.09 → miles = usd / rate). */
  ratePerMi?: number;
}
export interface SettlementFuel { date: string; city: string; state: string; gallons: number; retailUsd: number; invoiceUsd: number }
export interface SettlementToll { date: string; plaza: string; usd: number; loadNo: string | null }

export interface Settlement {
  id: string;
  statementDate: string;
  /** Monday … Sunday of the pay week ('YYYY-MM-DD'). */
  periodStart: string;
  periodEnd: string;
  checkDate: string;
  tariffPercent: number;
  earningsUsd: number;
  deductionsUsd: number;
  /** Pay received ahead of the statement and taken back on it: cash timing, not profit or cost ($0 so far). */
  advancesUsd: number;
  /** Reimbursements + other pay: money paid on top of the earnings ($0 so far). */
  otherPayUsd: number;
  netPayUsd: number;
  loads: SettlementLoad[];
  deductions: SettlementDeduction[];
  fuel: SettlementFuel[];
  tolls: SettlementToll[];
}

type Obj = Record<string, unknown>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const obj = (x: unknown): Obj | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Obj) : null);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown): string => (typeof x === 'string' ? x.slice(0, 120) : '');
const date = (x: unknown): string | null => (typeof x === 'string' && DATE.test(x) ? x : null);
const list = <T>(x: unknown, f: (o: Obj) => T | null): T[] =>
  (Array.isArray(x) ? x : []).map((v) => { const o = obj(v); return o ? f(o) : null; }).filter((v): v is T => v !== null);

function parseOne(o: Obj): Settlement | null {
  const id = str(o.id), start = date(o.periodStart), end = date(o.periodEnd);
  const earnings = num(o.earningsUsd), deductions = num(o.deductionsUsd), net = num(o.netPayUsd);
  if (!id || !start || !end || earnings === null || deductions === null || net === null) return null;
  return {
    id, periodStart: start, periodEnd: end,
    statementDate: date(o.statementDate) ?? end, checkDate: date(o.checkDate) ?? end,
    tariffPercent: num(o.tariffPercent) ?? 0, earningsUsd: earnings, deductionsUsd: deductions, netPayUsd: net,
    advancesUsd: num(o.advancesUsd) ?? 0,
    otherPayUsd: (num(o.reimbursementsUsd) ?? 0) + (num(o.otherPayUsd) ?? 0),
    loads: list(o.loads, (l) => {
      const loadNo = str(l.loadNo), gross = num(l.grossUsd), paid = num(l.paidUsd);
      return loadNo && gross !== null && paid !== null
        ? { loadNo, from: str(l.from), to: str(l.to), pickupDate: date(l.pickupDate) ?? start, grossUsd: gross, emptyMiles: num(l.emptyMiles) ?? 0, paidUsd: paid, ...(str(l.printedLoadNo) ? { printedLoadNo: str(l.printedLoadNo) } : {}) }
        : null;
    }),
    deductions: list(o.deductions, (d) => {
      const usd = num(d.usd);
      if (usd === null) return null;
      const kind = KINDS.includes(d.kind as DeductionKind) ? (d.kind as DeductionKind) : 'other';
      const from = date(d.from), to = date(d.to), rate = num(d.ratePerMi);
      return { type: str(d.type), description: str(d.description), kind, usd, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(rate !== null && rate > 0 ? { ratePerMi: rate } : {}) };
    }),
    fuel: list(o.fuel, (f) => {
      const d = date(f.date), gal = num(f.gallons), inv = num(f.invoiceUsd);
      return d && gal !== null && gal > 0 && inv !== null ? { date: d, city: str(f.city), state: str(f.state), gallons: gal, retailUsd: num(f.retailUsd) ?? inv, invoiceUsd: inv } : null;
    }),
    tolls: list(o.tolls, (t) => {
      const d = date(t.date), usd = num(t.usd);
      return d && usd !== null ? { date: d, plaza: str(t.plaza), usd, loadNo: str(t.loadNo) || null } : null;
    }),
  };
}

/** The bot's `settlements` → settlements newest first; anything unreadable is dropped. */
export function parseSettlements(raw: unknown): Settlement[] {
  return list(raw, parseOne).sort((a, b) => b.periodStart.localeCompare(a.periodStart));
}

/** A deduction's name as the statement prints it: the description, else the type. */
export const deductionName = (d: SettlementDeduction): string => d.description || d.type;

export interface SettlementStore { all(): Settlement[]; set(list: Settlement[]): void; subscribe(fn: () => void): () => void }

export function createSettlementStore(): SettlementStore {
  let items: Settlement[] = [];
  const subs = new Set<() => void>();
  return {
    all: () => items,
    set(next) { items = next; for (const fn of [...subs]) fn(); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
let shared: SettlementStore | null = null;
export const sharedSettlements = (): SettlementStore => (shared ??= createSettlementStore());
