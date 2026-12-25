// What is usual for the driver, and what is changing (Log → Driving): middle values of the finished driving days, so one
// odd day does not move them. Pure.
import { HABITS } from '../config';
import { weightedMedian, type HabitDay, type HabitPart } from './days';

const DAY_MS = 86_400_000, DAY_S = 86_400;

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Seconds since local midnight on the clock of `tz` (null: this device's). */
export function clockS(ts: number, tz: string | null): number {
  const p = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', ...(tz ? { timeZone: tz } : {}) }).formatToParts(ts);
  const n = (k: string): number => Number(p.find((x) => x.type === k)?.value ?? 0);
  return n('hour') * 3600 + n('minute') * 60;
}

/** b − a the short way round the clock. */
export const clockDiff = (a: number, b: number): number => ((b - a + 1.5 * DAY_S) % DAY_S) - DAY_S / 2;

/** The middle time of day: cut at the point of the clock opposite the average, so nights around midnight work. */
export function medianClock(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const w = (2 * Math.PI) / DAY_S;
  const mean = Math.atan2(xs.reduce((a, x) => a + Math.sin(x * w), 0), xs.reduce((a, x) => a + Math.cos(x * w), 0)) / w;
  return (((mean + median(xs.map((x) => clockDiff(mean, x)))!) % DAY_S) + DAY_S) % DAY_S;
}

const lens = (days: readonly HabitDay[], kind: 'drive' | 'stop'): number[] =>
  days.flatMap((d) => d.parts.filter((p) => p.kind === kind && !p.cut).map((p) => (p.endTs - p.startTs) / 1000)).filter((s) => s >= HABITS.stopMinS);
const hasGap = (d: HabitDay): boolean => d.parts.some((p) => p.kind === 'gap');

export interface Figures {
  /** Driving without a stop, a whole day's driving, a stop (s). */ stretchS: number | null; dayS: number | null; stopS: number | null;
  /** Start of the day (s since midnight). */ startS: number | null;
  speedMph: number | null; fastShare: number | null;
}
export function figuresOf(days: readonly HabitDay[]): Figures {
  const hw = days.reduce((a, d) => a + d.highwayS, 0);
  return {
    stretchS: median(lens(days, 'drive')), stopS: median(lens(days, 'stop')),
    dayS: median(days.filter((d) => !hasGap(d)).map((d) => d.driveS)),
    startS: medianClock(days.map((d) => clockS(d.startTs, d.tz))),
    speedMph: weightedMedian(days.flatMap((d) => (d.speedMph === null ? [] : [{ v: d.speedMph, w: d.highwayS }]))),
    fastShare: hw > 0 ? days.reduce((a, d) => a + (d.fastShare ?? 0) * d.highwayS, 0) / hw : null,
  };
}

export interface Usual extends Figures {
  stretchS: number; dayS: number; startS: number;
  /** The drawn day: seconds of driving and stopping in turn, starting and ending with driving. */
  legs: { kind: 'drive' | 'stop'; s: number }[];
  /** How many days it is made of. */ days: number;
}

const finished = (days: readonly HabitDay[], from: number, to: number): HabitDay[] => days.filter((d) => !d.open && d.startTs >= from && d.startTs < to);

/** The usual day: null with too few finished days. */
export function usualDay(days: readonly HabitDay[], now: number): Usual | null {
  const recent = finished(days, now - HABITS.usualDays * DAY_MS, now + DAY_MS);
  if (recent.length < HABITS.usualMinDays) return null;
  const f = figuresOf(recent);
  if (f.stretchS === null || f.dayS === null || f.startS === null) return null;
  const whole = recent.filter((d) => !hasGap(d));
  const n = Math.round(median(whole.map((d) => d.parts.filter((p) => p.kind === 'stop').length)) ?? 0);
  // each leg of the drawn day: the middle one of the days with as many stops; without such days, equal legs
  const same = whole.filter((d) => d.parts.length === 2 * n + 1);
  const len = (p: HabitPart): number => (p.endTs - p.startTs) / 1000;
  const raw = Array.from({ length: 2 * n + 1 }, (_, i) => {
    const s = median(same.map((d) => len(d.parts[i]!)));
    return { kind: i % 2 ? 'stop' as const : 'drive' as const, s: s ?? (i % 2 ? f.stopS ?? HABITS.stopMinS : 1) };
  });
  const k = f.dayS / raw.filter((l) => l.kind === 'drive').reduce((a, l) => a + l.s, 0);
  return { ...f, stretchS: f.stretchS, dayS: f.dayS, startS: f.startS, days: recent.length, legs: raw.map((l) => (l.kind === 'drive' ? { ...l, s: l.s * k } : l)) };
}

export type TrendKind = 'stretch' | 'day' | 'stop' | 'start' | 'speed';
/** `delta`: now minus before (seconds; mph for the speed). */
export interface Trend { kind: TrendKind; delta: number }

/** The biggest changes of the last weeks against the weeks before; [] when nothing changed much; null: too few days to say. */
export function trendsOf(days: readonly HabitDay[], now: number): Trend[] | null {
  const span = HABITS.trendDays * DAY_MS;
  const late = finished(days, now - span, now + DAY_MS), early = finished(days, now - 2 * span, now - span);
  if (Math.min(late.length, early.length) < HABITS.trendMinDays) return null;
  const a = figuresOf(early), b = figuresOf(late), m = HABITS.trendMin;
  const minus = (x: number | null, y: number | null): number => (x === null || y === null ? 0 : y - x);
  const all: (Trend & { min: number })[] = [
    { kind: 'stretch', delta: minus(a.stretchS, b.stretchS), min: m.stretchS }, { kind: 'day', delta: minus(a.dayS, b.dayS), min: m.dayS },
    { kind: 'start', delta: a.startS === null || b.startS === null ? 0 : clockDiff(a.startS, b.startS), min: m.startS },
    { kind: 'stop', delta: minus(a.stopS, b.stopS), min: m.stopS }, { kind: 'speed', delta: minus(a.speedMph, b.speedMph), min: m.speedMph },
  ];
  return all.filter((t) => Math.abs(t.delta) >= t.min).sort((x, y) => Math.abs(y.delta) / y.min - Math.abs(x.delta) / x.min)
    .slice(0, HABITS.trendMax).map(({ kind, delta }) => ({ kind, delta }));
}
