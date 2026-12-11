// The Fill-ups screen groups the bot's fill-ups by week (Monday to Sunday, the week the fuel was bought in). Pure.
import { mondayOf } from '../loads/weeks';
import { fillupTotals, wallClock, type Fillup, type FillupTotals } from './fillups';

export interface FillupWeek {
  /** The Monday of the week ("YYYY-MM-DD"). */
  key: string;
  fillups: Fillup[];
  totals: FillupTotals;
}

/** The week a fill-up counts in (its Monday), by the clock the person saw; null when its date cannot be read. */
export function fillupWeekKey(f: Pick<Fillup, 'when' | 'whenIsNow'>): string | null {
  const w = wallClock(f);
  return w ? mondayOf(w.slice(0, 10)) : null;
}

/**
 * Weeks newest first. Weeks with no fill-up between the oldest and the newest are kept (an empty week is information);
 * `currentKey` (this week's Monday) is always present. Fill-ups with an unreadable date are left out.
 */
export function fillupWeeks(fillups: readonly Fillup[], currentKey: string): FillupWeek[] {
  const byKey = new Map<string, Fillup[]>();
  for (const f of fillups) {
    const k = fillupWeekKey(f);
    if (k) byKey.set(k, [...(byKey.get(k) ?? []), f]);
  }
  byKey.set(currentKey, byKey.get(currentKey) ?? []);
  const keys = [...byKey.keys()].sort().reverse();
  const out: FillupWeek[] = [];
  const first = keys[keys.length - 1]!;
  for (let k = keys[0]!; k >= first; k = addDays(k, -7)) {
    const list = byKey.get(k) ?? [];
    out.push({ key: k, fillups: list, totals: fillupTotals(list) });
  }
  return out;
}

function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}
