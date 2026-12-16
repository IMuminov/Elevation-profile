import { HISTORY } from '../config';
import { OUT_OF_ORDINARY, type FillupInterval } from '../trip/intervals';

/** Aligned, non-overlapping slices of frozen, prospective forecasts. Never measured per-trip. */
export interface ForecastSlice {
  fromTs: number;
  toTs: number;
  knownAtTs: number;
  genericGal: number;
  personalizedGal: number;
  aligned: boolean;
}
export interface FuelValidation {
  id: string;
  fromTs?: number;
  toTs?: number;
  replayGal?: number | null;
  revision?: string;
  measuredGal: number;
  correctedMiles: number | null;
  genericGal: number | null;
  personalizedGal: number | null;
  exclusion: string | null;
}
export function validateInterval(interval: FillupInterval, slices: readonly ForecastSlice[]): FuelValidation {
  const result: FuelValidation = {
    id: `${interval.fromFillupId}>${interval.toFillupId}`,
    fromTs: interval.fromTs,
    toTs: interval.toTs,
    measuredGal: interval.gallonsMeasured,
    correctedMiles: interval.milesOdometer ?? interval.milesGps,
    genericGal: null,
    personalizedGal: null,
    exclusion: null,
  };
  const reject = (exclusion: string) => ({ ...result, exclusion });
  if (
    !Number.isFinite(interval.gallonsMeasured) ||
    !(interval.toTs > interval.fromTs) ||
    !interval.usable ||
    !(interval.gallonsMeasured > 0) ||
    interval.flags.some((f) => OUT_OF_ORDINARY.has(f.kind))
  )
    return reject('Ineligible pump interval');
  const relevant = slices
    .filter((s) => s.toTs > interval.fromTs && s.fromTs < interval.toTs)
    .sort((a, b) => a.fromTs - b.fromTs);
  let cursor = interval.fromTs,
    genericGal = 0,
    personalizedGal = 0;
  for (const s of relevant) {
    if (
      !Number.isFinite(s.knownAtTs) ||
      !s.aligned ||
      s.knownAtTs > s.fromTs ||
      s.fromTs !== cursor ||
      s.toTs <= cursor ||
      s.toTs > interval.toTs
    )
      return reject('Unaligned, missing or overlapping forecast coverage');
    if (![s.genericGal, s.personalizedGal].every((v) => Number.isFinite(v) && v >= 0))
      return reject('Invalid forecast gallons');
    cursor = s.toTs;
    genericGal += s.genericGal;
    personalizedGal += s.personalizedGal;
  }
  if (cursor !== interval.toTs) return reject('Incomplete forecast coverage');
  return { ...result, genericGal, personalizedGal };
}

export function pairedMetrics(rows: readonly FuelValidation[]) {
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  const eligible = unique.filter(
    (r) => r.exclusion === null && r.genericGal !== null && r.personalizedGal !== null && r.measuredGal > 0,
  );
  const measured = eligible.reduce((a, r) => a + r.measuredGal, 0);
  const score = (k: 'genericGal' | 'personalizedGal') =>
    measured > 0
      ? {
          wape: (100 * eligible.reduce((a, r) => a + Math.abs(r[k]! - r.measuredGal), 0)) / measured,
          bias: (100 * eligible.reduce((a, r) => a + r[k]! - r.measuredGal, 0)) / measured,
          within5:
            eligible.filter((r) => Math.abs(r[k]! - r.measuredGal) / r.measuredGal <= 0.05).length /
            eligible.length,
        }
      : null;
  const generic = score('genericGal'),
    personalized = score('personalizedGal');
  const promoted =
    eligible.length >= HISTORY.minProspectiveIntervals &&
    !!generic &&
    !!personalized &&
    personalized.wape < generic.wape &&
    Math.abs(personalized.bias) <= Math.abs(generic.bias);
  return {
    miles: eligible.reduce((sum, r) => sum + (r.correctedMiles ?? 0), 0),
    count: eligible.length,
    total: unique.length,
    measured,
    generic,
    personalized,
    promoted,
    coverage: unique.length ? eligible.length / unique.length : 0,
  };
}
