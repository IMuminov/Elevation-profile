// What the Map's Route card needs for its fuel line: the truck model's forecast once it is loaded (attached later, the
// truck code is its own chunk), the planning MPG and idle from the fill-ups, and the fill-up price. Recomputed on read.
import { TRUCK } from '../truck/config';
import { monthSurfaceTempC } from '../truck/physics/atmosphere';
import { idleTempFactor } from '../truck/physics/idle';
import type { Forecast } from '../truck/ui/forecast';
import { currentDieselPrice } from './currentPrice';
import { sharedFillups, type FillupStore } from './fillupStore';
import { planningFuel } from './measuredMpg';
import { routeFuel, routeFuelNote, routeFuelText, type ModelFuel } from './routeFuel';
import { recalledRunMph } from './runSpeed';

export interface RouteFuelLine { text: string; note: string }

export interface RouteFuelSource {
  /** The fuel line for a route of `distanceM`; null when there is nothing to estimate. */
  line(distanceM: number): RouteFuelLine | null;
  subscribe(fn: () => void): () => void;
  /** The truck model's forecast for the active route (main.ts loads it once a route is on the map). */
  attachForecast(f: Forecast): void;
}

export function createRouteFuelSource(fillups: FillupStore = sharedFillups(), now: () => number = Date.now): RouteFuelSource {
  const subs = new Set<() => void>();
  const emit = (): void => { for (const fn of [...subs]) fn(); };
  let forecast: Forecast | null = null;
  fillups.subscribe(emit);

  const model = (): { model: ModelFuel | null; pending: boolean } => {
    if (!forecast) return { model: null, pending: true };
    const f = forecast.get();
    const ref = f.reference;
    if (f.status === 'ready' && ref) return { model: { fuelGal: ref.sim.totals.fuelGal, distanceM: ref.sim.totals.distanceM, speedMph: ref.speedMph }, pending: false };
    return { model: null, pending: f.status === 'computing' || f.status === 'noProfile' };
  };

  return {
    line(distanceM) {
      // idle at this month's rate and the truck's own running speed, as the loads' estimates (src/loads/fuelService.ts)
      const idleGalPerH = TRUCK.priors.idleFuelGalPerH * idleTempFactor(monthSurfaceTempC(new Date(now())));
      const planning = planningFuel(fillups.all(), idleGalPerH, recalledRunMph(typeof localStorage === 'undefined' ? null : localStorage));
      const price = currentDieselPrice(now())?.pricePerGal ?? null;
      const m = model();
      const f = routeFuel({ distanceM, model: m.model, planning, pricePerGal: price });
      return f ? { text: routeFuelText(f), note: routeFuelNote(f, price !== null, m.pending) } : null;
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    attachForecast(f) {
      if (forecast === f) return;
      forecast = f;
      f.subscribe(emit);
      emit();
    },
  };
}
