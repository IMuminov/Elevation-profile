// Sample data for the public site, where no Finance API exists. Clearly labelled as a preview in the UI; nothing is sent
// anywhere and nothing is stored. Mirrors the server's rules closely enough to show how the page behaves.
import type { PeriodQuery } from './api';
import type { Category, Entry, ExpenseBody, FuelEstimateBody, FuelEstimateRow, LoadDetail, LoadRow, Page, Period, Summary } from './types';

const REV: Category[] = ['freight_revenue', 'adjustment'];
const DEP: Category[] = ['deposit'];
const GROUPS: Record<string, Category[]> = {
  revenue: REV, deposits: DEP, expenses: ['fuel', 'toll', 'company_fee', 'truck_mileage', 'fixed', 'other_expense'],
};

const iso = (d: Date): string => d.toISOString().slice(0, 10);
const add = (s: string, n: number): string => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const monthRange = (s: string) => {
  const [y, m] = s.split('-').map(Number) as [number, number];
  return { start: `${y}-${String(m).padStart(2, '0')}-01`, end: iso(new Date(Date.UTC(y, m, 0))) };
};

interface Week { id: string; start: string; end: string | null; status: 'open' | 'closed' }

export function createDemoApi(today = iso(new Date())) {
  const weeks: Week[] = [
    { id: 'demo:w1', start: add(today, -10), end: add(today, -4), status: 'closed' },
    { id: 'demo:w2', start: add(today, -3), end: null, status: 'open' },
  ];
  const loads: (LoadRow & { pu_when: string | null; del_when: string | null; miles_source: string | null })[] = [];
  const entries: Entry[] = [];
  const fuel: Record<string, FuelEstimateRow[]> = {};
  let seq = 0;
  const id = (p: string) => `${p}:${++seq}`;
  const entry = (e: Partial<Entry> & Pick<Entry, 'week_id' | 'category' | 'amount_cents' | 'posting_date'>): Entry => {
    const row: Entry = { id: id('demo:e'), load_id: null, description: null, status: 'estimated', supersedes_id: null, source: 'system:settings', revision: 1, voided_at: null, counted: true, why: null, derived: true, ...e };
    entries.push(row);
    return row;
  };
  const addLoad = (w: Week, ref: string, from: string, to: string, day: number, mi: number, rate: number | null, broker: string) => {
    const l = {
      id: id('demo:l'), week_id: w.id, load_ref: ref, broker, pu_zip: from, del_zip: to, delivery_date: add(w.start, day), rate_cents: rate,
      status: rate == null ? 'rate_pending' : 'booked', miles: mi, loaded_miles: mi - 40, deadhead_miles: 40, revision: 1,
      revenue_cents: 0, costs_cents: 0, net_cents: 0, pending: [] as string[], fuel_basis: 'mileage' as const,
      week: { id: w.id, start_date: w.start, end_date: w.end, status: w.status }, pu_when: null, del_when: null, miles_source: 'broker',
    };
    loads.push(l);
    const d = l.delivery_date;
    if (rate != null) {
      entry({ week_id: w.id, load_id: l.id, category: 'freight_revenue', amount_cents: rate, posting_date: d, description: `Freight ${ref}`, status: 'actual', source: 'telegram', derived: false });
      entry({ week_id: w.id, load_id: l.id, category: 'company_fee', amount_cents: Math.round(rate * 0.12), posting_date: d, description: 'Company 12%' });
    }
    entry({ week_id: w.id, load_id: l.id, category: 'truck_mileage', amount_cents: Math.round(mi * 9), posting_date: d, description: `Truck 0.09/mi × ${mi} mi` });
    entry({ week_id: w.id, load_id: l.id, category: 'fuel', amount_cents: Math.round((mi / 7.75) * 430), posting_date: d, description: `Fallback ${mi} mi ÷ 7.75 mpg × $4.30/gal`, source: 'fallback_mpg' });
  };
  const fixed = (w: Week) => {
    const d = w.end ?? w.start;
    for (const [name, c] of [['Insurance', 35000], ['Trailer rental', 30000], ['Truck rental (leasing)', 125000], ['ELD, IFTA, Samsara, other', 13000]] as const) {
      entry({ week_id: w.id, category: 'fixed', amount_cents: c, posting_date: d, description: name });
    }
    entry({ week_id: w.id, category: 'deposit', amount_cents: 25000, posting_date: d, description: 'Refundable deposit' });
  };
  const [w1, w2] = weeks as [Week, Week];
  addLoad(w1, 'S-1041', '07097', '53154', 1, 910, 240000, 'Sample Broker A');
  addLoad(w1, 'S-1042', '53154', '46201', 3, 320, 95000, 'Sample Broker B');
  addLoad(w1, 'S-1043', '46201', '30301', 5, 590, 165000, 'Sample Broker A');
  entry({ week_id: w1.id, category: 'toll', amount_cents: 4975, posting_date: add(w1.start, 1), description: 'Tolls (receipt)', status: 'actual', source: 'manual', derived: false });
  fixed(w1);
  addLoad(w2, 'S-1051', '30301', '75201', 1, 820, 210000, 'Sample Broker C');
  addLoad(w2, 'S-1052', '75201', '80266', 3, 800, null, 'Sample Broker B');
  fixed(w2);

  const resolved = (): Entry[] => {
    const live = entries.filter((e) => !e.voided_at);
    const sup = new Set(live.map((e) => e.supersedes_id).filter(Boolean));
    return entries.map((e) => ({ ...e, counted: !e.voided_at && !sup.has(e.id), why: e.voided_at ? 'voided' : sup.has(e.id) ? 'replaced by a later entry' : null }));
  };
  const weekAt = (a: string) => weeks.find((w) => a >= w.start && (w.end === null ? a <= today || a > w.start : a <= w.end)) ?? null;

  function period(p: PeriodQuery): Period {
    const a = p.anchor ?? today;
    if (p.kind === 'month') {
      const r = monthRange(a);
      return { kind: 'month', anchor: a, start: r.start, end: r.end, week_id: null, status: null, today, prev_anchor: add(r.start, -1), next_anchor: add(r.end, 1), timezone: 'America/New_York' };
    }
    const w = weekAt(a);
    const i = w ? weeks.indexOf(w) : -1;
    const prev = i > 0 ? weeks[i - 1] : w ? null : weeks.filter((x) => x.start < a).at(-1) ?? null;
    const next = i >= 0 ? weeks[i + 1] ?? null : weeks.find((x) => x.start > a) ?? null;
    return {
      kind: 'week', anchor: a, start: w?.start ?? a, end: w ? w.end : a, week_id: w?.id ?? null, status: w?.status ?? null, today,
      prev_anchor: prev ? prev.end ?? prev.start : null, next_anchor: next ? next.start : null, timezone: 'America/New_York',
    };
  }
  const inPeriod = (pd: Period, weekId: string, date: string | null) =>
    pd.kind === 'week' ? weekId === pd.week_id : date !== null && date >= pd.start && date <= (pd.end ?? pd.start);
  const scope = (p: PeriodQuery) => {
    const pd = period(p);
    const es = resolved().filter((e) => inPeriod(pd, e.week_id, e.posting_date));
    const ls = loads.filter((l) => inPeriod(pd, l.week_id, l.delivery_date)).map((l) => decorate(l, resolved()));
    return { pd, es, ls };
  };
  function decorate<T extends LoadRow>(l: T, all: Entry[]): T {
    const mine = all.filter((e) => e.load_id === l.id && e.counted);
    const rev = mine.filter((e) => REV.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
    const cost = mine.filter((e) => !REV.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
    const f = mine.find((e) => e.category === 'fuel');
    return { ...l, revenue_cents: rev, costs_cents: cost, net_cents: rev - cost, pending: l.rate_cents == null ? ['Rate pending'] : [],
      fuel_basis: f ? (f.source === 'route_estimate' ? 'route' : f.status === 'actual' ? 'actual' : 'mileage') : null };
  }
  const page = <T>(items: T[], pd: Period): Page<T> => ({ items, next_cursor: null, total: items.length, period: pd });
  const find = (eid: string) => { const e = entries.find((x) => x.id === eid); if (!e) throw new Error('Not found'); return e; };
  const csvCell = (v: unknown) => { const s = String(v ?? ''); const g = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(g) ? `"${g.replace(/"/g, '""')}"` : g; };

  return {
    available: async () => true,
    meta: async () => ({ categories: [], create_categories: [], timezone: 'America/New_York', defaults: { fuel_price: 4.3, fallback_mpg: 7.75 } }),
    period: async (p: PeriodQuery) => period(p),
    async summary(p: PeriodQuery): Promise<Summary> {
      const { pd, es, ls } = scope(p);
      const c = es.filter((e) => e.counted);
      const sum = (cats: Category[]) => c.filter((e) => cats.includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
      const by: Partial<Record<Category, number>> = {};
      for (const e of c) by[e.category] = (by[e.category] ?? 0) + e.amount_cents;
      const revenue = sum(REV), expenses = sum(GROUPS.expenses ?? []), deposits = sum(DEP);
      const est = c.filter((e) => e.status === 'estimated' && (GROUPS.expenses ?? []).includes(e.category)).reduce((s, e) => s + e.amount_cents, 0);
      return {
        period: pd, by_category: by, generated_at: new Date().toISOString(), legacy: { weeks: [], excluded_from_totals: true },
        totals: { revenue_cents: revenue, expenses_cents: expenses, deposits_cents: deposits, net_cents: revenue - expenses - deposits,
          estimated_cents: est, actual_cents: expenses - est, loads: ls.length, rate_pending: ls.filter((l) => l.rate_cents == null).length,
          miles: ls.reduce((s, l) => s + (l.miles ?? 0), 0) },
      };
    },
    loads: async (p: PeriodQuery, o: { q?: string } = {}) => {
      const { pd, ls } = scope(p);
      const q = (o.q ?? '').toLowerCase();
      return page(ls.filter((l) => !q || [l.load_ref, l.broker].some((x) => (x ?? '').toLowerCase().includes(q))), pd);
    },
    transactions: async (p: PeriodQuery, o: { category?: string; group?: string; status?: string; q?: string } = {}) => {
      const { pd, es } = scope(p);
      const q = (o.q ?? '').toLowerCase();
      const ref = new Map(loads.map((l) => [l.id, l.load_ref]));
      const items = es.map((e) => ({ ...e, load_ref: e.load_id ? ref.get(e.load_id) ?? null : null }))
        .filter((e) => (!o.category || e.category === o.category) && (!o.group || (GROUPS[o.group] ?? []).includes(e.category))
          && (!o.status || e.status === o.status) && (!q || [e.description, e.load_ref, e.category].some((x) => (x ?? '').toLowerCase().includes(q))))
        .sort((a, b) => (a.posting_date < b.posting_date ? 1 : a.posting_date > b.posting_date ? -1 : 0));
      return page(items, pd);
    },
    async loadDetail(lid: string): Promise<LoadDetail> {
      const l = loads.find((x) => x.id === lid);
      if (!l) throw new Error('Load not found');
      const all = resolved();
      const d = decorate(l, all);
      return { load: d, summary: d, entries: all.filter((e) => e.load_id === lid), fuel_estimates: fuel[lid] ?? [],
        history: [{ id: 1, entity: 'load', entity_id: lid, revision: 1, action: 'create', after: {}, actor: 'telegram (sample)', at: `${l.week.start_date}T12:00:00Z` }] };
    },
    async createExpense(b: ExpenseBody) {
      const l = b.load_id ? loads.find((x) => x.id === b.load_id) : null;
      const wk = l ? l.week_id : b.week_id ?? weekAt(b.posting_date)?.id ?? w2.id;
      const e = entry({ week_id: wk, load_id: l?.id ?? null, category: b.category, amount_cents: b.amount_cents, posting_date: b.posting_date,
        description: b.description ?? null, status: b.status, supersedes_id: b.supersedes_id ?? null, source: 'manual', derived: false });
      return { entry: e, duplicate: false };
    },
    async editExpense(eid: string, b: { expected_revision: number; amount_cents?: number; posting_date?: string; description?: string; status?: string }) {
      const e = find(eid);
      if (b.amount_cents !== undefined) e.amount_cents = b.amount_cents;
      if (b.posting_date) e.posting_date = b.posting_date;
      if (b.description !== undefined) e.description = b.description;
      if (b.status === 'estimated' || b.status === 'actual') e.status = b.status;
      e.revision = (e.revision ?? 1) + 1;
      return { entry: e };
    },
    async voidExpense(eid: string) { const e = find(eid); e.voided_at = new Date().toISOString(); e.revision = (e.revision ?? 1) + 1; return { entry: e }; },
    async saveFuelEstimate(lid: string, b: FuelEstimateBody) {
      const l = loads.find((x) => x.id === lid);
      if (!l) throw new Error('Load not found');
      const cost = b.price_milli == null ? null : Math.round((b.gallons * b.price_milli) / 10);
      if (cost != null) {
        const cur = resolved().find((e) => e.load_id === lid && e.category === 'fuel' && e.counted);
        entry({ week_id: l.week_id, load_id: lid, category: 'fuel', amount_cents: cost, posting_date: l.delivery_date ?? today, description: `Route estimate ${b.gallons.toFixed(1)} gal`, supersedes_id: cur?.id ?? null, source: 'route_estimate', derived: false });
      }
      (fuel[lid] ??= []).unshift({ id: id('demo:f'), gallons: b.gallons, price_milli: b.price_milli ?? null, price_source: b.price_source ?? null, price_date: b.price_date ?? null,
        cost_cents: cost, model_version: b.model_version, scenario: b.scenario, terrain_quality: b.terrain_quality, approximate: b.approximate ? 1 : 0,
        loaded_miles: b.loaded_miles, deadhead_miles: b.deadhead_miles, created_at: new Date().toISOString() });
      l.revision++;
      return { cost_cents: cost, cost_pending: cost == null, load_revision: l.revision };
    },
    exportUrl(p: PeriodQuery): string {
      const { es } = scope(p);
      const rows = [['posting_date', 'category', 'status', 'counted', 'amount_usd', 'description'], ...es.map((e) => [e.posting_date, e.category, e.status, e.counted ? 'yes' : 'no', e.amount_cents / 100, e.description])];
      return `data:text/csv;charset=utf-8,${encodeURIComponent(rows.map((r) => r.map(csvCell).join(',')).join('\r\n'))}`;
    },
  };
}
