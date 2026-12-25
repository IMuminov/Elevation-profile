// A trip's figures in words (docs/WEEKS_TRIPS_PLAN.md §6.4): route and status; "Fri 8 AM → Sat 6 PM", how long, the
// loaded miles; earned over gross; "$3.08/mi gross · 6.9 mpg". Estimates carry ≈. Pure: the Trip screen and the Trips
// timeline print the same figures from it.
import { routeTitle } from '../loads/format';
import { usdCents, usdWhole } from '../money/summary';
import { tripHours } from '../work/tripMoney';
import type { Trip } from '../work/types';
import { tripZones } from '../work/zones';
import { approx, dayHour, hoursText, numMiles, STATUS_WORD, usdOr } from './words';

export interface CardText {
  title: string; status: string; when: string; took: string | null; miles: string;
  earned: string; gross: string;
  /** "$3.08/mi gross", "6.9 mpg" (only those known; no per-hour figure, owner 2026-12-18). */ rates: string[];
  /** The trip's fuel is (partly) an estimate: its earned carries ≈. */ est: boolean;
}

/** The fuel is not all measured: earned and the per-hour figure are estimates. */
export const fuelEstimated = (t: Trip): boolean => t.fuel.gal !== null && t.fuel.measuredShare < 1;

export function cardText(t: Trip, now: number): CardText {
  const start = t.startTs, end = t.endTs, zone = tripZones(t);
  const when = start === null ? '—' : `${dayHour(start, zone.from)} → ${end === null ? 'now' : dayHour(end, zone.to)}`;
  const hours = tripHours(t, now);
  const est = fuelEstimated(t);
  const m = t.money;
  const r = m.rates;
  const rates = [
    r.grossPerLoadedMile === null ? null : `${usdCents(r.grossPerLoadedMile)}/mi gross`,
    t.fuel.mpg === null ? null : `${approx(est)}${t.fuel.mpg.toFixed(1)} mpg`,
  ].filter((x): x is string => x !== null);
  return {
    title: routeTitle(t.load), status: STATUS_WORD[t.status], when, took: start === null || hours <= 0 ? null : hoursText(hours),
    miles: numMiles(t.miles.loaded), earned: usdOr(m.earnedUsd, est), gross: m.grossUsd === null ? 'no rate' : `${usdWhole(m.grossUsd)} gross`, rates, est,
  };
}
