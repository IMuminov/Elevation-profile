import { FINANCE } from '../config';
import { fetchResponse, HttpError } from '../util/http';
import { query, type Query } from './format';
import type { Entry, ExpenseBody, FuelEstimateBody, LoadDetail, LoadRow, Page, Period, Summary } from './types';

export class FinanceError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly current?: unknown) {
    super(message);
    this.name = 'FinanceError';
  }
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  try {
    const res = await fetchResponse(`${FINANCE.apiBase}/${path}`, {
      method, signal, timeoutMs: FINANCE.requestTimeoutMs,
      retries: method === 'GET' ? 1 : 0, // never auto-retry a write
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof HttpError) {
      let j: { error?: string; message?: string; current?: unknown } = {};
      try { j = (await e.response?.json()) as typeof j; } catch { /* not JSON */ }
      throw new FinanceError(e.status, j.error ?? 'http_error', j.message ?? `Request failed (${e.status})`, j.current);
    }
    throw e;
  }
}

export type PeriodQuery = { kind: 'week' | 'month'; anchor?: string };
const pq = (p: PeriodQuery): Query => ({ kind: p.kind, anchor: p.anchor });

export const financeApi = {
  /** True only on the owner hostname (GitHub Pages answers 404 / HTML). */
  async available(): Promise<boolean> {
    try {
      const res = await fetchResponse(`${FINANCE.apiBase}/meta`, { timeoutMs: FINANCE.probeTimeoutMs, retries: 0 });
      return (res.headers.get('Content-Type') ?? '').includes('json');
    } catch { return false; }
  },
  meta: () => call<{ categories: string[]; create_categories: string[]; timezone: string; defaults: { fuel_price: number; fallback_mpg: number } }>('GET', 'meta'),
  period: (p: PeriodQuery, signal?: AbortSignal) => call<Period>('GET', `period${query(pq(p))}`, undefined, signal),
  summary: (p: PeriodQuery, signal?: AbortSignal) => call<Summary>('GET', `summary${query(pq(p))}`, undefined, signal),
  loads: (p: PeriodQuery, o: { status?: string; q?: string; cursor?: string } = {}, signal?: AbortSignal) =>
    call<Page<LoadRow>>('GET', `loads${query({ ...pq(p), ...o, limit: FINANCE.pageSize })}`, undefined, signal),
  transactions: (p: PeriodQuery, o: { category?: string; group?: string; status?: string; q?: string; cursor?: string } = {}, signal?: AbortSignal) =>
    call<Page<Entry>>('GET', `transactions${query({ ...pq(p), ...o, limit: FINANCE.pageSize })}`, undefined, signal),
  loadDetail: (id: string, signal?: AbortSignal) => call<LoadDetail>('GET', `loads/${encodeURIComponent(id)}`, undefined, signal),
  createExpense: (b: ExpenseBody) => call<{ entry: Entry; duplicate: boolean }>('POST', 'expenses', b),
  editExpense: (id: string, b: { expected_revision: number; amount_cents?: number; posting_date?: string; description?: string; status?: string }) =>
    call<{ entry: Entry }>('PATCH', `expenses/${encodeURIComponent(id)}`, b),
  voidExpense: (id: string, expected_revision: number) => call<{ entry: Entry }>('POST', `expenses/${encodeURIComponent(id)}/void`, { expected_revision }),
  saveFuelEstimate: (loadId: string, b: FuelEstimateBody) =>
    call<{ cost_cents: number | null; cost_pending: boolean; load_revision: number }>('PUT', `loads/${encodeURIComponent(loadId)}/fuel-estimate`, b),
  exportUrl: (p: PeriodQuery, o: { category?: string; status?: string; q?: string } = {}) => `${FINANCE.apiBase}/export.csv${query({ ...pq(p), ...o })}`,
};

/** On the public site (no API) the page runs on sample data. Swaps every method in place, so callers keep one import. */
export function useFinanceSource(src: Partial<typeof financeApi>): void {
  Object.assign(financeApi, src);
}
