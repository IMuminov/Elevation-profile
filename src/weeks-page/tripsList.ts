// Weeks → Trips, design C "Week line" (owner, 2026-12-18), built to the mock-up: sort chips in one sideways row
// (Newest · Earned · Gross per mile · MPG · Recorded history; no per-hour sort), then under Newest one timeline: a rail
// down the left with the day and hour, a week marker (name, range, net) where a week starts, each trip as a card and
// the gap before it as a thin amber line. Any other sort is one ranked list of the same cards. Undated loads at the end.
// `sortTrips`, `groupTrips` and `neighborTrip` are pure.
import { repeats } from '../history/panel';
import { preferences } from '../history/scope';
import { currentHistory } from '../history/context';
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { weekLabel } from '../loads/weeks';
import { usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import type { Gap, GapPiece, Trip, WorkModel } from '../work/types';
import { cash, cashOr, signedCash } from './cash';
import { cardText, fuelEstimated } from './tripCard';
import { cityOf, liveProgress } from './tripTiles';
import { weekItems } from './weekOrder';
import { dayHour, hoursText, numMiles, WORDS } from './words';

export type TripSort = 'newest' | 'gross' | 'mpg' | 'earned' | 'history';
export const SORTS: readonly { id: TripSort; label: string }[] = [
  { id: 'newest', label: 'Newest' }, { id: 'earned', label: 'Earned' }, { id: 'gross', label: 'Gross per mile' }, { id: 'mpg', label: 'MPG' }, { id: 'history', label: 'Recorded history' },
];

const KEY: Record<Exclude<TripSort, 'newest' | 'history'>, (t: Trip) => number | null> = {
  gross: (t) => t.money.rates.grossPerLoadedMile, mpg: (t) => t.fuel.mpg, earned: (t) => t.money.earnedUsd,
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
  openGap(p: GapPiece, gap: Gap | null, opener: HTMLElement): void;
}

/** "Thu" over "6 AM". */
const when = (ts: number): HTMLElement => {
  const [day, ...rest] = dayHour(ts).split(' ');
  return h('span', { class: 'wk-rail-when' }, day, h('br'), rest.join(' '));
};

/** A trip as the timeline's card: route and a chevron (or the live chip); miles · how long, earned big; the rates. */
export function railCard(t: Trip, now: number, open: (t: Trip, opener: HTMLElement) => void): HTMLElement {
  const c = cardText(t, now);
  const est = fuelEstimated(t);
  const live = t.endTs === null && t.status !== 'booked' && t.startTs !== null && t.startTs <= now;
  const progress = live ? liveProgress(t) : null;
  const loaded = t.miles.loaded ? Math.round(t.miles.loaded.v) : null;
  const miles = progress !== null && loaded !== null ? `${Math.round(progress * loaded)} of ${loaded} mi` : numMiles(t.miles.loaded);
  const name = `${cityOf(t.load.pickup)} → ${cityOf(t.load.delivery)}`;
  const btn: HTMLElement = h('button', { type: 'button', class: 'wk-card', 'data-trip': t.id, onclick: () => open(t, btn) },
    h('span', { class: 'wk-card-l1' }, h('span', { class: 'wk-card-title' }, name),
      live ? h('span', { class: 'wk-live-chip' }, h('span', { class: 'wk-live-dot' }), c.status) : t.status === 'booked' ? h('span', { class: 'wk-chip' }, c.status) : icon('chevronRight', 13)),
    h('span', { class: 'wk-card-l2' }, h('span', { class: 'wk-card-meta' }, [miles, c.took].filter(Boolean).join(' · ')),
      h('span', { class: 'wk-card-earned', 'data-tone': t.money.earnedUsd === null ? null : t.money.earnedUsd < 0 ? 'bad' : 'ok' }, cashOr(t.money.earnedUsd, est))),
    live && progress !== null
      ? h('span', { class: 'wk-card-progress', 'aria-hidden': 'true' }, h('span', { style: { width: `${(progress * 100).toFixed(1)}%` } }))
      : c.rates.length ? h('span', { class: 'wk-card-l3' }, c.rates.join(' · ')) : null);
  return btn;
}

const railRow = (kind: 'trip' | 'live' | 'gap' | 'mark', whenEl: HTMLElement | null, content: HTMLElement, last = false): HTMLElement =>
  h('div', { class: 'wk-rail-row', 'data-kind': kind, 'data-last': last ? 'true' : null }, whenEl ?? h('span', { class: 'wk-rail-when' }), h('span', { class: 'wk-rail-line', 'aria-hidden': 'true' }, h('span', { class: 'wk-rail-dot' })), content);

/** The gap before a trip: "15 h · 106 empty mi" and its fuel; it opens the gap's screen. */
function gapLine(p: GapPiece, gap: Gap | null, now: number, open: TripsListDeps['openGap']): HTMLElement {
  const hours = (Math.min(p.endTs, now) - p.startTs) / 3_600_000;
  const text = [hoursText(Math.max(0, hours)), p.emptyMiles ? `${numMiles(p.emptyMiles)} empty`.replace(' mi empty', ' empty mi') : null].filter(Boolean).join(' · ');
  const fuelEst = p.fuel.gal !== null && p.fuel.measuredShare < 1;
  const btn: HTMLElement = h('button', { type: 'button', class: 'wk-gap', 'data-gap': p.gapId, onclick: () => open(p, gap, btn) },
    h('span', { class: 'wk-gap-text' }, gap?.endTs === null && p.endTs >= now - 1 ? `${WORDS.between} · ${text}` : text),
    h('b', { class: 'wk-gap-v' }, p.fuel.usd === null ? '' : `${fuelEst ? '≈ ' : ''}${signedCash(-p.fuel.usd)}`));
  return btn;
}

function timeline(d: TripsListDeps): HTMLElement {
  const { model, now } = d;
  const out: HTMLElement[] = [];
  let count = 0;
  for (const w of model.weeks) {
    if (count >= WORK.ui.tripsListMax) break;
    const items = weekItems(w, model);
    if (!w.trips.length) continue;
    const lab = weekLabel(w.key, model.today);
    out.push(railRow('mark', null, h('div', { class: 'wk-mark' }, h('span', null, h('b', null, lab.name), h('span', { class: 'wk-mark-range' }, ` · ${lab.range}`)),
      h('b', { class: 'wk-mark-net', 'data-tone': w.money.netUsd !== null && w.money.netUsd < 0 ? 'bad' : null }, w.money.netUsd === null ? '—' : cash(w.money.netUsd)))));
    for (const i of items) {
      if (i.kind === 'gap') { out.push(railRow('gap', when(i.piece.startTs), gapLine(i.piece, i.gap, now, d.openGap))); continue; }
      const t = i.trip;
      const live = t.endTs === null && t.status !== 'booked' && t.startTs !== null && t.startTs <= now;
      out.push(railRow(live ? 'live' : 'trip', t.startTs === null ? null : when(t.startTs), railCard(t, now, d.openTrip)));
      count++;
    }
  }
  out[out.length - 1]?.setAttribute('data-last', 'true');
  return h('div', { class: 'wk-rail' }, ...out);
}

function historyList(d: TripsListDeps): HTMLElement {
  const { model, now } = d;
  const history = currentHistory();
  const rows = new Map(history.trips.map((x) => [x.id, x]));
  const list = h('div', { class: 'wk-ranked' });
  const search = h('input', { type: 'search', placeholder: 'Search lane or load', 'aria-label': 'Search lane or load', class: 'wk-sort' });
  const date = h('input', { type: 'date', 'aria-label': 'Trips since', class: 'wk-sort' });
  const kind = h('select', { 'aria-label': 'Trip section', class: 'wk-sort' }, h('option', { value: 'loaded' }, 'Loaded'), h('option', { value: 'gap' }, 'Before pickup'));
  const prefs = preferences();
  const facility = h('select', { 'aria-label': 'Recurring facility', class: 'wk-sort', style: { maxWidth: '100%' } },
    h('option', { value: '' }, 'All facilities'), ...repeats(history.trips).filter((x) => !prefs.hidden.includes(x.key)).map((x) => h('option', { value: x.key }, prefs.labels[x.key] || x.label)));
  const filter = (): void => {
    const items = sortTrips(model.trips, 'history').flatMap((t) => {
      const x = rows.get(t.id);
      if (!x || (facility.value && !x.facilities?.some((f) => f.key === facility.value)) || (kind.value === 'loaded' && !x.distanceM) || (date.value && x.startTs < date.valueAsNumber)
        || !(routeTitle(t.load) + ' ' + (t.load.loadNo ?? '')).toLowerCase().includes(search.value.trim().toLowerCase())) return [];
      if (kind.value === 'gap') return x.gap ? [row({ title: 'Before ' + routeTitle(t.load), subtitle: x.gap.miles === null ? 'Unknown distance' : `${Math.round(x.gap.miles)} empty mi`, onClick: () => d.openTrip(t, kind) })] : [];
      return [railCard(t, now, d.openTrip), h('p', { class: 'ns-note' }, x.recordedGal === null ? 'Recorded fuel model unavailable' : `${x.recordedGal.toFixed(1)} gal modeled from recorded driving`)];
    });
    list.replaceChildren(...(items.length ? items : [h('p', { class: 'ns-note' }, 'No matching completed trips with recorded driving.')]));
  };
  for (const input of [search, date, kind, facility]) input.addEventListener('input', filter);
  filter();
  return h('div', { class: 'wk-trips' }, h('div', { class: 'wk-filters' }, search, date, kind, facility), list);
}

export function tripsList(d: TripsListDeps): HTMLElement {
  const { model, now } = d;
  const chips = h('div', { class: 'wk-sorts', role: 'group', 'aria-label': 'Sort trips' },
    ...SORTS.map((s) => h('button', { type: 'button', class: 'wk-sort', 'aria-pressed': String(s.id === d.sort), onclick: () => d.onSort(s.id) }, h('span', null, s.label))));
  const undated = model.undated.length ? rowGroup(model.undated.map((l: Load) => row({ title: routeTitle(l), subtitle: l.loadNo ?? undefined, value: l.rate === null ? '—' : usdWhole(l.rate) })), { heading: WORDS.undated, note: 'No pickup or delivery date: in no week.' }) : null;
  if (!model.trips.length) return h('div', { class: 'wk-trips' }, chips, h('p', { class: 'ns-note' }, 'No trips yet.'), undated);
  const body = d.sort === 'history' ? historyList(d)
    : d.sort === 'newest' ? timeline(d)
      : h('div', { class: 'wk-ranked' }, ...sortTrips(model.trips, d.sort).map((t) => railCard(t, now, d.openTrip)));
  return h('div', { class: 'wk-trips' }, chips, body, undated);
}
