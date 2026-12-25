// The idle and planning MPG every forecast uses: the fill-ups' engine hours at this month's idle rate. The engine time
// the recorded work knows for a fill-up interval is handed in by the app once the work model is built.
import type { EngineTime } from '../trip/engineHours';
import { monthSurfaceTempC } from '../truck/physics/atmosphere';
import { idleTempFactor } from '../truck/physics/idle';
import { M_PER_MILE } from '../truck/physics/units';
import { sharedSettings } from '../truck/state/sharedSettings';
import { resolveSharedProfile } from '../truck/state/resolveProfile';
import type { Fillup } from './fillups';
import { planningFuel, type PlanningFuel } from './measuredMpg';
import { recalledRunMph } from './runSpeed';

let engine: ReadonlyMap<string, EngineTime> | undefined;
const subscribers = new Set<() => void>();

export function publishEngineTimes(next: ReadonlyMap<string, EngineTime> | undefined): void {
  engine = next;
  for (const fn of subscribers) fn();
}

export function observeEngineTimes(fn: () => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export interface IdlePlan {
  plan: PlanningFuel;
  /** Idle fuel per metre driven, US gal. */
  idlePerM: number;
  idleGalPerMile: number;
  deadheadMpg: number;
}

export function idlePlan(fillups: readonly Fillup[], now: number): IdlePlan {
  const rate =
    resolveSharedProfile().effective.idleFuelGalPerH * idleTempFactor(monthSurfaceTempC(new Date(now)));
  const plan = planningFuel(
    fillups,
    rate,
    recalledRunMph(typeof localStorage === 'undefined' ? null : localStorage),
    engine,
    sharedSettings().get().truck,
  );
  const idlePerM = plan.idleGalPerMile / M_PER_MILE;
  return { plan, idlePerM, idleGalPerMile: idlePerM * M_PER_MILE, deadheadMpg: plan.mpg };
}
