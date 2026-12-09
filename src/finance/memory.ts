// In-memory Finance engine with the same rules as the server (counted/superseded entries, week and month periods,
// legacy summary weeks shown apart). Used for the sample preview and for reading the Telegram bot's stored data.
import { FinanceError, type PeriodQuery } from './api';
import type { Category, Entry, ExpenseBody, FuelEstimateBody, FuelEstimateRow, LegacyWeek, LoadDetail, LoadRow, Page, Period, Summary } from './types';

export const REV: Category[] = ['freight_revenue', 'adjustment'];
export const EXP: Category[] = ['fuel', 'toll', 'company_fee', 'truck_mileage', 'fixed', 'other_expense'];
const GROUPS: Record<string, Category[]> = { revenue: REV, expenses: EXP, deposits: ['deposit'] };

export interface MemWeek { id: string; start: string; end: string | null; status: 'open' | 'closed'; legacy?: LegacyWeek }
export type MemLoad = LoadRow & { pu_when: string | null; del_when: string | null; miles_source: string | null };
export interface MemModel { today: string; weeks: MemWeek[]; loads: MemLoad[]; entries: Entry[]; fuel: Record<string, FuelEstimateRow[]> }

export const iso = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number): string => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const monthRange = (s: string) => {
  const [y, m] = s.split('-').map(Number) as [number, number];
  return { start: `${y}-${String(m).padStart(2, '0')}-01`, end: iso(new Date(Date.UTC(y, m, 0))) };
};
const TZ = 'America/New_York';

export interface MemoryOptions {
  /** Read-only sources refuse writes with this message. */
  readOnly?: string;
}

