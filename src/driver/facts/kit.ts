// A fact: a plain sentence, its number, and what it was counted from; "not learned yet" below the minimum. Pure.
import { DRIVER } from '../../config';
import type { Units } from '../../util/units';
import { clockS } from '../../habits/usual';
import { weightOfAge, habit } from '../stats';
import type { Habit, Row } from '../types';
import { num } from '../words';

export type FactUnit = 's' | 'm' | 'mps' | 'share' | 'count' | 'mpg' | 'gal' | 'clockS' | 'hoursPer1000' | 'factor';
export type FactSource = 'loads' | 'days' | 'fill-ups';
export interface Fact {
  id: string; label: string; text: string;
  /** In metres, m/s, seconds, 0–1 (see `unit`); null: not learned yet. */ value: number | null; unit: FactUnit;
  count: number; of: FactSource; learned: boolean;
  /** For a small chart, same unit as `value` unless the fact says otherwise. */ series?: { label: string; value: number }[];
}
export interface FactGroup { id: string; title: string; facts: Fact[] }

export interface FactSpec {
  id: string; label: string; unit: FactUnit; value: number | null; count: number;
  say: (v: number) => string; of?: FactSource; min?: number; series?: Fact['series'];
}

export function fact(s: FactSpec): Fact {
  const of = s.of ?? 'loads', min = s.min ?? DRIVER.minLoads;
  const learned = s.value !== null && Number.isFinite(s.value) && s.count >= min;
  const from = of === 'loads' && s.count === 1 ? 'load' : of === 'days' && s.count === 1 ? 'day' : of === 'fill-ups' && s.count === 1 ? 'fill-up' : of;
  const text = learned ? `${s.say(s.value!)} From ${num(s.count)} ${from}.`
    : s.count < min ? `Not learned yet (${num(s.count)} of ${num(min)}).` : 'Not learned yet.';
  return { id: s.id, label: s.label, text, value: learned ? s.value : null, unit: s.unit, count: s.count, of, learned, ...(learned && s.series ? { series: s.series } : {}) };
}

export const fromHabit = (h: Habit, s: Omit<FactSpec, 'value' | 'count'>): Fact => fact({ ...s, value: h.value, count: h.loads });

/** The weighted middle of one figure per row (or several). */
export function perRow(rows: readonly Row[], now: number, values: (r: Row) => number[]): Habit {
  return habit(rows.flatMap((r) => values(r).map((v) => ({ id: r.id, v, w: weightOfAge(r.endTs, now) }))));
}

export const sum = (xs: readonly number[]): number => xs.reduce((a, x) => a + x, 0);
export const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export function median(xs: readonly number[]): number | null {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : null;
}

/** "6:30 AM" from seconds after midnight. */
export function clockText(s: number): string {
  const total = Math.round(s / 60) % 1440, h = Math.floor(total / 60), m = total % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The local clock, worked out once per zone and hour so that thousands of minutes stay cheap. */
export function localClock(): (ts: number, tz: string | null) => number {
  const seen = new Map<string, number>();
  return (ts, tz) => {
    const hour = Math.floor(ts / 3_600_000) * 3_600_000, key = `${tz ?? ''}|${hour}`;
    let at = seen.get(key);
    if (at === undefined) seen.set(key, (at = clockS(hour, tz)));
    return (at + (ts - hour) / 1000) % 86_400;
  };
}

export interface FactContext { units: Units; now: number }
