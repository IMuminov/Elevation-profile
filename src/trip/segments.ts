// Driving modes (PLAN Part 4.3, pure): 60 s windows of GPS speed between stops, joined into segments.
import { TRIP } from '../config';
import { MPS_PER_MPH } from '../truck/config';
import type { Step } from './steps';
import type { DriveMode, DriveWindow, HarshEvent, Segment } from './types';

const M = TRIP.mode;

/** What the report needs from a day's moving stretches. */
export interface Drive {
  windows: DriveWindow[];
  segments: Segment[];
  /** Standing seconds outside stops (traffic lights, queues): the engine is taken to be running. */
  standstillS: number;
  /** Seconds of steps inside stretches, moving. */
  movingS: number;
  distanceM: number;
}

function percentile(sorted: readonly number[], q: number): number {
  const x = (sorted.length - 1) * q, lo = Math.floor(x), hi = Math.ceil(x);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (x - lo);
}

export function modeOf(meanMph: number, spreadMph: number, stopStartsPerKm: number): DriveMode {
  if (meanMph < M.creepMaxMph) return 'creep';
  if (meanMph >= M.cruiseMinMph && spreadMph < M.cruiseSpreadMph) return 'cruise';
  if (meanMph >= M.slowMinMph) return 'highway-slow';
  return stopStartsPerKm >= M.cityStopStartsPerKm ? 'city' : 'highway-slow';
}

function windowOf(steps: readonly Step[]): DriveWindow {
  const first = steps[0]!, last = steps[steps.length - 1]!;
  const durS = steps.reduce((t, s) => t + s.dt, 0);
  const distanceM = steps.reduce((t, s) => t + s.driveM, 0);
  const speeds = steps.map((s) => s.speedMps / MPS_PER_MPH).sort((a, b) => a - b);
  let stopStarts = 0;
  for (let i = 1; i < steps.length; i++) if (!steps[i - 1]!.moving && steps[i]!.moving) stopStarts++;
  const meanMps = durS > 0 ? distanceM / durS : 0;
  const spreadMph = percentile(speeds, 0.9) - percentile(speeds, 0.1);
  const mode = modeOf(meanMps / MPS_PER_MPH, spreadMph, distanceM > 0 ? stopStarts / (distanceM / 1000) : 0);
  return { startTs: first.t0, endTs: last.t1, durS, distanceM, meanMps, spreadMph, stopStarts, mode };
}

/** Runs of steps that are not inside a stop and have no hole longer than `driveGapS`. */
function stretches(steps: readonly Step[], stops: readonly { startTs: number; endTs: number }[]): Step[][] {
  const out: Step[][] = [];
  let cur: Step[] = [];
  let si = 0;
  for (const s of steps) {
    const mid = (s.t0 + s.t1) / 2;
    while (si < stops.length && stops[si]!.endTs < mid) si++;
    const inStop = si < stops.length && stops[si]!.startTs <= mid;
    const prev = cur[cur.length - 1];
    if (inStop || s.dt > M.driveGapS || (prev && s.t0 !== prev.t1)) {
      if (cur.length) out.push(cur);
      cur = [];
    }
    if (!inStop && s.dt <= M.driveGapS) cur.push(s);
  }
  if (cur.length) out.push(cur);
  return out;
}

function windowsOf(stretch: readonly Step[]): Step[][] {
  const groups: Step[][] = [];
  let cur: Step[] = [], dur = 0;
  for (const s of stretch) {
    cur.push(s); dur += s.dt;
    if (dur >= M.windowS) { groups.push(cur); cur = []; dur = 0; }
  }
  if (cur.length) {
    if (dur >= M.minLastWindowS || !groups.length) groups.push(cur); else groups[groups.length - 1]!.push(...cur);
  }
  return groups;
}

export function analyzeDrive(steps: readonly Step[], stops: readonly { startTs: number; endTs: number }[], harsh: readonly HarshEvent[] = []): Drive {
  const windows: DriveWindow[] = [], segments: Segment[] = [];
  let standstillS = 0, movingS = 0, distanceM = 0;
  for (const stretch of stretches(steps, stops)) {
    for (const s of stretch) { if (s.moving) { movingS += s.dt; distanceM += s.driveM; } else standstillS += s.dt; }
    const groups = windowsOf(stretch);
    let seg: Segment | null = null, prevEnd = -1;
    for (const g of groups) {
      const w = windowOf(g);
      windows.push(w);
      let acc = 0;
      for (let i = 1; i < g.length; i++) acc += Math.max(0, 0.5 * (g[i]!.speedMps ** 2 - g[i - 1]!.speedMps ** 2));
      const moveS = g.reduce((t, s) => t + (s.moving ? s.dt : 0), 0);
      if (seg && seg.mode === w.mode && w.startTs === prevEnd && (w.endTs - seg.startTs) / 1000 <= M.maxSegmentS) {
        seg.endTs = w.endTs; seg.distanceM += w.distanceM; seg.movingS += moveS; seg.windows++; seg.posAccelJPerKg += acc;
      } else {
        seg = { startTs: w.startTs, endTs: w.endTs, mode: w.mode, distanceM: w.distanceM, movingS: moveS, windows: 1, meanSpeedMps: 0, posAccelJPerKg: acc, harshEvents: 0 };
        segments.push(seg);
      }
      prevEnd = w.endTs;
    }
  }
  for (const s of segments) {
    s.meanSpeedMps = s.endTs > s.startTs ? s.distanceM / ((s.endTs - s.startTs) / 1000) : 0;
    s.harshEvents = harsh.filter((e) => e.ts >= s.startTs && e.ts <= s.endTs).length;
  }
  return { windows, segments, standstillS, movingS, distanceM };
}

