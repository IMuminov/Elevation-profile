// The live money counters on the Today card: what the live load has earned so far, the fuel it has burned, what is kept,
// and the rate per hour since pickup. Pure: the page feeds it the clock, the tracker and the load's numbers.
import { TODAY_UI } from '../config';

const MI = 1609.344;

export interface EarningsInput {
  /** The load's gross rate (USD); null when it has none. */
  rate: number | null;
  /** The company's share of the rate (percent). */
  cutPercent: number;
  /** The load's whole fuel cost (measured, else the saved estimate); null when not known yet. */
  fuelUsd: number | null;
  /** Pickup start and delivery end (epoch ms). */
  pickupAt: number | null;
  deliveryAt: number | null;
  now: number;
  /** The route on the map for this load: its length and, while the tracker follows it, the distance along it (meters). */
  routeM: number | null;
  alongM: number | null;
  /** The load board's loaded miles: the divisor for $/mi when the route is not on the map. */
  boardMiles: number | null;
}

export interface Earnings {
  /** 'gps': the tracker's distance along the route; 'clock': the share of the pickup-to-delivery window that has passed. */
  source: 'gps' | 'clock';
  /** 0…1 of the load done. */
  fraction: number;
  /** Gross minus the company's cut. */
  netUsd: number;
  earnedUsd: number;
  /** Net per mile of the route (the map's, else the board's); null when neither is known. */
  perMile: number | null;
  /** Fuel burned so far, and per mile; null while the load's fuel cost is unknown. */
  fuelUsd: number | null;
  fuelPerMile: number | null;
  /** Earned minus fuel burned; null while the fuel is unknown. */
  keptUsd: number | null;
  /** Earned so far over the hours since pickup; null for the first minutes (too noisy) or before pickup. */
  perHour: number | null;
  /** Net over the hours from pickup to delivery. */
  plannedPerHour: number | null;
  /** Miles of the route done (null when the route length is unknown). */
  milesDone: number | null;
}

const clamp01 = (x: number): number => Math.min(Math.max(x, 0), 1);

/** Null when the load has no rate or no pickup time (nothing to count). */
export function liveEarnings(i: EarningsInput): Earnings | null {
  if (i.rate === null || i.rate <= 0 || i.pickupAt === null) return null;
  const netUsd = i.rate * (1 - i.cutPercent / 100);
  const window = i.deliveryAt !== null && i.deliveryAt > i.pickupAt ? i.deliveryAt - i.pickupAt : null;
  const gps = i.routeM !== null && i.routeM > 0 && i.alongM !== null;
  let fraction: number;
  if (gps) fraction = clamp01((i.alongM ?? 0) / (i.routeM ?? 1));
  else if (window !== null) fraction = clamp01((i.now - i.pickupAt) / window);
  else return null;

  const routeMiles = i.routeM !== null && i.routeM > 0 ? i.routeM / MI : i.boardMiles !== null && i.boardMiles > 0 ? i.boardMiles : null;
  const earnedUsd = netUsd * fraction;
  const fuelUsd = i.fuelUsd === null ? null : i.fuelUsd * fraction;
  const hours = (i.now - i.pickupAt) / 3_600_000;
  return {
    source: gps ? 'gps' : 'clock',
    fraction,
    netUsd,
    earnedUsd,
    perMile: routeMiles === null ? null : netUsd / routeMiles,
    fuelUsd,
    fuelPerMile: i.fuelUsd === null || routeMiles === null ? null : i.fuelUsd / routeMiles,
    keptUsd: fuelUsd === null ? null : earnedUsd - fuelUsd,
    perHour: hours >= TODAY_UI.perHourMinHours ? earnedUsd / hours : null,
    plannedPerHour: window === null ? null : netUsd / (window / 3_600_000),
    milesDone: routeMiles === null ? null : routeMiles * fraction,
  };
}

/**
 * Between tracker updates, move the distance on at the current speed so the counters tick smoothly (10×/s); never past
 * `maxMs` after the last update, never past the end of the route.
 */
export function extrapolateAlong(alongM: number, speedMps: number | null, sinceMs: number, maxMs: number, routeM: number): number {
  const v = speedMps !== null && speedMps > 0 ? speedMps : 0;
  return Math.min(alongM + (v * Math.min(Math.max(sinceMs, 0), maxMs)) / 1000, routeM);
}
