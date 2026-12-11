// Engine state while parked (PLAN Part 4.2, pure). The USB port is always powered, so only the phone's own sensors
// and the owner's Engine on/off taps say anything. Unknown stays unknown.
import { TRIP } from '../config';
import { detectStops, stopKind } from './stops';
import type { EngineSource, EngineSpan, EngineState, LoggerEvent, MotionSample, RecordedDay, Stop } from './types';

const E = TRIP.engine;
const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const hourFmt = new Map<string, Intl.DateTimeFormat>();
/** Local hour of day (0–23) in the zone (the device's own when null). */
export function localHour(ts: number, tz: string | null): number {
  const key = tz ?? '';
  let f = hourFmt.get(key);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, ...(tz ? { timeZone: tz } : {}) }); hourFmt.set(key, f); }
  return Number(f.format(ts)) % 24;
}

const stateOf = (m: number): EngineState => (m > E.onAboveVertStd ? 'on' : m < E.offBelowVertStd ? 'off' : 'unknown');

/** Rows that can say something: the truck's own vibration at the nominal sample rate, phone not handled. */
export const usableRow = (r: MotionSample): boolean =>
  r.handled !== true && r.vertStd !== null && r.n >= E.nominalN[0] && r.n <= E.nominalN[1];

/** Spans from the rolling median of `vert_std` over the stop's usable rows. */
function sensorSpans(rows: readonly MotionSample[], start: number, end: number): EngineSpan[] {
  const out: EngineSpan[] = [];
  const reach = E.rowReachS * 1000;
  rows.forEach((r, i) => {
    let lo = i, hi = i;
    while (lo > 0 && r.ts - rows[lo - 1]!.ts <= E.halfWindowS * 1000) lo--;
    while (hi < rows.length - 1 && rows[hi + 1]!.ts - r.ts <= E.halfWindowS * 1000) hi++;
    while (hi - lo + 1 < E.minRows && (lo > 0 || hi < rows.length - 1)) { // near the stop's edge: borrow the nearest rows
      if (lo > 0 && (hi === rows.length - 1 || r.ts - rows[lo - 1]!.ts <= rows[hi + 1]!.ts - r.ts)) lo--; else hi++;
    }
    const enough = hi - lo + 1 >= E.minRows && rows[hi]!.ts - rows[lo]!.ts <= E.maxWindowS * 1000;
    const state: EngineState = enough ? stateOf(median(rows.slice(lo, hi + 1).map((x) => x.vertStd as number))) : 'unknown';
    const prevTs = i > 0 ? rows[i - 1]!.ts : null, nextTs = i < rows.length - 1 ? rows[i + 1]!.ts : null;
    const a = prevTs === null ? r.ts - reach : r.ts - Math.min((r.ts - prevTs) / 2, reach);
    const b = nextTs === null ? r.ts + reach : r.ts + Math.min((nextTs - r.ts) / 2, reach);
    out.push({ startTs: Math.max(start, a), endTs: Math.min(end, b), state });
  });
  return out.filter((s) => s.endTs > s.startTs);
}

/** The owner's taps: each holds from its time to the next tap or the end of the stop. */
function labelSpans(events: readonly LoggerEvent[], start: number, end: number): EngineSpan[] {
  const taps = events
    .filter((e) => e.type === 'engine_label' && e.ts >= start - E.labelLeadS * 1000 && e.ts <= end && /^(on|off)$/i.test(e.detail.trim()))
    .sort((a, b) => a.ts - b.ts);
  return taps.map((t, i) => ({
    startTs: Math.max(start, t.ts), endTs: Math.min(end, taps[i + 1]?.ts ?? end), state: t.detail.trim().toLowerCase() as EngineState,
  })).filter((s) => s.endTs > s.startTs);
}

/** Layers: the first layer with a verdict for a moment wins. Everything else is 'unknown'. Equal neighbours merge. */
function overlay(start: number, end: number, layers: readonly (readonly EngineSpan[])[]): EngineSpan[] {
  const cuts = [...new Set([start, end, ...layers.flatMap((l) => l.flatMap((s) => [s.startTs, s.endTs]))])]
    .filter((t) => t >= start && t <= end).sort((a, b) => a - b);
  const out: EngineSpan[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!, b = cuts[i + 1]!, mid = (a + b) / 2;
    let state: EngineState = 'unknown';
    for (const l of layers) {
      const hit = l.find((s) => s.startTs <= mid && mid < s.endTs && s.state !== 'unknown');
      if (hit) { state = hit.state; break; }
    }
    const last = out[out.length - 1];
    if (last && last.state === state) last.endTs = b; else out.push({ startTs: a, endTs: b, state });
  }
  return out;
}

/** With no usable rows at all: long stops around the night are off, short ones on, the rest unknown. */
export function heuristicState(start: number, end: number, tz: string | null): EngineState {
  const h = (end - start) / 3_600_000;
  const hour = localHour((start + end) / 2, tz);
  const night = hour >= E.nightFromH || hour < E.nightToH;
  return h > E.nightMinH && night ? 'off' : h * 60 < E.shortStopMin ? 'on' : 'unknown';
}

export function engineForStop(
  base: Pick<Stop, 'startTs' | 'endTs' | 'lng' | 'lat'>, motion: readonly MotionSample[], events: readonly LoggerEvent[], tz: string | null,
): Stop {
  const { startTs: a, endTs: b } = base;
  const rows = motion.filter((r) => r.ts >= a && r.ts <= b && usableRow(r));
  const labels = labelSpans(events, a, b);
  const sensor = sensorSpans(rows, a, b);
  const heuristic: EngineSpan[] = rows.length ? [] : [{ startTs: a, endTs: b, state: heuristicState(a, b, tz) }];
  const spans = overlay(a, b, [labels, sensor, heuristic]);
  const secs = (st: EngineState) => spans.filter((s) => s.state === st).reduce((t, s) => t + (s.endTs - s.startTs) / 1000, 0);
  const onS = secs('on'), offS = secs('off'), unknownS = secs('unknown'), total = onS + offS + unknownS;
  const labelled = labels.reduce((t, s) => t + (s.endTs - s.startTs) / 1000, 0);
  const engineSource: EngineSource = labelled * 2 > total ? 'label' : rows.length ? 'sensor' : 'heuristic';
  const engine: EngineState = onS * 2 > total ? 'on' : offS * 2 > total ? 'off' : 'unknown';
  return { ...base, kind: stopKind(a, b), engine, engineSource, engineSpans: spans, onS, offS, unknownS };
}

/** The day's stops with their engine state. */
export function stopsWithEngine(day: RecordedDay): Stop[] {
  return detectStops(day.points).map((s) => engineForStop(s, day.motion, day.events, day.tz));
}
