// A trip's weight (docs/WEEKS_TRIPS_PLAN.md §4.5): cargo from a scale ticket, else the load board's weight text, else the
// typical cargo; gross = tare + cargo, or the scale's gross when there is one. Pure.
import { TRIP } from '../config';
import type { Load } from '../loads/api';
import { parseCargoLb } from '../trip/loadMass';
import type { Num } from './types';

/** Cargo pounds from a scale ticket's gross (⚖️ Weight in the bot): gross − tare; null when that is not a plausible cargo. */
export function weightFromScale(scaleLbs: number | null | undefined): number | null {
  if (typeof scaleLbs !== 'number' || !Number.isFinite(scaleLbs)) return null;
  const cargo = Math.round(scaleLbs - TRIP.calib.tareLb);
  return cargo >= 0 && cargo <= TRIP.calib.maxCargoLb ? cargo : null;
}

/** The trip's cargo and gross weight, each with its source. */
export function weightOf(load: Pick<Load, 'weight' | 'scaleLbs'>): { cargoLb: Num; grossLb: Num } {
  const scale = weightFromScale(load.scaleLbs);
  const board = parseCargoLb(load.weight);
  const cargoLb: Num = scale !== null ? { v: scale, src: 'scale', est: false }
    : board !== null ? { v: board, src: 'board', est: false }
    : { v: TRIP.calib.typicalCargoLb, src: 'assumed', est: true };
  const grossLb: Num = scale !== null ? { v: Math.round(load.scaleLbs!), src: 'scale', est: false }
    : { v: TRIP.calib.tareLb + cargoLb.v, src: cargoLb.src, est: cargoLb.est };
  return { cargoLb, grossLb };
}
