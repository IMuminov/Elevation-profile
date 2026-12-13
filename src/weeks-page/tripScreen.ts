// The Trip screen (docs/WEEKS_TRIPS_PLAN.md §6.3), pushed over Weeks (`?tab=weeks&trip=<load id>`): header, hero and
// tiles, the receipt, the trip in time and its phases, the load, miles, fuel, what this stands on, and the actions.
// Sections whose data arrives with a later part (stops, the trip chart, road, weather, driving) are drawn with `—` and
// the reason, so the page has one shape. Every figure is the work model's (I5); the card prints the same ones.
import type { Fillup } from '../fuel/fillups';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import type { Trip } from '../work/types';
import { weekLabel } from '../loads/weeks';
import { tripFuelSection } from './fuelSection';
import { tripMilesRows } from './milesSection';
import { phaseBar, phasesSection } from './phaseBar';
import { loadRows, standsOn } from './standsOn';
import { cardText } from './tripCard';
import { tripReceipt } from './tripReceipt';
import { approx, WORDS } from './words';

export interface TripScreenDeps {
  now: number;
  today: string;
  fillups: readonly Fillup[];
  openRoute(t: Trip): void;
  openDays(): void;
}

const waits = (heading: string, what: string): HTMLElement =>
  rowGroup([row({ title: what, value: '—' })], { heading, note: `— ${WORDS.waitsForDays}.` });

export function tripTiles(t: Trip, now: number): { label: string; value: string }[] {
  const c = cardText(t, now);
  const r = t.money.rates;
  return [
    { label: 'Gross per loaded mile', value: r.grossPerLoadedMile === null ? '—' : usdCents(r.grossPerLoadedMile) },
    { label: 'Net per hour', value: r.netPerHour === null ? '—' : `${approx(c.est)}${usdWhole(r.netPerHour)}` },
    { label: 'MPG', value: t.fuel.mpg === null ? '—' : `${approx(c.est)}${t.fuel.mpg.toFixed(1)}` },
    { label: 'Took', value: c.took ?? '—' },
  ];
}

export function tripScreen(t: Trip, deps: TripScreenDeps): HTMLElement {
  const { now } = deps;
  const c = cardText(t, now);
  const week = t.weekKey ? weekLabel(t.weekKey, deps.today) : null;
  const head = h('header', { class: 'wk-trip-head' },
    h('h3', { class: 'wk-trip-title' }, c.title),
    h('p', { class: 'wk-trip-meta' }, [t.load.loadNo, t.load.broker].filter(Boolean).join(' · '),
      week ? h('span', { class: 'wk-chip' }, `${week.name} · ${week.range}`) : h('span', { class: 'wk-chip' }, WORDS.undated),
      h('span', { class: 'wk-chip', 'data-status': t.status }, c.status)));
  const earned = t.money.earnedUsd;
  const top = hero({ caption: WORDS.tripEarned, value: c.earned, tone: earned === null ? undefined : earned < 0 ? 'bad' : 'ok', sub: t.money.grossUsd === null ? 'no rate yet' : `from ${usdWhole(t.money.grossUsd)} gross` });
  top.classList.add('wk-trip-hero');
  const tiles = h('div', { class: 'ns-tiles wk-tiles' }, ...tripTiles(t, now).map((x) => h('div', { class: 'ns-tile' }, h('span', { class: 'ns-tile-l' }, x.label), h('span', { class: 'ns-tile-v' }, x.value))));
  const stands = standsOn(t);
  const actions: HTMLElement[] = [
    row({ title: 'Open the route on the Map', icon: 'foldedMap', onClick: () => deps.openRoute(t) }),
    row({ title: 'Open the recorded days', subtitle: 'Data → Recorded days', icon: 'list', onClick: () => deps.openDays() }),
    row({ title: 'Correct the pickup and delivery times', subtitle: '— arrives with a later update', icon: 'clock' }),
  ];
  return h('div', { class: 'ns-content wk-trip', 'data-trip': t.id },
    head, top, tiles,
    tripReceipt(t, now),
    phaseBar(t, now),
    phasesSection(t, now),
    waits('Stops', 'Numbered stops, detention text'),
    rowGroup(loadRows(t).map((x) => row({ title: x.label, value: x.value })), { heading: 'Load' }),
    rowGroup(tripMilesRows(t).map((x) => row({ title: x.label, value: x.value })), { heading: 'Miles' }),
    tripFuelSection(t, deps.fillups, new Date(now)),
    waits('Road', 'Climb, descent, highest point, steepest grade'),
    waits('Weather', 'Temperature, wind, wet and snow time'),
    waits('Driving', 'Speed, cruise, time over the target, harsh events'),
    h('section', { class: 'ns-group wk-stands' }, h('h2', { class: 'ns-group-title' }, 'What this stands on'),
      h('ul', { class: 'wk-stands-list' }, ...stands.map((s) => h('li', { 'data-level': s.level }, s.text, s.fix ? h('span', { class: 'wk-fix' }, ` ${s.fix}.`) : null)))),
    rowGroup(actions, { heading: 'Actions' }));
}
