// Weather for each driving segment and for the whole trip (pure; PLAN Part 7.2). Wind at the segment's centre time and
// place, scaled from 10 m to the truck's height, split into head and cross wind against the heading; air density;
// wet road. No weather there → still air (zero wind), flagged `noWeather`.
import { WEATHER } from '../config';
import type { Step } from '../trip/steps';
import type { Segment } from '../trip/types';
import { bearing, haversine } from '../util/geo';
import { airDensity, headCross, heightFactor, standardPressureHpa } from './vector';
import type { WeatherAt, WeatherLookup, WeatherSourceName } from './types';

export interface SegmentWeather {
  startTs: number; endTs: number;
  noWeather: boolean;
  /** Wind at the truck's height (m/s): the 10 m model value × the height factor. Null with no weather. */
  windMps: number | null;
  /** Where the wind comes from (degrees), and the truck's heading (degrees; null while the track is too short to tell). */
  fromDeg: number | null; headingDeg: number | null;
  /** Along (positive = against the truck) and across (positive = from the right) the heading, at the truck's height. */
  headMps: number; crossMps: number;
  tempC: number | null; pressureHpa: number | null;
  /** kg/m³; the standard 1.225 with no weather. */
  rho: number;
  wet: boolean;
  gustMps: number | null;
  /** Where the weather came from: the phone's live reading or a backfill source; null with no weather. */
  source: WeatherSourceName | null;
}

/** The step that ends nearest to `ts`. Steps are in time order. */
function nearestStep(steps: readonly Step[], ts: number): Step | null {
  let lo = 0, hi = steps.length - 1;
  if (hi < 0) return null;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (steps[mid]!.t1 < ts) lo = mid + 1; else hi = mid; }
  const a = steps[lo]!, b = lo > 0 ? steps[lo - 1]! : a;
  return Math.abs(a.t1 - ts) <= Math.abs(b.t1 - ts) ? a : b;
}

/** Heading over the segment's middle ±90 s, from where the track was. Null if the truck barely moved. */
export function headingAt(steps: readonly Step[], from: number, to: number, mid: number): number | null {
  const a = nearestStep(steps, Math.max(from, mid - 90_000)), b = nearestStep(steps, Math.min(to, mid + 90_000));
  if (!a || !b) return null;
  const pa: [number, number] = [a.lng, a.lat], pb: [number, number] = [b.lng, b.lat];
  return haversine(pa, pb) < 60 ? null : bearing(pa, pb);
}

export function weatherForSegment(seg: Segment, steps: readonly Step[], field: WeatherLookup): SegmentWeather {
  const mid = (seg.startTs + seg.endTs) / 2;
  const at = nearestStep(steps, mid);
  const w: WeatherAt | null = at ? field.at(at.lng, at.lat, mid) : null;
  const headingDeg = headingAt(steps, seg.startTs, seg.endTs, mid);
  if (!w) return { startTs: seg.startTs, endTs: seg.endTs, noWeather: true, windMps: null, fromDeg: null, headingDeg, headMps: 0, crossMps: 0, tempC: null, pressureHpa: null, rho: WEATHER.stdDensity, wet: false, gustMps: null, source: null };
  const windMps = w.speedMps * heightFactor();
  const hc = headingDeg === null ? { headMps: 0, crossMps: 0 } : headCross(windMps, w.dirDeg, headingDeg);
  const rho = w.tempC === null ? WEATHER.stdDensity : airDensity(w.pressureHpa ?? standardPressureHpa(0), w.tempC);
  return { startTs: seg.startTs, endTs: seg.endTs, noWeather: false, windMps, fromDeg: w.dirDeg, headingDeg, ...hc, tempC: w.tempC, pressureHpa: w.pressureHpa, rho, wet: (w.precipMm ?? 0) >= WEATHER.wetMm, gustMps: w.gustMps, source: w.source ?? field.source };
}

export interface WeatherSummary {
  /** Distance-weighted means over the segments that have weather (m/s at the truck's height; °C; kg/m³). */
  headMps: number | null; crossAbsMps: number | null; windMps: number | null; maxGustMps: number | null;
  tempMinC: number | null; tempMaxC: number | null; rho: number | null;
  wetS: number; noWeatherShare: number;
  /** Share of the time (all segments) whose weather is the phone's own live reading. */
  liveShare: number;
}

export function summarizeWeather(segs: ReadonlyArray<SegmentWeather>, distances: readonly number[]): WeatherSummary {
  let dist = 0, head = 0, cross = 0, wind = 0, rho = 0, wetS = 0, noS = 0, allS = 0, liveS = 0;
  const temps: number[] = [], gusts: number[] = [];
  segs.forEach((s, i) => {
    const d = distances[i] ?? 0, secs = (s.endTs - s.startTs) / 1000;
    allS += secs;
    if (s.noWeather) { noS += secs; return; }
    if (s.source === 'phone') liveS += secs;
    dist += d; head += s.headMps * d; cross += Math.abs(s.crossMps) * d; wind += (s.windMps ?? 0) * d; rho += s.rho * d;
    if (s.wet) wetS += secs;
    if (s.tempC !== null) temps.push(s.tempC);
    if (s.gustMps !== null) gusts.push(s.gustMps);
  });
  const mean = (x: number): number | null => (dist > 0 ? x / dist : null);
  return {
    headMps: mean(head), crossAbsMps: mean(cross), windMps: mean(wind), rho: mean(rho),
    maxGustMps: gusts.length ? Math.max(...gusts) * heightFactor() : null,
    tempMinC: temps.length ? Math.min(...temps) : null, tempMaxC: temps.length ? Math.max(...temps) : null,
    wetS, noWeatherShare: allS > 0 ? noS / allS : 0, liveShare: allS > 0 ? liveS / allS : 0,
  };
}
