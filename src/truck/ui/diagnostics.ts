import { h } from '../../ui/dom';
import type { LiveResult } from '../live/livePrediction';
import { evaluateFuel } from '../physics/fuelModel';
import type { TruckProfile } from '../physics/profile';
import { chooseGear, tractiveForce, type Drivetrain } from '../physics/transmissionModel';
import { mpsToMph, wattsToHp } from '../physics/units';
import type { ForecastState } from './forecast';
import { DASH } from './format';

export interface Diagnostics {
  el: HTMLDetailsElement;
  update(live: LiveResult | null, f: ForecastState, profile: TruckProfile, dt: Drivetrain): void;
}

const n = (x: number | null | undefined, d: number, unit: string): string =>
  typeof x === 'number' && Number.isFinite(x) ? `${x.toFixed(d)}${unit}` : DASH;

/** Collapsed technical numbers: horsepower, fuel rate, RPM, gear, forces and data quality. */
export function createDiagnostics(): Diagnostics {
  const list = h('dl', { class: 'tk-dl' });
  const el = h('details', { class: 'tk-details tk-diag' }, h('summary', null, 'Diagnostics'), list);
  return {
    el,
    update(live, f, profile, dt) {
      if (!el.open) return;
      const rows: Array<[string, string]> = [];
      const v = live?.speedMps ?? null;
      const g = live?.gradeFraction ?? null;
      if (live && v !== null && g !== null && live.accepted) {
        const fuel = evaluateFuel(profile, { speedMps: v, gradeFraction: g, accelMps2: live.accelMps2 ?? 0 });
        const total = fuel.forces?.total ?? 0;
        const gear = chooseGear(dt, profile, { speedMps: v, requiredForceN: total, currentGear: 12, dwellS: 1e6 }).gear;
        const t = tractiveForce(dt, profile, gear, v);
        rows.push(
          ['Operating state', live.state], ['Speed', n(v === null ? null : mpsToMph(v), 1, ' mph')],
          ['Grade', n(g * 100, 1, ' %')], ['Fuel rate', n(live.fuelGalPerH, 2, ' gal/h')],
          ['Engine power', n(fuel.enginePowerW === null ? null : wattsToHp(fuel.enginePowerW), 0, ' hp')],
          ['Gear (estimated)', String(gear.gear)], ['Engine speed (estimated)', n(t.rpm, 0, ' rpm')],
          ['Rolling force', n(fuel.forces?.roll, 0, ' N')], ['Aerodynamic force', n(fuel.forces?.aero, 0, ' N')],
          ['Grade force', n(fuel.forces?.grade, 0, ' N')], ['GPS quality', live.quality],
        );
      } else rows.push(['Live estimate', live?.reason ? `not used (${live.reason})` : 'not available']);
      const ref = f.reference;
      if (ref) {
        const c = ref.sim.coverage;
        rows.push(
          ['Usable elevation', n(c.terrainUsableFraction * 100, 0, ' %')], ['Low-confidence terrain', n(c.lowQualityM / 1609.344, 1, ' mi')],
          ['Power-limited sections', String(ref.sim.powerLimitedSpans.length)], ['Braking sections', String(ref.sim.brakingSpans.length)],
          ['Reduced model fidelity', c.reducedFidelity ? 'yes' : 'no'], ['Speed-limit data', c.hypotheticalTarget ? 'none (hypothetical targets)' : 'partial or full'],
        );
      }
      list.replaceChildren(...rows.flatMap(([k, val]) => [h('dt', null, k), h('dd', null, val)]));
    },
  };
}
