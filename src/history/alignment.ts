import { HISTORY } from '../config';
import type { FillupInterval } from '../trip/intervals';
import type { FactSample } from '../work/dayFacts';
import type { WorkModel } from '../work/types';
import { corridorCells, directionalOverlap } from './derive';
import type { DepartureForecast, ForecastCurve } from './departure';
import { validateInterval, type ForecastSlice } from './validation';

export function curveAt(c: ForecastCurve, fraction: number): number {
  const x = c.distanceM,
    y = c.fuelGal;
  const d = fraction * x[x.length - 1]!;
  let lo = 0,
    hi = x.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (x[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const width = x[hi]! - x[lo]!;
  return width > 0 ? y[lo]! + ((y[hi]! - y[lo]!) * (d - x[lo]!)) / width : NaN;
}

// The pump can fall inside a sample. Interpolate distance within that sample only.
// Missing spans, detours and late predictions are never filled with measured fuel.
export function progress(samples: readonly FactSample[], start: number, end: number, at: number) {
  let total = 0,
    before = 0,
    cursor = start;
  for (const s of samples) {
    const a = Math.max(start, s.t0),
      b = Math.min(end, s.t1);
    if (b <= a) continue;
    if (Math.abs(a - cursor) > HISTORY.alignmentToleranceMs || s.m < 0 || !Number.isFinite(s.m)) return null;
    cursor = b;
    const rate = s.m / (s.t1 - s.t0);
    total += (b - a) * rate;
    before += Math.max(0, Math.min(at, b) - a) * rate;
  }
  return total > 0 && end - cursor <= HISTORY.alignmentToleranceMs
    ? { fraction: before / total, total }
    : null;
}

export function scoreInterval(
  i: FillupInterval,
  model: WorkModel,
  originals: Map<string, DepartureForecast>,
) {
  const slices: ForecastSlice[] = [];
  for (const t of model.trips) {
    const f = originals.get(t.id),
      pair = f?.paired;
    if (
      !f ||
      !f.modelSignature.startsWith(HISTORY.modelVersion + ':') ||
      !pair ||
      !pair.evidenceTrips ||
      !t.pickup.depart ||
      !t.delivery.arrive ||
      f.departedAt !== t.pickup.depart.ts
    )
      continue;
    const gap = model.gaps.find((g) => g.toTripId === t.id);
    const previous = model.trips.find((x) => x.id === gap?.fromTripId);
    const add = (start: number, end: number, empty: boolean) => {
      const fromTs = Math.max(i.fromTs, start),
        toTs = Math.min(i.toTs, end);
      if (fromTs >= toTs || f.createdAt > start || f.evidenceCutoffTs > start) return;
      const track = model.track?.samples ?? [];
      let left = 0,
        right = track.length;
      while (left < right) {
        const mid = (left + right) >>> 1;
        if (track[mid]!.t1 <= start) left = mid + 1;
        else right = mid;
      }
      let last = left;
      while (last < track.length && track[last]!.t0 < end) last++;
      const samples = track.slice(left, last);
      const a = progress(samples, start, end, fromTs),
        b = progress(samples, start, end, toTs);
      const distance = empty ? pair.deadheadM : f.curve.distanceM.at(-1);
      if (!a || !b || !distance || Math.abs(a.total / distance - 1) > HISTORY.distanceTolerance) return;
      if (
        !empty &&
        directionalOverlap(
          pair.lanes,
          corridorCells(samples.filter((s) => s.mv > 0).map((s) => [s.lng, s.lat])),
        ) < HISTORY.minOverlap
      )
        return;
      if (empty && pair.deadheadGal === null) return;
      const delta = (curve: ForecastCurve, idle: number) =>
        empty
          ? pair.deadheadGal! * (b.fraction - a.fraction)
          : curveAt(curve, b.fraction) -
            curveAt(curve, a.fraction) +
            idle * distance * (b.fraction - a.fraction);
      slices.push({
        fromTs,
        toTs,
        knownAtTs: f.createdAt,
        aligned: true,
        genericGal: delta(f.curve, pair.genericIdlePerM),
        personalizedGal: delta(pair.personal, pair.personalIdlePerM),
      });
    };
    const real = (src: string) => ['gps', 'override', 'button'].includes(src);
    if (previous?.delivery.arrive && real(previous.delivery.arrive.src))
      add(previous.delivery.arrive.ts, t.pickup.depart.ts, true);
    if (real(t.delivery.arrive.src)) add(t.pickup.depart.ts, t.delivery.arrive.ts, false);
  }
  return validateInterval(i, slices);
}
