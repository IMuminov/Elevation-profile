import { TRUCK_OPT } from '../config';
import type { LiveResult } from '../live/livePrediction';
import { mpsToMph } from '../physics/units';
import { formatDuration } from '../simulation/financials';
import type { Scenario } from '../simulation/speedOptimizer';
import type { TerrainImpact } from '../simulation/terrainComparison';
import type { Remaining, UpdatedForecast } from '../simulation/tripAggregator';
import { DASH, fmtGal, fmtMpg, fmtSignedGal, fmtUsd } from './format';

export interface Metric {
  id: 'currentMpg' | 'tripMpg' | 'totalFuel' | 'currentSpeed' | 'tripCost' | 'terrainImpact';
  label: string;
  value: string;
  unit: string;
  /** Plain-language qualifier under the value. */
  note: string;
  /** True when there is no number to show (empty/unavailable state). */
  empty: boolean;
}

export interface MetricInputs {
  reference: Scenario | null;
  impact: TerrainImpact | null;
  live: LiveResult | null;
  liveOn: boolean;
  updated: UpdatedForecast | null;
  remaining: Remaining | null;
  dieselPrice: number | null;
  /** The route forecast is being (re)computed. */
  computing: boolean;
}

function terrainMeaning(i: TerrainImpact): string {
  const pct = i.fuelFraction === null ? '' : ` (${Math.abs(Math.round(i.fuelFraction * 100))}%)`;
  if (Math.abs(i.fuelGal) < 0.05) return 'About the same as a flat road';
  return i.fuelGal > 0
    ? `Hills add about ${i.fuelGal.toFixed(1)} gal vs a flat road${pct}`
    : `Terrain saves about ${(-i.fuelGal).toFixed(1)} gal vs a flat road${pct}`;
}

/** True once the live estimator has accepted a GPS fix; until then "Right now" has nothing to show. */
export function hasGpsFix(live: LiveResult | null): live is LiveResult {
  return live !== null && live.state !== 'unavailable' && live.accepted;
}

function currentMetric(live: LiveResult | null, liveOn: boolean): Metric {
  const base = { id: 'currentMpg', label: 'Current MPG', unit: 'mpg' } as const;
  if (!liveOn) return { ...base, value: DASH, note: 'Start GPS or Simulate on the map', empty: true };
  if (!hasGpsFix(live)) {
    return { ...base, value: DASH, note: 'Waiting for a usable GPS fix', empty: true };
  }
  if (live.mpg === null) {
    const coasting = live.state === 'coasting';
    return {
      ...base, value: coasting ? 'Coasting' : DASH, unit: '', empty: true,
      note: coasting ? 'Little or no fuel used on this stretch' : 'Stopped or unavailable',
    };
  }
  return { ...base, value: fmtMpg(live.mpg), note: live.quality === 'low' ? 'Low confidence' : '', empty: false };
}

function speedMetric(live: LiveResult | null, liveOn: boolean): Metric {
  const base = { id: 'currentSpeed', label: 'Current speed', unit: 'mph' } as const;
  if (!liveOn) return { ...base, value: DASH, note: 'Start GPS or Simulate on the map', empty: true };
  if (!live || live.state === 'unavailable' || !live.accepted || live.speedMps === null) {
    return { ...base, value: DASH, note: 'Waiting for a usable GPS fix', empty: true };
  }
  return { ...base, value: Math.max(0, mpsToMph(live.speedMps)).toFixed(2), note: '', empty: false };
}

