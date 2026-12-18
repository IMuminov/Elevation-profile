// What the Map's Route card needs for its fuel line: the truck model's forecast once it is loaded (attached later, the
// truck code is its own chunk), the planning MPG and idle from the fill-ups, and the fill-up price. Recomputed on read.
import type { Route } from '../types';
import type { FuelNow } from './fuelNow';
import { budget } from '../history/budget';
import { observeHistory } from '../history/context';
import type { Forecast } from '../truck/ui/forecast';
import { currentDieselPrice } from './currentPrice';
import { sharedFillups, type FillupStore } from './fillupStore';

import { routeFuel, routeFuelNote, routeFuelText, weatherNote, type ModelFuel } from './routeFuel';


export interface RouteFuelLine { forecastId?: string; text: string; note: string }

export interface RouteFuelSource {
  /** The fuel line for a route of `distanceM`; null when there is nothing to estimate. */
  gallons?(route: Route): number | null;
  line(distanceM: number): RouteFuelLine | null;
  subscribe(fn: () => void): () => void;
  /** The truck model's forecast for the active route (main.ts loads it once a route is on the map). */
  attachForecast(f: Forecast, view?: FuelNow): void;
}

export function createRouteFuelSource(fillups: FillupStore = sharedFillups(), now: () => number = Date.now): RouteFuelSource {
  const subs = new Set<() => void>();
  const emit = (): void => { for (const fn of [...subs]) fn(); };
  let view: FuelNow | undefined;
  let forecast: Forecast | null = null;
  fillups.subscribe(emit);
  observeHistory(emit);

  const model = (): { model: ModelFuel | null; pending: boolean } => {
    if (!forecast) return { model: null, pending: true };
    const f = forecast.get();
    const ref = f.reference;
    if (f.status === 'ready' && ref && ref.complete !== false && ref.sim.coverage?.terrainUsableFraction !== 0) return { model: { fuelGal: ref.sim.totals.fuelGal, distanceM: ref.sim.totals.distanceM, speedMph: ref.speedMph }, pending: false };
    return { model: null, pending: f.status === 'computing' || f.status === 'noProfile' };
  };

  return {
    gallons(route) {
      const p = view?.predictions().get(route);
      if (!p) return null;
      return (p.movingGalPerM + budget(fillups.all(),now(),p.scenario).selected)*route.distance;
    },
    line(distanceM) {
      // idle at this month's rate and the truck's own running speed, as the loads' estimates (src/loads/fuelService.ts)
      const costs = budget(fillups.all(),now(),forecast?.get().scenario);
      const planning = { ...costs.plan, idleGalPerMile: costs.idleGalPerMile };
      const price = currentDieselPrice(now())?.pricePerGal ?? null;
      const m = model();
      const f = routeFuel({ distanceM, model: m.model, planning, pricePerGal: price });
      const state = forecast?.get(), scenario = state?.scenario, impact = state?.impact;
      const note = [f ? routeFuelNote(f,price !== null,m.pending) : ''];
      if (scenario) note.push(scenario.promoted ? `Based on ${scenario.behavior.tripCount} similar trips` : 'Generic model');
      if (impact?.complete && state?.reference?.sim.coverage.terrainUsableFraction === 1) {
        note.push(`Terrain ${impact.fuelGal >= 0 ? '+' : ''}${impact.fuelGal.toFixed(1)} gal vs flat`);
      } else if (state?.status === 'error' || state?.reference?.complete === false) note.push('Route model unavailable');
      if (state?.status === 'ready' && state.weather) note.push(weatherNote(state.weather));
      return f ? {forecastId:state?.forecastId,text:routeFuelText(f),note:note.join(' · ')} : null;
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    attachForecast(f, source) {
      if (forecast === f) return;
      forecast = f;
      view = source;
      view?.observeRoutes(emit);
      f.subscribe(emit);
      emit();
    },
  };
}
