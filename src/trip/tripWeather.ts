// The Trips view's weather model (pure): a WeatherField + the analysed days → wind per segment, a trip summary, and the
// readings under the timeline's ticks. All figures come from the weather model or airport observations: estimated.
import { WEATHER } from '../config';
import type { WeatherField } from '../weather/field';
import { summarizeWeather, weatherForSegment, type SegmentWeather, type WeatherSummary } from '../weather/segmentWeather';
import type { WeatherSourceName } from '../weather/types';
import type { TripResult } from './tripData';

export interface TickWx { fromDeg: number; speedMps: number; tempC: number | null; wet: boolean }
export interface TripWeather {
  segs: SegmentWeather[];
  summary: WeatherSummary;
  source: WeatherSourceName | null;
  /** The reading at a time on the track (10 m wind as the source gives it), null with no fix or no weather near. */
  tickAt(ts: number): TickWx | null;
}

export function computeTripWeather(r: TripResult, field: WeatherField): TripWeather {
  const steps = r.days.flatMap((d) => d.steps);
  const segments = r.days.flatMap((d) => d.analysis.segments);
  const segs = segments.map((s) => weatherForSegment(s, steps, field));
  return {
    segs,
    summary: summarizeWeather(segs, segments.map((s) => s.distanceM)),
    source: field.series[0]?.source ?? null,
    tickAt(ts) {
      let best: (typeof steps)[number] | null = null;
      for (const s of steps) if (Math.abs(s.t1 - ts) <= WEATHER.tickReachMs && (!best || Math.abs(s.t1 - ts) < Math.abs(best.t1 - ts))) best = s;
      const w = best ? field.at(best.lng, best.lat, ts) : null;
      return w ? { fromDeg: w.dirDeg, speedMps: w.speedMps, tempC: w.tempC, wet: (w.precipMm ?? 0) >= WEATHER.wetMm } : null;
    },
  };
}
