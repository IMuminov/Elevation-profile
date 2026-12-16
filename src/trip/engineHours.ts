// The dash's trip engine hours between two fill-ups, split into driving and idle (owner, 2026-12-12; pure). The engine
// hours entered at the later fill-up (the counter is reset at every fill-up) are the fact: how long the engine ran.
//   driving = the track's driving segments (highway cruise, slow highway, city, creep: the Trip Logger's modes)
//           + the trip miles the track does not hold, at the Trip Logger's running average speed (ground miles ÷ moving
//             time over the interval's track, else over the whole trip, else TRIP.engineHours.fallbackRunMph)
//   idle    = engine hours − driving
// The idle is then placed on the stops: first where the phone felt the engine running, then where it could not tell;
// what is left ran while the phone recorded nothing. The phone's guess never overrules the engine hours: when it felt
// more idle than the hours allow, the extra is turned off.
import { TRIP } from '../config';
import { M_PER_MI } from '../util/units';
import type { FillupInterval } from './intervals';
import type { DriveMode, EngineSpan, EngineState, Segment, Stop } from './types';

export interface EngineTime {
  /** The trip engine hours entered (s). */
  engineS: number;
  /** Driving in the track, by Trip Logger mode (s). */
  modeS: Record<DriveMode, number>;
  trackDrivingS: number;
  /** Trip miles the track does not hold (ground), and the time they took at `runMph`. */
  untrackedMi: number;
  untrackedDrivingS: number;
  /** The running average speed used (ground mph) and where it came from. */
  runMph: number;
  runMphSource: 'interval' | 'trip' | 'assumed';
  /** Engine time that was not driving: all of it idle. */
  idleS: number;
  /** …of which at the stops the phone recorded, and the rest while it recorded nothing. */
  idleAtStopsS: number;
  idleOffTrackS: number;
  /** Driving worked out above the engine hours (s): the running average speed was too low for the miles without track. */
  overS: number;
}

export const DRIVE_MODES: readonly DriveMode[] = ['cruise', 'highway-slow', 'city', 'creep'];
const clip = (a: number, b: number, from: number, to: number): number => Math.max(0, Math.min(b, to) - Math.max(a, from));

/** Seconds of the stops' engine-on and engine-unknown spans inside [from, to]. */
function stopStates(stops: readonly Stop[], from: number, to: number): { onS: number; unknownS: number } {
  let onS = 0, unknownS = 0;
  for (const s of stops) for (const e of s.engineSpans) {
    const c = clip(e.startTs, e.endTs, from, to) / 1000;
    if (e.state === 'on') onS += c; else if (e.state === 'unknown') unknownS += c;
  }
  return { onS, unknownS };
}

/**
 * The split of one interval's engine hours; null without engine hours. `segments` and `stops` are the track's (any
 * order); `movedMi` is the straight-line distance of the holes in the track where the truck moved (used for the miles
 * without track when no trip miles were entered).
 */
export function engineTime(i: FillupInterval, segments: readonly Segment[], stops: readonly Stop[], movedMi = 0): EngineTime | null {
  if (i.engineMinutes === null || !(i.engineMinutes > 0)) return null;
  const from = i.fromTs, to = i.toTs;
  const modeS: Record<DriveMode, number> = { cruise: 0, 'highway-slow': 0, city: 0, creep: 0 };
  let distM = 0, movingS = 0, allM = 0, allS = 0;
  for (const s of segments) {
    allM += s.distanceM; allS += s.movingS;
    const len = (s.endTs - s.startTs) / 1000;
    const c = clip(s.startTs, s.endTs, from, to) / 1000;
    if (c <= 0 || len <= 0) continue;
    modeS[s.mode] += s.movingS * (c / len);
    distM += s.distanceM * (c / len);
    movingS += s.movingS * (c / len);
  }
  const mph = (m: number, sec: number): number => (m / M_PER_MI) / (sec / 3600);
  const own = movingS > 0 && distM > 0, trip = allS > 0 && allM > 0;
  const runMph = own ? mph(distM, movingS) : trip ? mph(allM, allS) : TRIP.engineHours.fallbackRunMph;
  const trackDrivingS = DRIVE_MODES.reduce((t, m) => t + modeS[m], 0);
  const untrackedMi = i.milesOdometer !== null ? Math.max(0, i.milesOdometer - (i.milesGps ?? 0)) : Math.max(0, movedMi);
  const untrackedDrivingS = runMph > 0 ? (untrackedMi / runMph) * 3600 : 0;
  const engineS = i.engineMinutes * 60;
  const rest = engineS - trackDrivingS - untrackedDrivingS;
  const idleS = Math.max(0, rest);
  const st = stopStates(stops, from, to);
  const idleAtStopsS = Math.min(idleS, st.onS + st.unknownS);
  return {
    engineS, modeS, trackDrivingS, untrackedMi, untrackedDrivingS, runMph, runMphSource: own ? 'interval' : trip ? 'trip' : 'assumed',
    idleS, idleAtStopsS, idleOffTrackS: idleS - idleAtStopsS, overS: Math.max(0, -rest),
  };
}

