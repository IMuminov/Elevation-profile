// A trip as a card (docs/WEEKS_TRIPS_PLAN.md §6.4), in a week and in the Trips list. Line 1: route and status. Line 2:
// "Fri 8 AM → Sat 6 PM · 1 d 10 h · 780 mi". Right: earned (big) over gross. Line 3: "$3.08/mi gross · $45/h · 6.9
// mpg". Estimates carry ≈. `cardText` is pure; the Trip screen prints the same figures from it.
import { routeTitle } from '../loads/format';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { tripHours } from '../work/tripMoney';
import type { Trip } from '../work/types';
import { approx, dayHour, hoursText, numMiles, STATUS_WORD, usdOr } from './words';

export interface CardText {
  title: string; status: string; when: string; took: string | null; miles: string;
  earned: string; gross: string;
  /** "$3.08/mi gross", "$45/h", "6.9 mpg" (only those known). */ rates: string[];
  /** The trip's fuel is (partly) an estimate: its earned carries ≈. */ est: boolean;
}

/** The fuel is not all measured: earned and the per-hour figure are estimates. */
export const fuelEstimated = (t: Trip): boolean => t.fuel.gal !== null && t.fuel.measuredShare < 1;

export function cardText(t: Trip, now: number): CardText {
  const start = t.startTs, end = t.endTs;
  const when = start === null ? '—' : `${dayHour(start)} → ${end === null ? 'now' : dayHour(end)}`;
  const hours = tripHours(t, now);
  const est = fuelEstimated(t);
  const m = t.money;
  const r = m.rates;
  const rates = [
    r.grossPerLoadedMile === null ? null : `${usdCents(r.grossPerLoadedMile)}/mi gross`,
    r.netPerHour === null ? null : `${approx(est)}${usdWhole(r.netPerHour)}/h`,
    t.fuel.mpg === null ? null : `${approx(est)}${t.fuel.mpg.toFixed(1)} mpg`,
  ].filter((x): x is string => x !== null);
  return {
    title: routeTitle(t.load), status: STATUS_WORD[t.status], when, took: start === null || hours <= 0 ? null : hoursText(hours),
    miles: numMiles(t.miles.loaded), earned: usdOr(m.earnedUsd, est), gross: m.grossUsd === null ? 'no rate' : `${usdWhole(m.grossUsd)} gross`, rates, est,
  };
}

export function tripCard(t: Trip, now: number, open: (t: Trip, opener: HTMLElement) => void): HTMLElement {
  const c = cardText(t, now);
  const line2 = [c.when, c.took, c.miles].filter(Boolean).join(' · ');
  const btn: HTMLElement = h('button', { type: 'button', class: 'wk-card', 'data-trip': t.id, onclick: () => open(t, btn) },
    h('span', { class: 'wk-card-main' },
      h('span', { class: 'wk-card-l1' }, h('span', { class: 'wk-card-title' }, c.title), h('span', { class: 'wk-chip', 'data-status': t.status }, c.status)),
      h('span', { class: 'wk-card-l2' }, line2),
      c.rates.length ? h('span', { class: 'wk-card-l3' }, c.rates.join(' · ')) : null),
    h('span', { class: 'wk-card-money' },
      h('span', { class: 'wk-card-earned', 'data-tone': t.money.earnedUsd === null ? undefined : t.money.earnedUsd < 0 ? 'bad' : 'ok' }, c.earned),
      h('span', { class: 'wk-card-gross' }, c.gross)),
    h('span', { class: 'wk-card-chev', 'aria-hidden': 'true' }, icon('chevronRight', 18)));
  return btn;
}
