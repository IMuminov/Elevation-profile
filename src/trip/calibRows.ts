// Fill-up intervals → calibration rows (PLAN Part 9, pure): the model's per-segment road work added up over each usable
// interval, plus the engine-on stop time as idle, with the quality shares the fit's "good interval" test needs.
import type { TruckProfile } from '../truck/physics/profile';
import { M_PER_MI as M_PER_MILE } from '../util/units';
import { addWork, emptyWork, featureVec, idleRate } from './calibFeatures';
import type { CalibRow } from './calibrate';
import { offTrackIdleGal, stopSeconds } from './modelTotals';
import type { TripResult } from './tripData';
import type { TripModelRun } from './tripModel';


/** One row per usable interval of the trip. `prior` is the prior profile the run's `basis` was made from. */
export function intervalRows(run: TripModelRun, r: TripResult, prior: TruckProfile, now: number): CalibRow[] {
  const out: CalibRow[] = [];
  for (const i of r.intervals) {
    if (!i.usable) continue;
    const segs = run.segments.filter((s) => (s.startTs + s.endTs) / 2 >= i.fromTs && (s.startTs + s.endTs) / 2 <= i.toTs);
    let work = emptyWork(), allS = 0, noWxS = 0, knownS = 0, assumedS = 0, gradeM = 0, gapM = 0, distM = 0;
    for (const s of segs) {
      work = addWork(work, s.work);
      const sec = (s.endTs - s.startTs) / 1000;
      allS += sec;
      if (s.noWeather) noWxS += sec;
      if (s.massKind !== 'unknown') knownS += sec;
      if (s.massKind === 'loaded-assumed') assumedS += sec;
      gradeM += s.gradeTotalM; gapM += s.gradeMissingM; distM += s.distanceM;
    }
    // idle seconds weighed by the temperature then (each counts as that many seconds at the base rate, model audit M5)
    const st = stopSeconds(r.links.stops, i.fromTs, i.toTs, run.idleFactorAt);
    // engine hours: the idle that ran while the phone recorded nothing is idle too (src/trip/engineHours.ts)
    const offS = (offTrackIdleGal(i, run) / run.idleGalPerH) * 3600 || 0;
    const onS = st.onS + offS, unknownS = st.unknownS;
    const miles = i.mpgSource === 'odometer' && i.milesOdometer !== null ? i.milesOdometer : (i.milesGps ?? distM / M_PER_MILE);
    out.push({
      key: `${i.fromFillupId}>${i.toFillupId}`, fromTs: i.fromTs, toTs: i.toTs, measuredGal: i.gallonsMeasured,
      x: featureVec(work, onS, prior), miles, usable: i.usable,
      gradeGapShare: gradeM > 0 ? gapM / gradeM : 0, noWeatherShare: allS > 0 ? noWxS / allS : 1,
      massKnownShare: allS > 0 ? knownS / allS : 0, assumedCargoShare: allS > 0 ? assumedS / allS : 0,
      unknownIdleGal: (unknownS / 3600) * idleRate(prior),
      basis: run.basis, savedAt: now,
    });
  }
  return out;
}
