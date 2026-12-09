import type { Category, Period } from './types';

export const usd = (cents: number | null | undefined): string => {
  if (cents == null) return '—';
  const v = cents / 100;
  return `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
/** Dollars typed by the user -> integer cents (null if not a valid amount). */
export function parseCents(text: string): number | null {
  const t = text.replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export const miles = (m: number | null | undefined): string => (m == null ? '—' : `${Math.round(m).toLocaleString('en-US')} mi`);

export const CATEGORY_LABEL: Record<Category, string> = {
  freight_revenue: 'Freight', adjustment: 'Adjustment', fuel: 'Fuel', toll: 'Tolls', company_fee: 'Company fee',
  truck_mileage: 'Truck mileage', fixed: 'Fixed costs', other_expense: 'Other', deposit: 'Deposit',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDate(iso: string | null): string {
  if (!iso) return 'No date';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}${y === new Date().getFullYear() ? '' : `, ${y}`}`;
}
export function periodLabel(p: Period): string {
  if (p.kind === 'month') {
    const [y, m] = p.start.split('-').map(Number);
    return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][(m ?? 1) - 1]} ${y}`;
  }
  if (!p.week_id) return 'No week here';
  return `${shortDate(p.start)} – ${p.end ? shortDate(p.end) : 'now'}${p.status === 'open' ? ' · open' : ''}`;
}

export type Query = Record<string, string | number | null | undefined>;
export function query(params: Query): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** "12:41 PM" style label for the last-refresh line. */
export const clock = (d: Date): string => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
