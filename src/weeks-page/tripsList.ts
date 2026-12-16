// Weeks → Trips (docs/WEEKS_TRIPS_PLAN.md §6.4): every trip, newest first under week headers (week name, net), with
// sort chips Newest · Gross per mile · Per hour · MPG · Earned (any sort but Newest is one ranked list). Undated loads
// at the end. Gaps are not listed here. `sortTrips` and `groupTrips` are pure.
import { repeats } from '../history/panel';
import { preferences } from '../history/scope';
import { currentHistory } from '../history/context';
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { weekLabel } from '../loads/weeks';
import { usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Trip, WorkModel } from '../work/types';
import { tripCard } from './tripCard';
import { WORDS } from './words';

export type TripSort = 'newest' | 'gross' | 'hour' | 'mpg' | 'earned' | 'history';
export const SORTS: readonly { id: TripSort; label: string }[] = [
  { id: 'newest', label: 'Newest' }, { id: 'history', label: 'Recorded history' }, { id: 'gross', label: 'Gross per mile' }, { id: 'hour', label: 'Per hour' }, { id: 'mpg', label: 'MPG' }, { id: 'earned', label: 'Earned' },
];

const KEY: Record<Exclude<TripSort, 'newest' | 'history'>, (t: Trip) => number | null> = {
  gross: (t) => t.money.rates.grossPerLoadedMile, hour: (t) => t.money.rates.netPerHour, mpg: (t) => t.fuel.mpg, earned: (t) => t.money.earnedUsd,
};

/** Newest first, or highest first by the chosen figure (trips without it last, newest first among them). At most `WORK.ui.tripsListMax`. */
export function sortTrips(trips: readonly Trip[], by: TripSort): Trip[] {
  const newest = (a: Trip, b: Trip): number => (b.startTs ?? 0) - (a.startTs ?? 0);
  const list = by === 'history' ? trips.filter((t) => t.status === 'closed' && t.driving !== null) : [...trips];
  if (by === 'newest' || by === 'history') list.sort(newest);
  else {
    const k = KEY[by];
    list.sort((a, b) => { const x = k(a), y = k(b); return x === null && y === null ? newest(a, b) : x === null ? 1 : y === null ? -1 : y - x || newest(a, b); });
  }
  return list.slice(0, WORK.ui.tripsListMax);
}

/**
 * The trip a side swipe turns to from trip `id`: step 1 (right to left) the next, newer one; step -1 (left to right)
 * the previous, older one. Null at either end, or when `id` is not a trip.
 */
export function neighborTrip(trips: readonly Trip[], id: string, step: -1 | 1): Trip | null {
  const list = sortTrips(trips, 'newest');
  const i = list.findIndex((t) => t.id === id);
  return i < 0 ? null : list[i - step] ?? null;
}

/** Trips under their week (newest week first), for the Newest sort. */
export function groupTrips(trips: readonly Trip[]): { key: string; trips: Trip[] }[] {
  const by = new Map<string, Trip[]>();
  for (const t of sortTrips(trips, 'newest')) if (t.weekKey) by.set(t.weekKey, [...(by.get(t.weekKey) ?? []), t]);
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([key, list]) => ({ key, trips: list }));
}

export interface TripsListDeps {
  model: WorkModel; now: number; sort: TripSort;
  onSort(s: TripSort): void;
  openTrip(t: Trip, opener: HTMLElement): void;
}

export function tripsList(d: TripsListDeps): HTMLElement {
  const { model, now } = d;
  const chips = h('div', { class: 'wk-sorts', role: 'group', 'aria-label': 'Sort trips' },
    ...SORTS.map((s) => h('button', { type: 'button', class: 'wk-sort', 'aria-pressed': String(s.id === d.sort), onclick: () => d.onSort(s.id) }, s.label)));
  if (d.sort === 'history') {
    const history = currentHistory();
    const rows = new Map(history.trips.map(x => [x.id,x]));
    const list = h('div',{class:'wk-items'});
    const search = h('input',{type:'search',placeholder:'Search lane or load','aria-label':'Search lane or load',class:'wk-sort'});
    const date = h('input',{type:'date','aria-label':'Trips since',class:'wk-sort'});
    const kind = h('select',{'aria-label':'Trip section',class:'wk-sort'},
      h('option',{value:'loaded'},'Loaded'),h('option',{value:'gap'},'Before pickup'));
    const prefs = preferences();
    const facility = h('select',{'aria-label':'Recurring facility',class:'wk-sort',style:{maxWidth:'100%'}},
      h('option',{value:''},'All facilities'),...repeats(history.trips).filter(x => !prefs.hidden.includes(x.key))
        .map(x => h('option',{value:x.key},prefs.labels[x.key] || x.label)));
    const filter = () => {
      const items = sortTrips(model.trips,'history').flatMap(t => {
        const x = rows.get(t.id);
        if (!x || (facility.value && !x.facilities?.some(f => f.key === facility.value)) || (kind.value === 'loaded' && !x.distanceM) || (date.value && x.startTs < date.valueAsNumber)
          || !(routeTitle(t.load)+' '+(t.load.loadNo ?? '')).toLowerCase().includes(search.value.trim().toLowerCase())) return [];
        if (kind.value === 'gap') return x.gap ? [row({ title:'Before '+routeTitle(t.load),
          subtitle:x.gap.miles === null ? 'Unknown distance' : `${Math.round(x.gap.miles)} empty mi`,onClick:() => d.openTrip(t,kind) })] : [];
        return [tripCard(t,now,d.openTrip),h('p',{class:'ns-note'},x.recordedGal === null ? 'Recorded fuel model unavailable' : `${x.recordedGal.toFixed(1)} gal modeled from recorded driving`)];
      });
      list.replaceChildren(...(items.length ? items : [h('p',{class:'ns-note'},'No matching completed trips with recorded driving.')]));
    };
    for (const input of [search,date,kind,facility]) input.addEventListener('input',filter);
    filter();
    return h('div',{class:'wk-trips'},chips,h('div',{class:'wk-sorts',style:{flexWrap:'wrap'}},search,date,kind,facility),list);
  }
  const weeks = new Map(model.weeks.map((w) => [w.key, w]));
  const body = d.sort === 'newest'
    ? groupTrips(model.trips).map((g) => {
      const w = weeks.get(g.key);
      const lab = weekLabel(g.key, model.today);
      return h('section', { class: 'ns-group wk-trips-week' },
        h('h2', { class: 'ns-group-title wk-week-head' }, h('span', {}, `${lab.name} · ${lab.range}`), h('span', { class: 'wk-week-net' }, w?.money.netUsd == null ? '—' : `${usdWhole(w.money.netUsd)} net`)),
        h('div', { class: 'wk-items' }, ...g.trips.map((t) => tripCard(t, now, d.openTrip))));
    })
    : [h('section', { class: 'ns-group' }, h('div', { class: 'wk-items' }, ...sortTrips(model.trips, d.sort).map((t) => tripCard(t, now, d.openTrip))))];
  const undated = model.undated.length ? rowGroup(model.undated.map((l: Load) => row({ title: routeTitle(l), subtitle: l.loadNo ?? undefined, value: l.rate === null ? '—' : usdWhole(l.rate) })), { heading: WORDS.undated, note: 'No pickup or delivery date: in no week.' }) : null;
  if (!model.trips.length) return h('div', { class: 'wk-trips' }, h('p', { class: 'ns-note' }, 'No trips yet.'), undated);
  return h('div', { class: 'wk-trips' }, chips, ...body, undated);
}
