// The Map's Route card: the fuel and its cost for the route on the map (owner, 2026-12-14; pure).
// The truck model's forecast (the same reference scenario at the normal cruising speed that Fuel now and the loads'
// saved estimates use), plus the idle the fill-ups' engine hours show, as a load's estimate adds it
// (src/finance/fuelEstimate.ts). Until the forecast is ready (the elevation profile is still being built, the worker is
// computing, or it failed): route miles ÷ the MPG measured over the last fill-ups (src/fuel/measuredMpg.ts), which
// already includes idle; before any fill-up with trip miles, the assumed MPG. Cost: gallons × the fill-up price.
import { M_PER_MI } from '../util/units';
import type { PlanningFuel } from './measuredMpg';

/** The forecast's reference scenario for the active route, or null while it is not ready. */
export interface ModelFuel {
  fuelGal: number;
  distanceM: number;
  speedMph: number;
}

export interface RouteFuelInput {
  /** The route's length (m). */
  distanceM: number;
  model: ModelFuel | null;
  planning: PlanningFuel;
  /** Dollars per gallon from the fill-ups; null when none is logged. */
  pricePerGal: number | null;
}

export interface RouteFuel {
  gallons: number;
  costUsd: number | null;
  /** 'model': the truck model; 'measured' / 'assumed': the planning MPG while the model is not ready. */
  source: 'model' | 'measured' | 'assumed';
  /** Miles per gallon the estimate works out to (idle included). */
  mpg: number;
  speedMph: number | null;
  /** The planning figure's fill-up intervals (0 for the model or an assumed MPG). */
  intervals: number;
}

export function routeFuel(i: RouteFuelInput): RouteFuel | null {
  if (!(i.distanceM > 0)) return null;
  const miles = i.distanceM / M_PER_MI;
  const price = i.pricePerGal !== null && i.pricePerGal > 0 ? i.pricePerGal : null;
  const m = i.model;
  let gallons: number;
  let source: RouteFuel['source'];
  if (m && m.fuelGal > 0 && m.distanceM > 0) {
    // the simulation covers the profile's length: scale it to the route's, then add the idle per mile
    gallons = m.fuelGal * (i.distanceM / m.distanceM) + miles * Math.max(0, i.planning.idleGalPerMile);
    source = 'model';
  } else {
    if (!(i.planning.mpg > 0)) return null;
    gallons = miles / i.planning.mpg;
    source = i.planning.source;
  }
  return {
    gallons, costUsd: price === null ? null : gallons * price, source, mpg: miles / gallons,
    speedMph: source === 'model' && m ? m.speedMph : null, intervals: source === 'measured' ? i.planning.intervals : 0,
  };
}

const usd = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`;

/** "Fuel: 132 gal · $498" (no price: "Fuel: 132 gal"). */
export function routeFuelText(f: RouteFuel): string {
  const gal = `${Math.round(f.gallons).toLocaleString('en-US')} gal`;
  return `Fuel: ${gal}${f.costUsd === null ? '' : ` · ${usd(f.costUsd)}`}`;
}

/** Where the number comes from, in one short line. */
export function routeFuelNote(f: RouteFuel, hasPrice: boolean, modelPending: boolean): string {
  const mpg = `${f.mpg.toFixed(1)} mpg`;
  const basis = f.source === 'model'
    ? `Truck model at ${f.speedMph ?? '—'} mph, idle included (${mpg})`
    : f.source === 'measured'
      ? `${mpg} from your last ${f.intervals} fill-up${f.intervals === 1 ? '' : 's'}${modelPending ? ' · truck model calculating…' : ''}`
      : `${mpg} assumed (no trip miles logged yet)${modelPending ? ' · truck model calculating…' : ''}`;
  return hasPrice ? basis : `${basis} · no fill-up price yet`;
}

/** "Weather +4.2 gal vs still air", with the share of the route the forecast reached when it is not all of it. */
export function weatherNote(w: { fuelGal: number; fraction: number }): string {
  const part = w.fraction < 0.95 ? ` (${Math.round(w.fraction * 100)}% of route)` : '';
  return `Weather ${w.fuelGal >= 0 ? '+' : ''}${w.fuelGal.toFixed(1)} gal vs still air${part}`;
}
