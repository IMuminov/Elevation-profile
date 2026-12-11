// Groups weeks into calendar months. A week that spans two months is split by days; its loads count in the month that
// holds its Thursday (the ISO rule), so every load is counted once. Pure.
export interface WeekTotals { monday: string; grossUsd: number; netUsd: number | null; loads: number }
export interface MonthWeek { monday: string; days: number; grossUsd: number; netUsd: number | null }
export interface MonthTotals {
  /** 'YYYY-MM' */
  key: string;
  grossUsd: number;
  /** Null when no week in the month has a known net. */
  netUsd: number | null;
  loads: number;
  weeks: MonthWeek[];
}

const DAY_MS = 86_400_000;
const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** How many of a week's 7 days fall in each month, in date order (one or two entries). */
export function daysByMonth(monday: string): { month: string; days: number }[] {
  const out: { month: string; days: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const month = addDays(monday, i).slice(0, 7);
    const last = out[out.length - 1];
    if (last?.month === month) last.days++;
    else out.push({ month, days: 1 });
  }
  return out;
}

/** Months newest first. */
export function groupMonths(weeks: readonly WeekTotals[]): MonthTotals[] {
  const by = new Map<string, MonthTotals>();
  const at = (key: string): MonthTotals => {
    let m = by.get(key);
    if (!m) by.set(key, (m = { key, grossUsd: 0, netUsd: null, loads: 0, weeks: [] }));
    return m;
  };
  for (const w of weeks) {
    at(addDays(w.monday, 3).slice(0, 7)).loads += w.loads;
    for (const { month, days } of daysByMonth(w.monday)) {
      const share = days / 7;
      const m = at(month);
      const gross = w.grossUsd * share;
      const net = w.netUsd === null ? null : w.netUsd * share;
      m.grossUsd += gross;
      if (net !== null) m.netUsd = (m.netUsd ?? 0) + net;
      m.weeks.push({ monday: w.monday, days, grossUsd: gross, netUsd: net });
    }
  }
  const months = [...by.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
  for (const m of months) m.weeks.sort((a, b) => (a.monday < b.monday ? 1 : -1));
  return months;
}

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 'December 2026' */
export const monthLabel = (key: string): string => `${NAMES[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(0, 4)}`;
