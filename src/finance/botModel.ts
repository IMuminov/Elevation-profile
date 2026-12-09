// The Telegram bot's stored state (Workers KV, see load-profit-bot docs/LIVE-DATA-FORMAT.md) -> the Finance model.
// Pure. Same money rules as the bot's /week reply (calcWeek): share %, truck $/mi, fuel = miles / mpg × $/gal,
// deposit up to the cap, fixed costs prorated by days. Closed weeks only kept totals, so they stay summary-only.
import { addDays, type MemLoad, type MemModel, type MemWeek } from './memory';
import type { Category, Entry } from './types';

export interface BotLoad { loadNo?: string | null; broker?: string | null; miles?: number | null; rate?: number | null; from?: string | null; to?: string | null; pu?: string | null; del?: string | null }
export interface BotState {
  settings?: { mpg?: number; fuel?: number; share?: number; rate?: number; dep?: number; cap?: number; paid?: number; fixed?: [string, number, number][] };
  week?: { days?: number; depositOn?: boolean; loads?: BotLoad[] };
  history?: { date: string; loads: number; miles: number; gross: number; net: number }[];
}

const DEFAULTS = { mpg: 8.5, fuel: 4.3, share: 12, rate: 0.09, dep: 250, cap: 2500, paid: 0, fixed: [] as [string, number, number][] };
const cents = (d: number): number => Math.round(d * 100 + 1e-9);
const isIso = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** "12-06-2026 18:30" (MM-DD-YYYY) -> "2026-12-06". */
export function parseBotDate(t: string | null | undefined): string | null {
  const m = String(t ?? '').match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  if (!m) return null;
  const s = `${m[3]}-${m[1]!.padStart(2, '0')}-${m[2]!.padStart(2, '0')}`;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}

export function botModel(raw: BotState | null, today: string): MemModel {
  const st = raw ?? {};
  const S = { ...DEFAULTS, ...(st.settings ?? {}) };
  const fixed = Array.isArray(S.fixed) ? S.fixed : [];
  const days = st.week?.days ?? 7;
  const depositOn = st.week?.depositOn ?? true;
  const history = (st.history ?? []).filter((h) => isIso(h.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const weeks: MemWeek[] = history.map((h, i) => {
    const prev = history[i - 1];
    return {
      id: `bot:closed:${h.date}:${i}`, start: prev ? addDays(prev.date, 1) : addDays(h.date, -6), end: h.date, status: 'closed',
      legacy: { id: `bot:closed:${h.date}:${i}`, end_date: h.date, label: h.date, loads: h.loads ?? 0, miles: h.miles ?? 0, gross_cents: cents(h.gross ?? 0), net_cents: cents(h.net ?? 0) },
    };
  });
  const botLoads = st.week?.loads ?? [];
  const lastClose = history.at(-1)?.date;
  const firstDelivery = botLoads.map((l) => parseBotDate(l.del)).filter((d): d is string => d !== null).sort()[0];
  const start = lastClose ? addDays(lastClose, 1) : firstDelivery && firstDelivery < today ? firstDelivery : today;
  const open: MemWeek = { id: 'bot:open', start, end: null, status: 'open' };
  weeks.push(open);

  const entries: Entry[] = [];
  const entry = (key: string, category: Category, amount: number, date: string, description: string, loadId: string | null, status: 'estimated' | 'actual' = 'estimated', source = 'telegram bot settings') => {
    if (amount) entries.push({ id: `bot:${key}`, week_id: open.id, load_id: loadId, category, amount_cents: amount, posting_date: date, description, status, supersedes_id: null, source, voided_at: null, counted: true, why: null, derived: true });
  };
  const loads: MemLoad[] = botLoads.map((b, i) => {
    const lid = `bot:load:${i + 1}:${b.loadNo ?? ''}`;
    const del = parseBotDate(b.del);
    const date = del ?? start;
    const miles = typeof b.miles === 'number' ? b.miles : null;
    const rate = typeof b.rate === 'number' ? cents(b.rate) : null;
    if (rate != null) {
      entry(`rev:${i}`, 'freight_revenue', rate, date, `Freight ${b.loadNo ?? `load ${i + 1}`}`, lid, 'actual', 'telegram');
      entry(`share:${i}`, 'company_fee', Math.round((rate * S.share) / 100), date, `Company ${S.share}%`, lid);
    }
    if (miles) {
      entry(`truck:${i}`, 'truck_mileage', cents(miles * S.rate), date, `Truck $${S.rate}/mi × ${Math.round(miles)} mi`, lid);
      if (S.mpg > 0) entry(`fuel:${i}`, 'fuel', cents((miles / S.mpg) * S.fuel), date, `Mileage estimate ${Math.round(miles)} mi ÷ ${S.mpg} mpg × $${S.fuel}/gal`, lid, 'estimated', 'fallback_mpg');
    }
    return {
      id: lid, week_id: open.id, load_ref: b.loadNo ?? null, broker: b.broker ?? null, pu_zip: b.from ?? null, del_zip: b.to ?? null,
      delivery_date: del, rate_cents: rate, status: rate == null ? 'rate_pending' : 'booked', miles, loaded_miles: null, deadhead_miles: null,
      revision: 1, revenue_cents: 0, costs_cents: 0, net_cents: 0, pending: [], fuel_basis: null,
      week: { id: open.id, start_date: start, end_date: null, status: 'open' }, pu_when: b.pu ?? null, del_when: b.del ?? null, miles_source: miles == null ? null : 'telegram',
    };
  });
  if (depositOn) entry('deposit', 'deposit', cents(Math.min(S.dep, Math.max(0, S.cap - S.paid))), today, 'Refundable deposit', null);
  fixed.forEach(([name, amount, prorate], i) => entry(`fixed:${i}`, 'fixed', cents(amount * (prorate ? days / 7 : 1)), today, prorate && days < 7 ? `${name} (${days}/7 days)` : name, null));
  return { today, weeks, loads, entries, fuel: {} };
}
