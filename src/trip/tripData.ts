// The Trips view's model (pure): selected recorded days + the bot's fill-ups and loads → analysis, links, stats and
// timeline rows. Analysis of a day is kept (`prepareDay`) so changing the selection does not redo it.
import type { Fillup } from '../fuel/fillups';
import { analyzeDay, type DayAnalysis } from './analyze';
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

export interface TripInput { days: readonly DayData[]; fillups: readonly Fillup[]; loads: readonly LoadPlaces[] }

export function computeTrip({ days, fillups, loads }: TripInput): TripResult {
  const sorted = [...days].sort((a, b) => a.day.date.localeCompare(b.day.date));
  const steps = sorted.flatMap((d) => d.steps);
  const tz = sorted.find((d) => d.day.tz)?.day.tz ?? null;
  const links = linkTrip({ stops: sorted.flatMap((d) => d.analysis.stops), steps, fillups, loads, tz });
  const segments = sorted.flatMap((d) => d.analysis.segments);
  const rows = sorted.map((d) => timelineRow(d.day.date, d.day.tz, segments, links.stops)).filter((r): r is TimelineRow => r !== null);
  const range: [number, number] | null = steps.length ? [Math.min(...steps.map((s) => s.t0)), Math.max(...steps.map((s) => s.t1))] : null;
  const intervals = range ? links.intervals.filter((i) => i.toTs >= range[0] && i.fromTs <= range[1]) : [];
  return { days: sorted, stats: combineStats(sorted.map((d) => d.analysis)), links, rows, intervals, tz, range };
}

/** The selected days as one recorded day, for "Show on map" (the map draws one day; a gap over 5 min breaks the line). */
export function mergedDay(days: readonly RecordedDay[]): RecordedDay | null {
  const first = [...days].sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!first) return null;
  const by = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return { ...first, points: by.flatMap((d) => d.points).sort((a, b) => a.ts - b.ts), motion: [], events: [], vibration: [], weather: by.flatMap((d) => d.weather ?? []).sort((a, b) => a.ts - b.ts) };
}
