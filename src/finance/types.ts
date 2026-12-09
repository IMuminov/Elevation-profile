export type Category = 'freight_revenue' | 'adjustment' | 'fuel' | 'toll' | 'company_fee' | 'truck_mileage' | 'fixed' | 'other_expense' | 'deposit';
export type EntryStatus = 'estimated' | 'actual';

export interface Period {
  kind: 'week' | 'month' | 'range';
  anchor?: string;
  start: string;
  end: string | null;
  week_id: string | null;
  status: 'open' | 'closed' | null;
  today: string;
  prev_anchor: string | null;
  next_anchor: string | null;
  timezone: string;
}

export interface Totals {
  revenue_cents: number;
  expenses_cents: number;
  deposits_cents: number;
  net_cents: number;
  estimated_cents: number;
  actual_cents: number;
  loads: number;
  rate_pending: number;
  miles: number;
}

export interface LegacyWeek { id: string; end_date: string | null; label: string; loads: number; miles: number; gross_cents: number; net_cents: number }

export interface Summary {
  period: Period;
  totals: Totals;
  by_category: Partial<Record<Category, number>>;
  legacy: { weeks: LegacyWeek[]; excluded_from_totals: boolean };
  generated_at: string;
  /** Week view of an old-bot week: only its totals were kept. */
  summary_only?: boolean;
}

export interface LoadRow {
  id: string; week_id: string; load_ref: string | null; broker: string | null; pu_zip: string | null; del_zip: string | null;
  delivery_date: string | null; rate_cents: number | null; status: string; miles: number | null; loaded_miles: number | null;
  deadhead_miles: number | null; revision: number; revenue_cents: number; costs_cents: number; net_cents: number;
  pending: string[]; fuel_basis: 'route' | 'mileage' | 'actual' | null;
  week: { id: string; start_date: string | null; end_date: string | null; status: string };
}

export interface Entry {
  id: string; week_id: string; load_id: string | null; category: Category; amount_cents: number; posting_date: string;
  description: string | null; status: EntryStatus; supersedes_id: string | null; source: string; revision?: number;
  voided_at: string | null; counted: boolean; why: string | null; derived: boolean; load_ref?: string | null; broker?: string | null;
}

export interface Page<T> { items: T[]; next_cursor: string | null; total: number; period: Period }

export interface FuelEstimateRow {
  id: string; gallons: number; price_milli: number | null; price_source: string | null; price_date: string | null;
  cost_cents: number | null; model_version: string; scenario: Record<string, unknown>; terrain_quality: string | null;
  approximate: number; loaded_miles: number | null; deadhead_miles: number | null; created_at: string;
}
export interface HistoryRow { id: number; entity: string; entity_id: string; revision: number; action: string; after: unknown; actor: string; at: string }

export interface LoadDetail {
  load: LoadRow & { pu_when: string | null; del_when: string | null; miles_source: string | null };
  summary: LoadRow;
  entries: Entry[];
  fuel_estimates: FuelEstimateRow[];
  history: HistoryRow[];
}

export interface FuelEstimateBody {
  expected_revision: number; route_ref: string; gallons: number; price_milli?: number; price_source?: string; price_date?: string;
  model_version: string; scenario: Record<string, unknown>; terrain_quality: string; approximate: boolean;
  loaded_miles: number; deadhead_miles: number;
}
export interface ExpenseBody {
  category: Category; amount_cents: number; status: EntryStatus; posting_date: string; description?: string;
  load_id?: string; week_id?: string; supersedes_id?: string; idempotency_key?: string;
}