/** Spans with the part inside [from, to] re-labelled: of each `on` span the first `onShare` stays on, of each `unknown`
 *  span the first `unknownShare` becomes on; the rest of both is off. Neighbouring spans of one state are joined. */
function relabel(spans: readonly EngineSpan[], from: number, to: number, onShare: number, unknownShare: number): EngineSpan[] {
  const out: EngineSpan[] = [];
  const push = (startTs: number, endTs: number, state: EngineState): void => {
    if (endTs <= startTs) return;
    const last = out[out.length - 1];
    if (last && last.state === state && last.endTs === startTs) last.endTs = endTs; else out.push({ startTs, endTs, state });
  };
  for (const e of spans) {
    const a = Math.max(e.startTs, from), b = Math.min(e.endTs, to);
    if (b <= a || e.state === 'off') { push(e.startTs, e.endTs, e.state); continue; }
    const share = e.state === 'on' ? onShare : unknownShare;
    const mid = a + (b - a) * share;
    push(e.startTs, a, e.state);
    push(a, mid, 'on');
    push(mid, b, 'off');
    push(b, e.endTs, e.state);
  }
  return out;
}

/**
 * Stops with their engine state settled by the engine hours inside each interval of `times` (interval → its split): the
 * engine-on time at the stops becomes the split's `idleAtStopsS`, so nothing stays "unknown" there.
 */
export function applyEngineHours(stops: readonly Stop[], times: ReadonlyArray<{ fromTs: number; toTs: number; t: EngineTime }>): Stop[] {
  let out = stops.map((s) => ({ ...s, engineSpans: s.engineSpans.map((e) => ({ ...e })) }));
  for (const { fromTs, toTs, t } of times) {
    const st = stopStates(out, fromTs, toTs);
    const target = t.idleAtStopsS;
    const onShare = st.onS > 0 ? Math.min(1, target / st.onS) : 0;
    const unknownShare = st.unknownS > 0 && target > st.onS ? Math.min(1, (target - st.onS) / st.unknownS) : 0;
    out = out.map((s) => {
      if (s.endTs <= fromTs || s.startTs >= toTs) return s;
      const engineSpans = relabel(s.engineSpans, fromTs, toTs, onShare, unknownShare);
      const sum = (k: EngineState): number => engineSpans.filter((e) => e.state === k).reduce((x, e) => x + (e.endTs - e.startTs) / 1000, 0);
      const onS = sum('on'), offS = sum('off'), unknownS = sum('unknown'), total = onS + offS + unknownS;
      const engine: EngineState = onS * 2 > total ? 'on' : offS * 2 > total ? 'off' : 'unknown';
      return { ...s, engineSpans, onS, offS, unknownS, engine, engineSource: 'hours' as const };
    });
  }
  return out;
}

const hm = (sec: number): string => { const m = Math.round(sec / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const MODE_TEXT: Record<DriveMode, string> = { cruise: 'highway cruise', 'highway-slow': 'slow highway', city: 'city', creep: 'creeping' };

/** "Engine hours 16:20: driving 8:57 (6:10 highway cruise, …; 1:47 for 103 mi without track at 58 mph), idle 8:41 (6:02 at stops, 2:39 while the phone recorded nothing)." */
export function engineText(t: EngineTime): string {
  const modes = DRIVE_MODES.filter((m) => t.modeS[m] >= 60).map((m) => `${hm(t.modeS[m])} ${MODE_TEXT[m]}`);
  if (t.untrackedDrivingS >= 60) {
    const how = t.runMphSource === 'assumed' ? `${Math.round(t.runMph)} mph assumed` : `the ${Math.round(t.runMph)} mph running average`;
    modes.push(`${hm(t.untrackedDrivingS)} for ${Math.round(t.untrackedMi)} mi without track at ${how}`);
  }
  const driving = t.trackDrivingS + t.untrackedDrivingS;
  const idle = [t.idleAtStopsS >= 60 ? `${hm(t.idleAtStopsS)} at stops` : '', t.idleOffTrackS >= 60 ? `${hm(t.idleOffTrackS)} while the phone recorded nothing` : ''].filter(Boolean);
  const pct = t.engineS > 0 ? Math.round((t.idleS / t.engineS) * 100) : 0;
  return `Engine hours ${hm(t.engineS)}: driving ${hm(Math.min(driving, t.engineS))}${modes.length ? ` (${modes.join(', ')})` : ''}, idle ${hm(t.idleS)} (${pct} %${idle.length ? `: ${idle.join(', ')}` : ''}).`
    + (t.overS >= 600 ? ` The driving worked out ${hm(t.overS)} longer than the engine hours: the miles without track went faster than the running average.` : '');
}
