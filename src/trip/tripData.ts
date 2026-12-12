// The Trips view's model (pure): selected recorded days + the bot's fill-ups and loads → analysis, links, stats and
// timeline rows. Analysis of a day is kept (`prepareDay`) so changing the selection does not redo it.
import { TRIP } from '../config';
import type { Fillup } from '../fuel/fillups';
import { analyzeDay, type DayAnalysis } from './analyze';
import { fillupIntervals, limitToPicked } from './intervals';
import { linkTrip, type FillupInterval, type LoadPlaces, type TripLinks } from './link';
import { buildSteps, type Step } from './steps';
import { timelineRow, type TimelineRow } from './timeline';
import { combineStats, type TripStats } from './tripStats';
import type { RecordedDay } from './types';

export interface DayData { day: RecordedDay; analysis: DayAnalysis; steps: Step[] }

export const prepareDay = (day: RecordedDay): DayData => ({ day, analysis: analyzeDay(day), steps: buildSteps(day.points) });

export interface TripResult {
  days: DayData[];
  stats: TripStats;
  links: TripLinks;
  rows: TimelineRow[];
  /** Fill-up intervals that overlap the selected days' track. */
  intervals: FillupInterval[];
  /** The zone fill-up times are read in: the bot day's zone, else null (this device's). */
  tz: string | null;
  range: [number, number] | null;
}

export interface TripInput {
  days: readonly DayData[]; fillups: readonly Fillup[]; loads: readonly LoadPlaces[];
  /** Other saved days around the picked ones (`contextDates`): their track counts for the fill-up intervals only. */
  context?: readonly DayData[];
}

export function computeTrip({ days, fillups, loads, context = [] }: TripInput): TripResult {
  const sorted = [...days].sort((a, b) => a.day.date.localeCompare(b.day.date));
  const steps = sorted.flatMap((d) => d.steps);
  const tz = sorted.find((d) => d.day.tz)?.day.tz ?? null;
  const zone = zoneByDate(sorted) ?? tz;
  const links = linkTrip({ stops: sorted.flatMap((d) => d.analysis.stops), steps, fillups, loads, tz: zone });
  const segments = sorted.flatMap((d) => d.analysis.segments);
  const rows = sorted.map((d) => timelineRow(d.day.date, d.day.tz, segments, links.stops)).filter((r): r is TimelineRow => r !== null);
  const range: [number, number] | null = steps.length ? [Math.min(...steps.map((s) => s.t0)), Math.max(...steps.map((s) => s.t1))] : null;
  const picked = new Set(sorted.map((d) => d.day.date));
  const extra = context.filter((d) => !picked.has(d.day.date)).flatMap((d) => d.steps);
  const counted = extra.length ? limitToPicked(fillupIntervals(fillups, [...steps, ...extra], zone), links.intervals) : links.intervals;
  const intervals = range ? counted.filter((i) => i.toTs >= range[0] && i.fromTs <= range[1]) : [];
  return { days: sorted, stats: combineStats(sorted.map((d) => d.analysis)), links, rows, intervals, tz, range };
}

/**
 * The zone of each local date: the recorded day's own zone, else the zone of the nearest recorded date. A trip that crosses
 * time zones reads each fill-up in the zone the truck was in that day, not in the first day's. Null when no day has a zone.
 */
export function zoneByDate(days: readonly DayData[]): ((date: string) => string | null) | null {
  const zoned = days.filter((d) => d.day.tz).map((d) => ({ date: d.day.date, tz: d.day.tz!, t: Date.parse(`${d.day.date}T12:00:00Z`) }));
  if (!zoned.length) return null;
  return (date) => {
    const t = Date.parse(`${date}T12:00:00Z`);
    let best = zoned[0]!;
    for (const z of zoned) if (Math.abs(z.t - t) < Math.abs(best.t - t)) best = z;
    return best.tz;
  };
}

const addDay = (date: string, n: number): string => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The other local dates the fill-up intervals overlapping `r` span (± one day for the zone), at most `contextMaxDays`
 * nearest the picked ones, oldest first. Their saved track is read so the intervals count it (`TripInput.context`).
 */
export function contextDates(r: Pick<TripResult, 'intervals' | 'days'>): string[] {
  if (!r.intervals.length) return [];
  const picked = new Set(r.days.map((d) => d.day.date));
  const iso = (ts: number): string => new Date(ts).toISOString().slice(0, 10);
  const from = addDay(iso(Math.min(...r.intervals.map((i) => i.fromTs))), -1);
  const to = addDay(iso(Math.max(...r.intervals.map((i) => i.toTs))), 1);
  const out: string[] = [];
  for (let d = from; d <= to; d = addDay(d, 1)) if (!picked.has(d)) out.push(d);
  const dist = (d: string): number => Math.min(...[...picked].map((p) => Math.abs(Date.parse(d) - Date.parse(p))));
  return out.sort((a, b) => dist(a) - dist(b)).slice(0, TRIP.link.contextMaxDays).sort();
}

/** The selected days as one recorded day, for "Show on map" (the map draws one day; a gap over 5 min breaks the line). */
export function mergedDay(days: readonly RecordedDay[]): RecordedDay | null {
  const first = [...days].sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!first) return null;
  const by = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return { ...first, points: by.flatMap((d) => d.points).sort((a, b) => a.ts - b.ts), motion: [], events: [], vibration: [], weather: by.flatMap((d) => d.weather ?? []).sort((a, b) => a.ts - b.ts) };
}
