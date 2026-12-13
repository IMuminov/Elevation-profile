// Weather of a trip (docs/WEEKS_TRIPS_PLAN.md §4.5), cut to the trip from the weather of its days
// (`computeTripWeather`): temperature low, high and mean, mean head or tail wind, wet and snow time. And a week's road
// and weather line (§6.2 section 10): the sum over its trips; gaps get no terrain or weather of their own;
// a trip whose terrain is not physically possible or with too little of it trusted (`terrainProblem`)
// adds no climb or highest point. Pure.
import { WORK } from '../config';
import type { TripWeather } from '../trip/tripWeather';
import type { Segment } from '../trip/types';
import { summarizeWeather } from '../weather/segmentWeather';
import { terrainProblem } from './terrainOf';
import type { Trip, TripWeatherSum } from './types';

/** The weather of the segments whose middle is in [fromTs, toTs]; null when none of them has weather. */
export function weatherOf(wx: Pick<TripWeather, 'segs'>, segments: readonly Segment[], fromTs: number, toTs: number): TripWeatherSum | null {
  if (wx.segs.length !== segments.length) return null;
  const idx = segments.map((s, i) => ({ s, i })).filter(({ s }) => { const m = (s.startTs + s.endTs) / 2; return m >= fromTs && m <= toTs; }).map(({ i }) => i);
  const segs = idx.map((i) => wx.segs[i]!);
  if (!segs.some((s) => !s.noWeather)) return null;
  const sum = summarizeWeather(segs, idx.map((i) => segments[i]!.distanceM));
  let tS = 0, tSum = 0, snowS = 0;
  for (const s of segs) {
    const sec = (s.endTs - s.startTs) / 1000;
    if (s.noWeather) continue;
    if (s.tempC !== null) { tS += sec; tSum += s.tempC * sec; }
    if (s.wet && s.tempC !== null && s.tempC <= WORK.enrich.snowMaxC) snowS += sec;
  }
  return { tempMinC: sum.tempMinC, tempMaxC: sum.tempMaxC, tempMeanC: tS > 0 ? tSum / tS : null, headMps: sum.headMps, wetS: sum.wetS, snowS };
}

/** A week's road and weather (§6.2 section 10); null when no trip of it has either. */
export interface WeekRoad { climbM: number | null; maxElevM: number | null; headMps: number | null; tempMinC: number | null; tempMaxC: number | null; wetS: number | null; trips: number }

export function weekRoad(trips: readonly Pick<Trip, 'terrain' | 'weather' | 'miles'>[]): WeekRoad | null {
  const withT = trips.filter((t) => t.terrain && !terrainProblem(t.terrain)), withW = trips.filter((t) => t.weather);
  if (!withT.length && !withW.length) return null;
  const nums = (xs: (number | null)[]): number[] => xs.filter((x): x is number => x !== null);
  const temps = withW.flatMap((t) => nums([t.weather!.tempMinC, t.weather!.tempMaxC]));
  // the mean head wind, by the trips' loaded miles (each trip once when a trip has none)
  const heads = withW.filter((t) => t.weather!.headMps !== null).map((t) => ({ v: t.weather!.headMps!, w: t.miles.loaded?.v ?? 1 }));
  const hw = heads.reduce((a, x) => a + x.w, 0);
  const maxE = nums(withT.map((t) => t.terrain!.maxElevM));
  return {
    climbM: withT.length ? withT.reduce((a, t) => a + t.terrain!.climbM, 0) : null,
    maxElevM: maxE.length ? Math.max(...maxE) : null,
    headMps: hw > 0 ? heads.reduce((a, x) => a + x.v * x.w, 0) / hw : null,
    tempMinC: temps.length ? Math.min(...temps) : null,
    tempMaxC: temps.length ? Math.max(...temps) : null,
    wetS: withW.length ? withW.reduce((a, t) => a + t.weather!.wetS, 0) : null,
    trips: new Set([...withT, ...withW]).size,
  };
}
