import type { Fillup } from '../fuel/fillups';
import { planningFuel } from '../fuel/measuredMpg';
import { recalledRunMph } from '../fuel/runSpeed';
import { resolveSharedProfile } from '../truck/state/resolveProfile';
import { monthSurfaceTempC } from '../truck/physics/atmosphere';
import { idleTempFactor } from '../truck/physics/idle';
import { M_PER_MILE } from '../truck/physics/units';
import { currentHistory, type scenarioFor } from './context';

export function budget(fillups: readonly Fillup[], now: number, scenario?: ReturnType<typeof scenarioFor>) {
  const rate =
    resolveSharedProfile().effective.idleFuelGalPerH * idleTempFactor(monthSurfaceTempC(new Date(now)));
  const plan = planningFuel(
    fillups,
    rate,
    recalledRunMph(typeof localStorage === 'undefined' ? null : localStorage),
    currentHistory().engine,
  );
  const generic = plan.idleGalPerMile / M_PER_MILE;
  const idle = scenario?.behavior.engineIdleSPerM;
  const personal = idle == null ? generic : (idle * rate) / 3600;
  const selected = scenario?.promoted ? personal : generic;
  return { plan, generic, personal, selected, idleGalPerMile: selected * M_PER_MILE, deadheadMpg: plan.mpg };
}
