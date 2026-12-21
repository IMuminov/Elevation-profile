// The Trip screen (docs/WEEKS_TRIPS_PLAN.md §6.3), pushed over Weeks (`?tab=weeks&trip=<load id>`), as design C "Four
// answers" (owner, 2026-12-20): four cards, each a question the owner asks of a trip and its answer against his usual
// trip — How much did I make? What did it cost me? How long did it take? How did it go? — then a short list of rows.
// Every older section is one tap away on a screen of its own (`tripDetails.ts`): Money and fuel, Stops and phases,
// How it went, The load. Every figure is the work model's (I5); the card prints the same ones.
import { WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import { weekLabel } from '../loads/weeks';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import type { TerrainProfile } from '../work/terrainOf';
import type { Trip, WorkModel } from '../work/types';
import { costAnswer, madeAnswer } from './tripAnswers';
import { fuelEstimated } from './tripCard';
import { SUB_TITLE, type TripSub } from './tripDetails';
import { timeAnswer, wentAnswer } from './tripWent';
import { plural, WORDS } from './words';

export interface TripScreenDeps {
  now: number;
  today: string;
  fillups: readonly Fillup[];
  /** Every trip of the model: "usual" is read off the ones before this trip. */ trips: readonly Trip[];
  /** The model's recorded track (the trip chart). */ track: WorkModel['track'];
  /** All the loads: a Picked up / Delivered time that does not fit is asked about before it is saved. */ loads?: readonly Load[];
  /** The elevation profile of the loaded phase (Part 9), when the trip was modelled. */ profile?: TerrainProfile | null;
  /** Pushes a screen over the Trip screen (Money and fuel, Stops and phases, How it went, The load): `SUB_SCREEN`. */
  openSub(t: Trip, kind: TripSub): void;
  openRoute(t: Trip): void;
  openDays(): void;
  /** Draws the trip's recorded track on the Map and shows it. */ showTrack(t: Trip): void;
  /** Opens "Correct the pickup and delivery times" (Part 12). */ correct(t: Trip, opener: HTMLElement): void;
  /** The load's fuel estimate: calculating, failed (Retry), addresses changed (Recalculate) or its saved note. */
  fuelStatus?(t: Trip): HTMLElement | null;
  /** "Tolls on this load": typed by hand while the trip is not on a pay statement (its tolls come from it then). */
  editTolls?(t: Trip, opener: HTMLElement): void;
  /** After "Delete load" was confirmed: the screen of a load that is gone closes. */
  afterDelete?(): void;
}

const span = (cls: string, ...kids: (Node | string | null)[]): HTMLElement => h('span', { class: cls }, ...kids);
const pctW = (share: number): string => `${(Math.max(0, Math.min(1, share)) * 100).toFixed(2)}%`;

/** A card that opens the screen behind it: the question, a chevron, then the answer. */
function card(t: Trip, deps: TripScreenDeps, kind: TripSub, ans: string, q: string, ...kids: (Node | null)[]): HTMLElement {
  return h('button', { type: 'button', class: 'wk-ans', 'data-ans': ans, onclick: () => deps.openSub(t, kind) },
    span('wk-ans-head', span('wk-ans-q', q), icon('chevronRight', 14)), ...kids);
}

function madeCard(t: Trip, deps: TripScreenDeps): HTMLElement {
  const a = madeAnswer(t, deps.trips);
  const s = a.strip;
  const strip = s ? h('div', { class: 'wk-strip', role: 'img', 'aria-label': `${a.rank}. Lowest ${s.lo}, ${s.usual}, highest ${s.hi}.` },
    span('wk-strip-line'), ...s.dots.map((d) => h('span', { class: 'wk-strip-dot', style: `left:${pctW(d)}` })), h('span', { class: 'wk-strip-me', style: `left:${pctW(s.me)}` })) : null;
  return h('section', { class: 'wk-ans wk-ans-made', 'data-ans': 'made', 'aria-label': a.caption },
    span('wk-ans-head', span('wk-ans-q', a.caption)),
    h('span', { class: 'wk-ans-value', 'data-tone': a.tone ?? undefined }, a.value),
    span('wk-ans-sub', a.sub),
    a.rank ? h('p', { class: 'wk-ans-rank' }, a.rank) : null,
    strip,
    s ? h('div', { class: 'wk-strip-labels', 'aria-hidden': 'true' }, span('', s.lo), span('', s.usual), span('', s.hi)) : null);
}

function costCard(t: Trip, deps: TripScreenDeps): HTMLElement {
  const a = costAnswer(t, deps.trips);
  return card(t, deps, 'money', 'cost', 'What did it cost me?',
    span('wk-ans-line1', span('wk-ans-value wk-ans-mid', a.value), span('wk-ans-sub', a.sub)),
    span('wk-cost-parts', ...a.parts.map((p) => h('span', { class: 'wk-cost-part', 'data-part': p.id },
      span('wk-cost-top', span('wk-cost-l', p.label, p.note ? span('wk-cost-n', ` ${p.note}`) : null), h('b', null, p.value)),
      span('wk-cost-track', h('span', { class: 'wk-cost-fill', style: `width:${pctW(p.share)}` }))))),
    a.line ? h('span', { class: 'wk-ans-line', 'data-tone': a.line.tone }, a.line.text) : null);
}

function timeCard(t: Trip, deps: TripScreenDeps): HTMLElement {
  const a = timeAnswer(t, deps.now);
  const total = a.parts.reduce((s, p) => s + p.hours, 0);
  const bar = total > 0 ? h('span', { class: 'wk-hours-bar', 'aria-hidden': 'true' }, ...a.parts.filter((p) => p.hours > 0).map((p) =>
    h('span', { 'data-part': p.id, style: `flex:${(p.hours / total).toFixed(4)} 1 0` }, p.hours / total >= 0.18 ? p.label : ''))) : null;
  return card(t, deps, 'time', 'time', a.caption,
    span('wk-ans-line1', span('wk-ans-value wk-ans-mid', a.value), span('wk-ans-sub', a.sub)),
    bar,
    a.parts.length ? span('wk-legend', ...a.parts.map((p) => span('wk-legend-item', h('span', { class: 'wk-legend-sw', 'data-part': p.id }), span('', p.label), h('b', null, p.value)))) : null,
    a.idle ? span('wk-ans-note', a.idle) : null,
    a.parts.length && !a.recorded ? span('wk-ans-note', `Driving and rest: — ${WORDS.noRecording}`) : null);
}

function wentCard(t: Trip, deps: TripScreenDeps): HTMLElement {
  const a = wentAnswer(t, deps.trips, deps.now);
  return card(t, deps, 'went', 'went', a.caption,
    a.word ? span('wk-ans-line1', span('wk-ans-value wk-ans-mid', a.word), span('wk-ans-sub', a.sub)) : span('wk-ans-sub wk-ans-none', a.sub),
    span('wk-went', ...a.boxes.map((b) => h('span', { class: 'wk-went-box', 'data-tone': b.tone, 'data-id': b.id }, span('wk-went-l', b.label), span('wk-went-t', b.text)))));
}

export function tripScreen(t: Trip, deps: TripScreenDeps): HTMLElement {
  const est = fuelEstimated(t);
  const week = t.weekKey ? weekLabel(t.weekKey, deps.today) : null;
  const open = (kind: TripSub): void => deps.openSub(t, kind);
  const drove = deps.track !== null && t.miles.gps !== null;
  const fix: HTMLElement = row({ title: 'Correct the times', subtitle: 'Picked up, delivered, arrived', icon: 'clock', onClick: () => deps.correct(t, fix) });
  const made = madeAnswer(t, deps.trips);
  const usual = made.strip !== null || costAnswer(t, deps.trips).line !== null;
  const notes = [
    usual ? `“Usual” is the middle of your last ${WORK.ui.usualTrips} trips.` : null,
    est ? '≈ Fuel is an estimate until the next fill-up.' : null,
  ].filter((x): x is string => x !== null);
  return h('div', { class: 'ns-content wk-trip', 'data-trip': t.id },
    h('div', { class: 'wk-ans-grid' }, madeCard(t, deps), costCard(t, deps), timeCard(t, deps), wentCard(t, deps)),
    rowGroup([
      row({ title: SUB_TITLE.load, subtitle: [t.load.loadNo, t.load.broker, week ? week.name : WORDS.undated].filter(Boolean).join(' · '), icon: 'list', onClick: () => open('load') }),
      row({ title: SUB_TITLE.time, value: t.stops.length ? plural(t.stops.length, 'stop') : undefined, icon: 'flag', onClick: () => open('time') }),
      drove ? row({ title: 'Show the drive on the Map', icon: 'foldedMap', onClick: () => deps.showTrack(t) })
        : row({ title: 'Open the route on the Map', icon: 'foldedMap', onClick: () => deps.openRoute(t) }),
      fix,
    ]),
    notes.length ? h('p', { class: 'wk-foot-note wk-ans-foot' }, notes.join(' ')) : null);
}