/** Exactly six primary metrics (spec §11). Every value is safe to render. */
export function buildMetrics(m: MetricInputs): Metric[] {
  // A forecast that stopped early (stall, guard, bad data) covers only part of the route: never present it as the trip.
  const stopped = m.reference !== null && !m.reference.complete;
  const ref = stopped ? null : m.reference;
  const impactOk = m.impact !== null && m.impact.complete ? m.impact : null;
  const waiting = stopped ? 'Forecast could not finish this route' : m.computing ? 'Calculating…' : 'Plan a route to see this';
  const tripMpg = m.updated?.updatedMpg ?? ref?.mpg ?? null;
  const total = m.updated?.updatedTotalFuelGal ?? ref?.fuelGal ?? null;
  const gallons = total !== null && Number.isFinite(total) && total >= 0 ? total : null;
  const cost = gallons !== null && m.dieselPrice !== null ? gallons * m.dieselPrice : null;
  const tripText = fmtMpg(tripMpg);

  return [
    currentMetric(m.live, m.liveOn),
    {
      id: 'tripMpg', label: 'Trip MPG', value: tripText, unit: 'mpg', empty: tripText === DASH,
      note: !ref ? waiting : m.updated?.updatedMpg ? 'Tracked + remaining forecast' : `Forecast at ${ref.speedMph} mph`,
    },
    {
      id: 'totalFuel', label: 'Trip fuel', value: fmtGal(gallons), unit: 'gal', empty: gallons === null,
      note: !ref ? waiting : m.updated?.withheldReason ? `Route forecast (${m.updated.withheldReason})` : 'Whole route',
    },
    speedMetric(m.live, m.liveOn),
    {
      id: 'tripCost', label: 'Trip fuel cost', value: cost === null ? DASH : fmtUsd(cost), unit: '', empty: cost === null,
      note: m.dieselPrice === null ? 'No fill-ups yet: log one in the bot' : !ref ? waiting : 'At your fill-up price (last 7 days)',
    },
    {
      id: 'terrainImpact', label: 'Terrain impact', value: impactOk ? fmtSignedGal(impactOk.fuelGal) : DASH, unit: '',
      empty: !impactOk, note: impactOk ? terrainMeaning(impactOk) : waiting,
    },
  ];
}

export interface Quality {
  level: 'good' | 'limited' | 'poor' | 'none';
  text: string;
}

/** Small operating/quality indicator (text + level, never colour alone). */
export function qualityIndicator(ref: Scenario | null, live: LiveResult | null): Quality {
  if (!ref) return { level: 'none', text: 'No forecast yet' };
  const c = ref.sim.coverage;
  if (!ref.complete) return { level: 'poor', text: 'Forecast incomplete on this route' };
  if (c.terrainUsableFraction < 0.8) return { level: 'poor', text: 'Elevation data is missing for much of the route' };
  if (c.lowQualityM > 0.2 * ref.sim.totals.distanceM || c.reducedFidelity) {
    return { level: 'limited', text: 'Estimate, limited confidence' };
  }
  if (ref.sim.powerLimitedSpans.length > 0) return { level: 'limited', text: 'Some climbs are power-limited' };
  if (live && live.quality === 'low') return { level: 'limited', text: 'GPS accuracy is low' };
  return { level: 'good', text: 'Estimate, good elevation data' };
}

/** Slider sentence when no diesel price is set: gallons instead of dollars. */
export function fuelOnlySentence(refMph: number, selMph: number, savedGal: number, deltaS: number): string {
  if (selMph === refMph) return `${selMph} mph is your normal cruising speed.`;
  const fuel = Math.abs(savedGal) < 0.05
    ? 'use about the same fuel'
    : savedGal > 0 ? `save ${savedGal.toFixed(1)} gal of fuel` : `use ${(-savedGal).toFixed(1)} gal more fuel`;
  if (Math.abs(deltaS) < TRUCK_OPT.nearZeroTimeS) {
    return `At ${selMph} mph you could ${fuel} with about the same driving time as at ${refMph} mph.`;
  }
  const time = deltaS > 0 ? `${formatDuration(deltaS)} more driving` : `${formatDuration(deltaS)} less driving`;
  return `At ${selMph} mph you could ${fuel} and spend ${time} than at ${refMph} mph.`;
}
