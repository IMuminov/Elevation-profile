// Driving on a trip (docs/WEEKS_TRIPS_PLAN.md §4.5 "Driving", §6.3 section 12, Part 8), read off the day facts of its
// loaded phase: mean moving speed, cruise speed (GPS), time over the target speed and harsh events. Samples and
// segments cut by the span are counted by their share of time inside it. Pure.
import { TRIP } from '../config';
import type { Segment } from '../trip/types';
import { MPS_PER_MPH } from '../truck/config';
import { M_PER_MI } from '../util/units';
import type { FactSample } from './dayFacts';
import type { TripDriving } from './types';

const shareIn = (a: number, b: number, from: number, to: number): number => {
  const len = b - a;
  const c = Math.max(0, Math.min(b, to) - Math.max(a, from));
  return len > 0 ? c / len : a >= from && a < to ? 1 : 0;
};

/** The driving of [fromTs, toTs); null when the track has no moving time in it. */
export function drivingOf(samples: readonly FactSample[], segments: readonly Segment[], fromTs: number, toTs: number, targetMph: number = TRIP.model.targetGpsMph): TripDriving | null {
  let movingS = 0, metres = 0, overS = 0;
  for (const s of samples) {
    if (s.t1 <= fromTs || s.t0 >= toTs) continue;
    const k = shareIn(s.t0, s.t1, fromTs, toTs);
    movingS += s.mv * k; metres += s.m * k;
    // a sample's mean speed stands for its moving seconds
    if (s.mv > 0 && s.m / s.mv > targetMph * MPS_PER_MPH) overS += s.mv * k;
  }
  if (!(movingS > 0)) return null;
  let cruiseM = 0, cruiseS = 0, harsh = 0;
  for (const g of segments) {
    if (g.endTs <= fromTs || g.startTs >= toTs) continue;
    const k = shareIn(g.startTs, g.endTs, fromTs, toTs);
    harsh += g.harshEvents * k;
    if (g.mode === 'cruise') { cruiseM += g.distanceM * k; cruiseS += g.movingS * k; }
  }
  const miles = metres / M_PER_MI;
  const harshN = Math.round(harsh);
  return {
    movingAvgMph: metres / movingS / MPS_PER_MPH,
    cruiseGpsMph: cruiseS > 0 ? cruiseM / cruiseS / MPS_PER_MPH : null,
    overTargetS: overS,
    harsh: harshN,
    harshPer100Mi: miles >= 1 ? (harshN / miles) * 100 : null,
  };
}
