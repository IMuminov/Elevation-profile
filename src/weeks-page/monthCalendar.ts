// The Month's calendar (design C "Week line", owner 2026-12-18): Monday-first weeks of the month, each day a tile
// coloured by what the truck did — loaded (blue, darker the more hours on a load), between loads (amber: a gap of at
// most WORK.ui.homeGapH hours, waiting for the next load), off (white: home time, or nothing known) — days ahead
// dashed, today ringed, and each week's net at the end of its row. `calendarWeeks` is pure.
import { WORK } from '../config';
import { wallToEpoch } from '../loads/time';
import { addDays, mondayOfDate } from '../work/clock';
import type { WorkModel } from '../work/types';

export type DayKind = 'loaded' | 'between' | 'off' | 'ahead';
export interface CalDay { date: string; inMonth: boolean; kind: DayKind; /** 0–1: hours on a load in the day ÷ 14. */ strength: number; today: boolean }
export interface CalWeek { monday: string; days: CalDay[]; net: number | null }

const HOUR = 3_600_000;
const overlap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** The weeks (Monday first) that hold the days of month `key` ('YYYY-MM'). */
export function calendarWeeks(key: string, model: Pick<WorkModel, 'trips' | 'gaps' | 'weeks' | 'today'>, now: number, zone: string = WORK.weekZone): CalWeek[] {
  const first = `${key}-01`;
  const last = addDays(addDays(first, 32).slice(0, 7) + '-01', -1);
  const trips = model.trips.filter((t) => t.startTs !== null && t.status !== 'booked' && t.startTs <= now)
    .map((t) => [t.startTs!, t.endTs ?? now] as const);
  const gaps = model.gaps.map((g) => [g.startTs, g.endTs ?? now] as const);
  const netOf = new Map(model.weeks.map((w) => [w.key, w.money.netUsd]));
  const out: CalWeek[] = [];
  for (let monday = mondayOfDate(first); monday <= last; monday = addDays(monday, 7)) {
    const days: CalDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(monday, i);
      const inMonth = date.slice(0, 7) === key;
      if (date > model.today) { days.push({ date, inMonth, kind: 'ahead', strength: 0, today: false }); continue; }
      const d0 = wallToEpoch(date, 0, zone), d1 = Math.min(wallToEpoch(addDays(date, 1), 0, zone), now);
      const loadedH = trips.reduce((s, [a, b]) => s + overlap(a, b, d0, d1), 0) / HOUR;
      const between = gaps.some(([a, b]) => overlap(a, b, d0, d1) > 0 && b - a <= WORK.ui.homeGapH * HOUR);
      days.push({ date, inMonth, kind: loadedH > 0 ? 'loaded' : between ? 'between' : 'off', strength: Math.min(1, loadedH / 14), today: date === model.today });
    }
    out.push({ monday, days, net: netOf.get(monday) ?? null });
  }
  return out;
}

/** The month's pace: its net so far over the days gone, times the month's days; null outside the current month. */
export function monthPace(key: string, net: number | null, today: string): { day: number; days: number; pace: number | null } | null {
  if (today.slice(0, 7) !== key) return null;
  const day = Number(today.slice(8, 10));
  const days = Number(addDays(addDays(`${key}-01`, 32).slice(0, 7) + '-01', -1).slice(8, 10));
  return { day, days, pace: net === null || day < WORK.ui.paceMinDays ? null : (net / day) * days };
}