export function createMemoryApi(getModel: (signal?: AbortSignal) => Promise<MemModel>, opts: MemoryOptions = {}) {
  let seq = 0;
  const id = (p: string) => `${p}:${Date.now().toString(36)}${++seq}`;
  const refuse = (): never => { throw new FinanceError(403, 'read_only', opts.readOnly ?? 'Read-only'); };

  const resolved = (m: MemModel): Entry[] => {
    const live = m.entries.filter((e) => !e.voided_at);
    const sup = new Set(live.map((e) => e.supersedes_id).filter(Boolean));
    const periodFuel = live.some((e) => e.category === 'fuel' && e.status === 'actual' && !e.load_id);
    return m.entries.map((e) => {
      const why = e.voided_at ? 'voided' : sup.has(e.id) ? 'replaced by a later entry'
        : periodFuel && e.category === 'fuel' && e.status === 'estimated' ? 'replaced by fuel purchases for the period' : null;
      return { ...e, counted: why === null, why };
    });
  };
  const weekAt = (m: MemModel, a: string) =>
    m.weeks.find((w) => a >= w.start && (w.end === null || a <= w.end)) ?? null;

  function period(m: MemModel, p: PeriodQuery): Period {
    const a = p.anchor ?? m.today;
    if (p.kind === 'month') {
      const r = monthRange(a);
      return { kind: 'month', anchor: a, start: r.start, end: r.end, week_id: null, status: null, today: m.today, prev_anchor: addDays(r.start, -1), next_anchor: addDays(r.end, 1), timezone: TZ };
    }
    const sorted = [...m.weeks].sort((x, y) => (x.start < y.start ? -1 : 1));
    const w = weekAt(m, a);
    const ref = w ? w.start : a;
    const prev = sorted.filter((x) => x.start < ref).at(-1) ?? null;
    const next = sorted.find((x) => x.start > ref) ?? null;
    return {
      kind: 'week', anchor: a, start: w?.start ?? a, end: w ? w.end : a, week_id: w?.id ?? null, status: w?.status ?? null, today: m.today,
      prev_anchor: prev ? prev.end ?? prev.start : null, next_anchor: next ? next.start : null, timezone: TZ,
    };
  }
  const inPeriod = (pd: Period, weekId: string, date: string | null) =>
    pd.kind === 'week' ? weekId === pd.week_id : date !== null && date >= pd.start && date <= (pd.end ?? pd.start);
  function decorate<T extends LoadRow>(l: T, all: Entry[]): T {
    const mine = all.filter((e) => e.load_id === l.id && e.counted);
    const rev = mine.filter((e) => REV.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
    const cost = mine.filter((e) => !REV.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
    const f = mine.find((e) => e.category === 'fuel');
    const pending: string[] = [];
    if (l.rate_cents == null) pending.push('Rate pending');
    if (l.miles == null) pending.push('Miles missing');
    return { ...l, revenue_cents: rev, costs_cents: cost, net_cents: rev - cost, pending,
      fuel_basis: f ? (f.source === 'route_estimate' ? 'route' : f.status === 'actual' ? 'actual' : 'mileage') : null };
  }
  const scope = (m: MemModel, p: PeriodQuery) => {
    const pd = period(m, p);
    const all = resolved(m);
    const refs = new Map(m.loads.map((l) => [l.id, l]));
    const es = all.filter((e) => inPeriod(pd, e.week_id, e.posting_date))
      .map((e) => ({ ...e, load_ref: e.load_id ? refs.get(e.load_id)?.load_ref ?? null : null, broker: e.load_id ? refs.get(e.load_id)?.broker ?? null : null }));
    const ls = m.loads.filter((l) => inPeriod(pd, l.week_id, l.delivery_date ?? l.week.start_date)).map((l) => decorate(l, all));
    const legacy = m.weeks.filter((w) => w.legacy && (pd.kind === 'week' ? w.id === pd.week_id : w.end !== null && w.end >= pd.start && w.end <= (pd.end ?? pd.start))).map((w) => w.legacy as LegacyWeek);
    return { pd, es, ls, legacy };
  };
  const page = <T>(items: T[], pd: Period): Page<T> => ({ items, next_cursor: null, total: items.length, period: pd });
  const csvCell = (v: unknown) => { const s = String(v ?? ''); const g = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(g) ? `"${g.replace(/"/g, '""')}"` : g; };
  let last: MemModel | null = null;
  const model = async (signal?: AbortSignal) => (last = await getModel(signal));

  return {
    available: async () => true,
    meta: async () => ({ categories: [], create_categories: [], timezone: TZ, defaults: { fuel_price: 4.3, fallback_mpg: 7.75 } }),
    period: async (p: PeriodQuery, signal?: AbortSignal) => period(await model(signal), p),
    async summary(p: PeriodQuery, signal?: AbortSignal): Promise<Summary> {
      const m = await model(signal);
      const { pd, es, ls, legacy } = scope(m, p);
      const c = es.filter((e) => e.counted);
      const sum = (cats: Category[]) => c.filter((e) => cats.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
      const by: Partial<Record<Category, number>> = {};
      for (const e of c) by[e.category] = (by[e.category] ?? 0) + e.amount_cents;
      const onlyLegacy = pd.kind === 'week' && legacy.length === 1 && ls.length === 0 && c.length === 0;
      const lw = legacy[0];
      const revenue = onlyLegacy && lw ? lw.gross_cents : sum(REV);
      const net = onlyLegacy && lw ? lw.net_cents : revenue - sum(EXP) - sum(['deposit']);
      const expenses = onlyLegacy && lw ? lw.gross_cents - lw.net_cents : sum(EXP);
      const est = c.filter((e) => e.status === 'estimated' && EXP.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
      return {
        period: pd, by_category: by, generated_at: new Date().toISOString(), summary_only: onlyLegacy,
        legacy: { weeks: legacy, excluded_from_totals: !onlyLegacy },
        totals: { revenue_cents: revenue, expenses_cents: expenses, deposits_cents: onlyLegacy ? 0 : sum(['deposit']), net_cents: net,
          estimated_cents: est, actual_cents: sum(EXP) - est, loads: onlyLegacy && lw ? lw.loads : ls.length,
          rate_pending: ls.filter((l) => l.rate_cents == null).length, miles: onlyLegacy && lw ? lw.miles : ls.reduce((s, l) => s + (l.miles ?? 0), 0) },
      };
    },
    async loads(p: PeriodQuery, o: { q?: string; cursor?: string } = {}, signal?: AbortSignal) {
      const { pd, ls } = scope(await model(signal), p);
      const q = (o.q ?? '').toLowerCase();
      return page(ls.filter((l) => !q || [l.load_ref, l.broker, l.pu_zip, l.del_zip].some((x) => (x ?? '').toLowerCase().includes(q)))
        .sort((a, b) => ((a.delivery_date ?? '9') < (b.delivery_date ?? '9') ? -1 : 1)), pd);
    },
    async transactions(p: PeriodQuery, o: { category?: string; group?: string; status?: string; q?: string; cursor?: string } = {}, signal?: AbortSignal) {
      const { pd, es } = scope(await model(signal), p);
      const q = (o.q ?? '').toLowerCase();
      return page(es.filter((e) => (!o.category || e.category === o.category) && (!o.group || (GROUPS[o.group] ?? []).includes(e.category))
        && (!o.status || e.status === o.status) && (!q || [e.description, e.load_ref, e.broker, e.category].some((x) => (x ?? '').toLowerCase().includes(q))))
        .sort((a, b) => (a.posting_date < b.posting_date ? 1 : a.posting_date > b.posting_date ? -1 : a.id < b.id ? -1 : 1)), pd);
    },
    async loadDetail(lid: string, signal?: AbortSignal): Promise<LoadDetail> {
      const m = await model(signal);
      const l = m.loads.find((x) => x.id === lid);
      if (!l) throw new FinanceError(404, 'not_found', 'This load is no longer in the bot (it may have been removed).');
      const all = resolved(m);
      const d = decorate(l, all);
      return { load: d, summary: d, entries: all.filter((e) => e.load_id === lid), fuel_estimates: m.fuel[lid] ?? [], history: [] };
    },
    async createExpense(b: ExpenseBody) {
      if (opts.readOnly || !last) return refuse();
      const m = last;
      const l = b.load_id ? m.loads.find((x) => x.id === b.load_id) : null;
      const wk = l ? l.week_id : b.week_id ?? weekAt(m, b.posting_date)?.id ?? m.weeks.find((w) => w.status === 'open')?.id ?? '';
      const e: Entry = { id: id('mem:e'), week_id: wk, load_id: l?.id ?? null, category: b.category, amount_cents: b.amount_cents, posting_date: b.posting_date,
        description: b.description ?? null, status: b.status, supersedes_id: b.supersedes_id ?? null, source: 'manual', revision: 1, voided_at: null, counted: true, why: null, derived: false };
      m.entries.push(e);
      return { entry: e, duplicate: false };
    },
    async editExpense(eid: string, b: { expected_revision: number; amount_cents?: number; posting_date?: string; description?: string; status?: string }) {
      if (opts.readOnly || !last) return refuse();
      const e = last.entries.find((x) => x.id === eid);
      if (!e) throw new FinanceError(404, 'not_found', 'Entry not found');
      if (b.amount_cents !== undefined) e.amount_cents = b.amount_cents;
      if (b.posting_date) e.posting_date = b.posting_date;
      if (b.description !== undefined) e.description = b.description;
      if (b.status === 'estimated' || b.status === 'actual') e.status = b.status;
      e.revision = (e.revision ?? 1) + 1;
      return { entry: e };
    },
    async voidExpense(eid: string) {
      if (opts.readOnly || !last) return refuse();
      const e = last.entries.find((x) => x.id === eid);
      if (!e) throw new FinanceError(404, 'not_found', 'Entry not found');
      e.voided_at = new Date().toISOString(); e.revision = (e.revision ?? 1) + 1;
      return { entry: e };
    },
    async saveFuelEstimate(lid: string, b: FuelEstimateBody) {
      if (opts.readOnly || !last) return refuse();
      const m = last;
      const l = m.loads.find((x) => x.id === lid);
      if (!l) throw new FinanceError(404, 'not_found', 'Load not found');
      const cost = b.price_milli == null ? null : Math.round((b.gallons * b.price_milli) / 10);
      if (cost != null) {
        const cur = resolved(m).find((e) => e.load_id === lid && e.category === 'fuel' && e.counted);
        m.entries.push({ id: id('mem:e'), week_id: l.week_id, load_id: lid, category: 'fuel', amount_cents: cost, posting_date: l.delivery_date ?? m.today,
          description: `Route estimate ${b.gallons.toFixed(1)} gal`, status: 'estimated', supersedes_id: cur?.id ?? null, source: 'route_estimate', revision: 1, voided_at: null, counted: true, why: null, derived: false });
      }
      (m.fuel[lid] ??= []).unshift({ id: id('mem:f'), gallons: b.gallons, price_milli: b.price_milli ?? null, price_source: b.price_source ?? null, price_date: b.price_date ?? null,
        cost_cents: cost, model_version: b.model_version, scenario: b.scenario, terrain_quality: b.terrain_quality, approximate: b.approximate ? 1 : 0,
        loaded_miles: b.loaded_miles, deadhead_miles: b.deadhead_miles, created_at: new Date().toISOString() });
      l.revision++;
      return { cost_cents: cost, cost_pending: cost == null, load_revision: l.revision };
    },
    exportUrl(p: PeriodQuery): string {
      if (!last) return '#';
      const { es } = scope(last, p);
      const rows = [['posting_date', 'category', 'status', 'counted', 'amount_usd', 'description', 'load_ref'],
        ...es.map((e) => [e.posting_date, e.category, e.status, e.counted ? 'yes' : 'no', e.amount_cents / 100, e.description, e.load_ref])];
      return `data:text/csv;charset=utf-8,${encodeURIComponent(rows.map((r) => r.map(csvCell).join(',')).join('\r\n'))}`;
    },
  };
}
