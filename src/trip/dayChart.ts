// Design G7 (pure): one day, or any span (a trip, Weeks Part 8), on one time axis. The activity strip has three classes (driving, stopped, held: a stop of
// `heldMinS` or more), and the speed and altitude are binned on the same axis so their lines sit under the strip. Every
// position is a fraction (0–1) of the timeline row's span; the view only places them.
import { TRIP } from '../config';
import type { Step } from './steps';
import { midnightsIn, spanRow, type TimelineRow } from './timeline';
import type { Segment, Stop } from './types';
import type { TrackPoint } from './types';

export type Activity = 'drive' | 'stop' | 'held';

export interface ActivityPiece {
  cls: Activity;
  startTs: number; endTs: number;
  left: number; width: number;
  /** Stops: the index in the trip's stop list (the view numbers stops the same way). */
  ref?: number;
}

/** One bin's mean at its middle. `at` is a fraction of the row; `v` is SI (m/s or m). */
export interface SeriesPoint { at: number; v: number }

export interface DayChartData {
  activity: ActivityPiece[];
  /** Runs of consecutive bins; a bin with no fix ends a run (the line breaks there). */
  speed: SeriesPoint[][];
  alt: SeriesPoint[][];
  /** Seconds in each activity class within the row. */
  totals: Record<Activity, number>;
  topSpeedMps: number | null;
  altRange: [number, number] | null;
}

export interface DayChartOptions { heldMinS: number; binS: number }

const DEFAULTS: DayChartOptions = { heldMinS: TRIP.ui.heldMinS, binS: TRIP.ui.chartBinS };

/** Means per bin over [startTs, endTs), split into runs of consecutive filled bins. */
export function binSeries(samples: ReadonlyArray<{ ts: number; v: number; w: number }>, startTs: number, endTs: number, binS: number): SeriesPoint[][] {
  const span = endTs - startTs;
  if (!(span > 0) || !(binS > 0)) return [];
  const binMs = binS * 1000;
  const n = Math.ceil(span / binMs);
  const sum = new Float64Array(n), wt = new Float64Array(n);
  for (const s of samples) {
    if (!(s.ts >= startTs && s.ts < endTs) || !Number.isFinite(s.v) || !(s.w > 0)) continue;
    const i = Math.floor((s.ts - startTs) / binMs);
    sum[i] = sum[i]! + s.v * s.w;
    wt[i] = wt[i]! + s.w;
  }
  const runs: SeriesPoint[][] = [];
  let cur: SeriesPoint[] | null = null;
  for (let i = 0; i < n; i++) {
    if (wt[i]! > 0) {
      const mid = Math.min(endTs, startTs + (i + 0.5) * binMs);
      (cur ??= []).push({ at: (mid - startTs) / span, v: sum[i]! / wt[i]! });
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs;
}

/**
 * The activity strip of one row: drive pieces of every mode become "drive"; stops are "stop" or "held". "Held" is decided
 * on the whole stop (`wholeS`), not on the piece cut to this day, so an overnight stop is held on both days.
 */
export function activityPieces(row: TimelineRow, heldMinS: number): ActivityPiece[] {
  return row.pieces.map((p) => {
    const cls: Activity = p.kind === 'drive' ? 'drive' : (p.wholeS ?? (p.endTs - p.startTs) / 1000) >= heldMinS ? 'held' : 'stop';
    return { cls, startTs: p.startTs, endTs: p.endTs, left: p.left, width: p.width, ...(p.ref !== undefined ? { ref: p.ref } : {}) };
  });
}

export function dayChartData(row: TimelineRow, steps: readonly Step[], points: readonly TrackPoint[], o: Partial<DayChartOptions> = {}): DayChartData {
  const opt = { ...DEFAULTS, ...o };
  const activity = activityPieces(row, opt.heldMinS);
  const totals: Record<Activity, number> = { drive: 0, stop: 0, held: 0 };
  for (const a of activity) totals[a.cls] += (a.endTs - a.startTs) / 1000;
  // a step's speed belongs to its later fix; standing steps count as 0 so a stop pulls the line down to the axis
  const speed = binSeries(steps.map((s) => ({ ts: s.t1, v: s.moving ? s.speedMps : 0, w: Math.max(s.dt, 0.001) })), row.startTs, row.endTs, opt.binS);
  const alt = binSeries(points.filter((p) => p.altM !== null).map((p) => ({ ts: p.ts, v: p.altM!, w: 1 })), row.startTs, row.endTs, opt.binS);
  const sp = speed.flat().map((p) => p.v), al = alt.flat().map((p) => p.v);
  return {
    activity, speed, alt, totals,
    topSpeedMps: sp.length ? Math.max(...sp) : null,
    altRange: al.length ? [Math.min(...al), Math.max(...al)] : null,
  };
}

/**
 * The altitude area's vertical domain: the day's range, widened to at least `minSpanM` about its middle. A flat day
 * (one altitude all day) then fills half the strip instead of collapsing onto the baseline as a hairline.
 */
export function altDomain(range: readonly [number, number], minSpanM: number): [number, number] {
  const [lo, hi] = range;
  const pad = Math.max(0, minSpanM - (hi - lo)) / 2;
  return [lo - pad, hi + pad];
}

/** The point of `runs` nearest to `at` within `maxGap` (a fraction of the row), else null (no line there). */
export function nearestAt(runs: readonly SeriesPoint[][], at: number, maxGap: number): SeriesPoint | null {
  let best: SeriesPoint | null = null;
  for (const run of runs) for (const p of run) if (!best || Math.abs(p.at - at) < Math.abs(best.at - at)) best = p;
  return best && Math.abs(best.at - at) <= maxGap ? best : null;
}

/** The activity piece under `at`, else null (between pieces: no fix, or a short pause that is not a stop). */
export const activityAt = (pieces: readonly ActivityPiece[], at: number): ActivityPiece | null =>
  pieces.find((p) => at >= p.left && at <= p.left + p.width) ?? null;

/** A span's chart: the day chart's data over the span's row, plus the local midnights inside it (day separators). */
export interface SpanChartData extends DayChartData { row: TimelineRow; binS: number; midnights: { ts: number; at: number }[] }

/** The bin length for a span: the day chart's, made longer so a long span keeps at most `maxBins` bins. */
export const spanBinS = (spanMs: number, maxBins: number, minBinS: number = TRIP.ui.chartBinS): number =>
  Math.max(minBinS, Math.ceil(spanMs / 1000 / Math.max(1, maxBins) / 60) * 60);

/**
 * The chart of [startTs, endTs) from the minute samples read as steps (`stepsOf`) and the span's segments and stops (in
 * the order they are numbered). No altitude: the samples carry none (the points of a raw day can be passed instead).
 * Null when the span has no length.
 */
export function spanChartData(
  span: { startTs: number; endTs: number }, steps: readonly Step[], segments: readonly Segment[], stops: readonly Stop[],
  o: { tz: string; maxBins: number; points?: readonly TrackPoint[]; heldMinS?: number },
): SpanChartData | null {
  const row = spanRow(span.startTs, span.endTs, segments, stops, o.tz);
  if (!row) return null;
  const binS = spanBinS(span.endTs - span.startTs, o.maxBins);
  const c = dayChartData(row, steps, o.points ?? [], { binS, ...(o.heldMinS !== undefined ? { heldMinS: o.heldMinS } : {}) });
  const len = span.endTs - span.startTs;
  return { ...c, row, binS, midnights: midnightsIn(span.startTs, span.endTs, o.tz).map((ts) => ({ ts, at: (ts - span.startTs) / len })) };
}
