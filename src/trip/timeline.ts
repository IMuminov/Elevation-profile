// One timeline row per local day (pure): drive bars by mode, stop bars by kind, whole-hour ticks. Positions are
// fractions (0–1) of the row's span; the DOM view only places them.
import { TRIP } from '../config';
import { wallToEpoch } from '../loads/time';
import type { DriveMode, Segment, Stop, StopKind } from './types';

export interface Piece {
  kind: 'drive' | 'stop';
  startTs: number; endTs: number;
  /** Mode (drive) or stop kind (stop): picks the colour and the legend text. */
  tag: DriveMode | StopKind;
  /** Stops: the index in the list given to `timelineRow` (the view numbers the stop list the same way). */
  ref?: number;
  /** Left and width as fractions of the row. */
  left: number; width: number;
  /** Stops: the whole stop's seconds, before it was cut to this day (an overnight stop spans two rows). */
  wholeS?: number;
}
export interface Tick { ts: number; at: number }
export interface TimelineRow { date: string; startTs: number; endTs: number; pieces: Piece[]; ticks: Tick[] }

const HOUR = 3_600_000;
const nextDate = (date: string): string => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

/** [start, end) of a local calendar date in `tz` (the device's zone when null). */
export const localDayBounds = (date: string, tz: string | null): [number, number] =>
  [wallToEpoch(date, 0, tz ?? undefined), wallToEpoch(nextDate(date), 0, tz ?? undefined)];

/**
 * The row for one day. Its span runs from the first to the last activity on that date, widened to whole hours and to at
 * least `ui.minRowH` hours, so a short day is not a sliver on a 24 h bar.
 */
export function timelineRow(date: string, tz: string | null, segments: readonly Segment[], stops: readonly Stop[]): TimelineRow | null {
  const [dayStart, dayEnd] = localDayBounds(date, tz);
  const clip = <T extends { startTs: number; endTs: number }>(x: T): T | null =>
    x.endTs > dayStart && x.startTs < dayEnd ? { ...x, startTs: Math.max(x.startTs, dayStart), endTs: Math.min(x.endTs, dayEnd) } : null;
  const segs = segments.map(clip).filter((x): x is Segment => x !== null);
  const stps = stops.map((s, ref) => { const c = clip(s); return c ? { s: c, ref, wholeS: (s.endTs - s.startTs) / 1000 } : null; })
    .filter((x): x is { s: Stop; ref: number; wholeS: number } => x !== null);
  const all = [...segs, ...stps.map((x) => x.s)];
  if (!all.length) return null;
  const first = Math.min(...all.map((x) => x.startTs)), last = Math.max(...all.map((x) => x.endTs));
  const startTs = Math.max(dayStart, dayStart + Math.floor((first - dayStart) / HOUR) * HOUR);
  let endTs = Math.min(dayEnd, dayStart + Math.ceil((last - dayStart) / HOUR) * HOUR);
  const minSpan = TRIP.ui.minRowH * HOUR;
  if (endTs - startTs < minSpan) endTs = Math.min(dayEnd, startTs + minSpan);
  const span = endTs - startTs;
  const at = (ts: number): number => (ts - startTs) / span;
  const pieces: Piece[] = [
    ...segs.map((s): Piece => ({ kind: 'drive', startTs: s.startTs, endTs: s.endTs, tag: s.mode, left: at(s.startTs), width: (s.endTs - s.startTs) / span })),
    ...stps.map(({ s, ref, wholeS }): Piece => ({ kind: 'stop', startTs: s.startTs, endTs: s.endTs, tag: s.kind, ref, wholeS, left: at(s.startTs), width: (s.endTs - s.startTs) / span })),
  ].sort((a, b) => a.startTs - b.startTs);
  const hours = Math.round(span / HOUR);
  const step = [1, 2, 3, 4, 6, 12].find((n) => Math.floor(hours / n) + 1 <= TRIP.ui.maxTicks) ?? 12;
  const ticks: Tick[] = [];
  for (let h = 0; h <= hours; h += step) ticks.push({ ts: startTs + h * HOUR, at: (h * HOUR) / span });
  return { date, startTs, endTs, pieces, ticks };
}

/** Midnights of the local dates inside (startTs, endTs) on the clock of `tz`: the day separators of a span chart. */
const dateAt = (ts: number, tz: string): string => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ts);

export function midnightsIn(startTs: number, endTs: number, tz: string): number[] {
  const out: number[] = [];
  for (let d = nextDate(dateAt(startTs, tz)); ; d = nextDate(d)) {
    const ts = wallToEpoch(d, 0, tz);
    if (!(ts < endTs)) break;
    if (ts > startTs) out.push(ts);
  }
  return out;
}

/**
 * The row of any span (a trip, Part 8), on the same terms as a day's row: drive pieces from the segments and stop
 * pieces from the stops (indexed by `ref` as given), cut to [startTs, endTs) and never widened; hour ticks of a step
 * that keeps at most `ui.maxTicks` of them (up to a day apart), counted from local midnight on the clock of `tz`.
 */
export function spanRow(startTs: number, endTs: number, segments: readonly Segment[], stops: readonly Stop[], tz: string): TimelineRow | null {
  const span = endTs - startTs;
  if (!(span > 0)) return null;
  const at = (ts: number): number => (ts - startTs) / span;
  const cut = (a: number, b: number): [number, number] | null => (b > startTs && a < endTs ? [Math.max(a, startTs), Math.min(b, endTs)] : null);
  const pieces: Piece[] = [];
  for (const s of segments) {
    const c = cut(s.startTs, s.endTs);
    if (c) pieces.push({ kind: 'drive', startTs: c[0], endTs: c[1], tag: s.mode, left: at(c[0]), width: (c[1] - c[0]) / span });
  }
  stops.forEach((s, ref) => {
    const c = cut(s.startTs, s.endTs);
    if (c) pieces.push({ kind: 'stop', startTs: c[0], endTs: c[1], tag: s.kind, ref, wholeS: (s.endTs - s.startTs) / 1000, left: at(c[0]), width: (c[1] - c[0]) / span });
  });
  pieces.sort((a, b) => a.startTs - b.startTs);
  const hours = span / HOUR;
  const step = [1, 2, 3, 4, 6, 12, 24].find((n) => Math.floor(hours / n) + 1 <= TRIP.ui.maxTicks) ?? 24;
  // whole local hours from the midnight before the start (a day with a clock change shifts the later ticks by an hour)
  const midnight = wallToEpoch(dateAt(startTs, tz), 0, tz);
  const ticks: Tick[] = [];
  for (let ts = midnight + Math.ceil((startTs - midnight) / (step * HOUR)) * step * HOUR; ts <= endTs; ts += step * HOUR) ticks.push({ ts, at: at(ts) });
  return { date: '', startTs, endTs, pieces, ticks };
}
