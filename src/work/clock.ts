// Calendar dates and Monday 00:00 boundaries on a given clock (an IANA zone), for cutting time into weeks. Pure.
import { wallToEpoch } from '../loads/time';

const DAY = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar date ('YYYY-MM-DD') at instant `ts` on the clock of `zone`. */
export function dateIn(ts: number, zone: string): string {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(zone, f);
  }
  const v: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ts))) v[p.type] = p.value;
  return `${v.year}-${v.month}-${v.day}`;
}

const dayNumber = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY;
};
const dateOf = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);
/** The date `days` after `date`. */
export const addDays = (date: string, days: number): string => dateOf(dayNumber(date) + days);
/** The Monday of the week holding `date` (1970-01-01 was a Thursday). */
export const mondayOfDate = (date: string): string => { const n = dayNumber(date); return dateOf(n - ((n + 3) % 7)); };

/** The week holding instant `ts` on the clock of `zone`: its key (Monday's date) and its bounds [startTs, endTs). */
export function weekAt(ts: number, zone: string): { key: string; startTs: number; endTs: number } {
  const key = mondayOfDate(dateIn(ts, zone));
  return { key, startTs: wallToEpoch(key, 0, zone), endTs: wallToEpoch(addDays(key, 7), 0, zone) };
}
