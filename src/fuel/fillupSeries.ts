// Data for the two Fill-ups charts (design G4 and G5), worked out from the saved fill-ups. Pure.
//  - MPG between fill-ups: the later fill-up's trip miles (dash trip counter, reset at every fill-up) over its gallons (the same intervals Trips uses, minus the
//    GPS track, so it needs nothing but the fill-ups). An interval Trips would flag as implausible is left out.
//  - Price paid vs pump price: only fill-ups whose receipt gave the pump (retail) price.
import { fillupIntervals } from '../trip/intervals';
import { wallClock, type Fillup } from './fillups';

export interface MpgPoint {
  /** The later fill-up's id (the interval ends there). */
  id: string;
  /** When the interval ended (epoch ms). */
  ts: number;
  mpg: number;
  miles: number;
  gallons: number;
  /** "Dec 3 → Dec 8", for the tooltip. */
  span: string;
}

/** The kinds of flag that make an interval's MPG untrustworthy (a typo, an unlogged fill-up between them). */
const IMPLAUSIBLE = new Set(['mpg-low', 'mpg-high', 'trip-miles-bad', 'no-miles']);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (ts: number): string => { const d = new Date(ts); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };

/** Measured MPG of each interval between consecutive fill-ups, oldest first. Only intervals measured on the trip miles. */
export function mpgSeries(fillups: readonly Fillup[]): MpgPoint[] {
  return fillupIntervals(fillups, [], null)
    .filter((i) => i.mpgSource === 'odometer' && i.mpg !== null && i.milesOdometer !== null && !i.flags.some((f) => IMPLAUSIBLE.has(f.kind)))
    .map((i) => ({ id: i.toFillupId, ts: i.toTs, mpg: i.mpg!, miles: i.milesOdometer!, gallons: i.gallonsMeasured, span: `${dayOf(i.fromTs)} → ${dayOf(i.toTs)}` }));
}

export interface PricePair {
  id: string;
  /** The fill-up's date as the person's clock showed it ("YYYY-MM-DDTHH:MM"), for ordering. */
  when: string;
  /** What was paid per gallon (discounted). */
  paid: number;
  /** The pump price per gallon. */
  pump: number;
  gallons: number;
  /** (pump − paid) × gallons; negative when the pump was cheaper. */
  savedUsd: number;
  place: string | null;
}

/** One pair per fill-up that has a pump price, newest first. */
export function pricePairs(fillups: readonly Fillup[]): PricePair[] {
  const out: PricePair[] = [];
  for (const f of fillups) {
    const when = wallClock(f);
    if (when === null || f.retailPerGal === null) continue;
    out.push({ id: f.id, when, paid: f.pricePerGal, pump: f.retailPerGal, gallons: f.gallons, savedUsd: (f.retailPerGal - f.pricePerGal) * f.gallons, place: f.location.label });
  }
  return out.sort((a, b) => b.when.localeCompare(a.when));
}
