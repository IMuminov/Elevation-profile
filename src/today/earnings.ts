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
  /** The load's whole fuel plan in gallons (for the estimated MPG); null when not known. */
  fuelGal?: number | null;
  /** Includes empty miles. Never divide the all-mile plan by booked loaded miles. */
  plannedMpg?: number | null;
  /** Pickup start and delivery end (epoch ms). */
  pickupAt: number | null;
  deliveryAt: number | null;
  now: number;
  /** The route on the map for this load: its length and, while the tracker follows it, the distance along it (meters). */
  routeM: number | null;
  alongM: number | null;
  /**
   * The load's miles as the Money page counts them (measured, else the load board's): the divisor for $/mi and the
   * miles done, so Today and Money agree on one load. The route on the map stands in when the load has none.
   */
  loadMiles: number | null;
}

export interface Earnings {
  /** 'gps': the tracker's distance along the route; 'clock': the share of the pickup-to-delivery window that has passed. */
  source: 'gps' | 'clock';
  /** 0…1 of the load done. */
  fraction: number;
  /** Gross minus the company's cut. */
  netUsd: number;
  earnedUsd: number;
  /** Net per mile of the load (its miles, else the route's); null when neither is known. */
  perMile: number | null;
  /** Fuel burned so far, and per mile; null while the load's fuel cost is unknown. */
  fuelUsd: number | null;
  fuelPerMile: number | null;
  /** Earned minus fuel burned; null while the fuel is unknown. */
  keptUsd: number | null;
  /** The load's whole net profit: gross − company cut − fuel cost; null while the fuel is unknown. */
  projectedProfitUsd: number | null;
  /** The clock the figures were computed at (epoch ms). */
  now: number;
  /** Miles driven over the hours since pickup (mph); null in the first minutes, before pickup and when not believable. */
  avgMph: number | null;
  /** Miles of the load still to drive. */
  milesLeft: number | null;
  /** Estimated arrival (epoch ms): miles left at the average speed from now, else the scheduled delivery; null when neither is known. */
  etaAt: number | null;
  /** Estimated MPG of the trip: its miles over its planned fuel gallons; null when either is unknown. */
  estMpg: number | null;
  /**
   * Earned so far over the hours since pickup; null for the first minutes (too noisy), before pickup, and when it is not
   * believable (over `perHourMaxRatio` × planned or `perHourMaxUsd`: the tracker is far ahead of the clock).
   */
  perHour: number | null;
  /** Net over the hours from pickup to delivery. */
  plannedPerHour: number | null;
  /** Miles of the load done, on the same miles as `perMile` (null when neither the load's nor the route's are known). */
  milesDone: number | null;
}

const clamp01 = (x: number): number => Math.min(Math.max(x, 0), 1);

/** Earned over the hours since pickup, or null while too early or not believable (see `Earnings.perHour`). */
export function perHourSoFar(earnedUsd: number, hours: number, plannedPerHour: number | null): number | null {
  if (!(hours >= TODAY_UI.perHourMinHours)) return null;
  const v = earnedUsd / hours;
  if (v > TODAY_UI.perHourMaxUsd) return null;
  if (plannedPerHour !== null && plannedPerHour > 0 && v > plannedPerHour * TODAY_UI.perHourMaxRatio) return null;
  return v;
}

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

  const miles = i.loadMiles !== null && i.loadMiles > 0 ? i.loadMiles : i.routeM !== null && i.routeM > 0 ? i.routeM / MI : null;
  const earnedUsd = netUsd * fraction;
  const fuelUsd = i.fuelUsd === null ? null : i.fuelUsd * fraction;
  const plannedPerHour = window === null ? null : netUsd / (window / 3_600_000);
  const milesDone = miles === null ? null : miles * fraction;
  const hours = (i.now - i.pickupAt) / 3_600_000;
  const mph = milesDone !== null && hours >= TODAY_UI.perHourMinHours ? milesDone / hours : null;
  const avgMph = mph !== null && mph > 0 && mph <= TODAY_UI.avgMphMax ? mph : null;
  const milesLeft = miles === null ? null : miles - (milesDone ?? 0);
  const etaAt = avgMph !== null && milesLeft !== null ? i.now + (milesLeft / avgMph) * 3_600_000 : i.deliveryAt;
  return {
    source: gps ? 'gps' : 'clock',
    fraction,
    netUsd,
    earnedUsd,
    perMile: miles === null ? null : netUsd / miles,
    fuelUsd,
    fuelPerMile: i.fuelUsd === null || miles === null ? null : i.fuelUsd / miles,
    keptUsd: fuelUsd === null ? null : earnedUsd - fuelUsd,
    projectedProfitUsd: i.fuelUsd === null ? null : netUsd - i.fuelUsd,
    estMpg: i.fuelGal != null && i.fuelGal > 0
      ? i.plannedMpg ?? (miles !== null ? miles / i.fuelGal : null)
      : null,
    perHour: perHourSoFar(earnedUsd, (i.now - i.pickupAt) / 3_600_000, plannedPerHour),
    plannedPerHour,
    milesDone,
    now: i.now,
    avgMph,
    milesLeft,
    etaAt,
  };
}

/**
 * Between tracker updates, move the distance on at the current speed so the counters tick smoothly (1×/s); never past
 * `maxMs` after the last update, never past the end of the route.
 */
export function extrapolateAlong(alongM: number, speedMps: number | null, sinceMs: number, maxMs: number, routeM: number): number {
  const v = speedMps !== null && speedMps > 0 ? speedMps : 0;
  return Math.min(alongM + (v * Math.min(Math.max(sinceMs, 0), maxMs)) / 1000, routeM);
}
