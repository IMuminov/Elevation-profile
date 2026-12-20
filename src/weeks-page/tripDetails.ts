// The screens behind the Trip screen's answers (design C, owner 2026-12-20), so the first screen answers the four
// questions and every older section is one tap away: "Money and fuel" (the receipt, tolls, the fuel and its forecast),
// "Stops and phases" (the trip in time, the chart, the phases and four moments, the stops), "How it went" (road,
// weather, driving and what each figure stands on) and "The load" (what is typed in the app, the load, the miles, the
// actions). Each draws the sections the old single screen drew, unchanged.
import { preferences, savePreferences, historyScope } from '../history/scope';
import { confirmDeleteLoad, openRateSheet } from '../entry/loadActions';
import { openStampSheet } from '../entry/stampSheet';
import { STAMP_WORD, stampLabel, type StampKind } from '../entry/stamps';
import { openWeightSheet } from '../entry/weightSheet';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Trip } from '../work/types';
import { departureSection } from './departureSection';
import { drivingSection } from './drivingSection';
import { tripFuelSection } from './fuelSection';
import { tripMilesRows } from './milesSection';
import { phaseBar, phasesSection } from './phaseBar';
import { roadSection, weatherSection } from './roadSection';
import { loadRows, standsOn } from './standsOn';
import { stopsSection } from './stopsSection';
import { tripChart } from './tripChart';
import { tripReceipt } from './tripReceipt';
import type { TripScreenDeps } from './tripScreen';
import { WORDS } from './words';

export type TripSub = 'money' | 'time' | 'went' | 'load';
export const SUB_TITLE: Record<TripSub, string> = { money: 'Money and fuel', time: 'Stops and phases', went: 'How it went', load: 'The load' };

const sub = (t: Trip, kind: TripSub, ...kids: (Node | null)[]): HTMLElement =>
  h('div', { class: 'ns-content wk-trip-sub', 'data-trip': t.id, 'data-sub': kind }, ...kids);

/** "Tolls on this load": typed by hand while the trip is not on a pay statement (its tolls come from it then). */
function tollsRow(t: Trip, edit: (t: Trip, opener: HTMLElement) => void): HTMLElement {
  const r: HTMLElement = row({ title: 'Tolls on this load', value: t.money.tollsUsd ? usdCents(t.money.tollsUsd) : 'Add', icon: 'receipt', onClick: () => edit(t, r) });
  return rowGroup([r]);
}

export function moneyScreen(t: Trip, deps: TripScreenDeps): HTMLElement {
  return sub(t, 'money',
    tripReceipt(t, deps.now),
    deps.editTolls && !t.money.settlementId ? tollsRow(t, deps.editTolls) : null,
    tripFuelSection(t, deps.fillups, new Date(deps.now)),
    departureSection(t),
    deps.fuelStatus?.(t) ?? null);
}

export function timeScreen(t: Trip, deps: TripScreenDeps): HTMLElement {
  const fix: HTMLElement = row({ title: 'Correct the pickup and delivery times', subtitle: 'Typed by you, else Picked up / Delivered, else the Trip Logger at the address, else the load’s own times', icon: 'clock', onClick: () => deps.correct(t, fix) });
  return sub(t, 'time',
    h('section', { class: 'wk-time' }, phaseBar(t, deps.now), tripChart(t, deps.track, deps.now)),
    phasesSection(t, deps.now),
    stopsSection(t.stops, t, t.phases.some((p) => p.time.movingS !== null)),
    rowGroup([
      fix,
      row({ title: WORDS.showTrack, subtitle: deps.track ? 'From the Trip Logger' : `— ${WORDS.noRecording}`, icon: 'foldedMap', onClick: () => deps.showTrack(t) }),
      row({ title: 'Open the recorded days', subtitle: 'Data → Recorded days', icon: 'list', onClick: () => deps.openDays() }),
    ]));
}

export function wentScreen(t: Trip, deps: TripScreenDeps): HTMLElement {
  return sub(t, 'went',
    roadSection(t, deps.profile),
    weatherSection(t),
    drivingSection(t),
    h('section', { class: 'ns-group wk-stands' }, h('h2', { class: 'ns-group-title' }, 'What this stands on'),
      h('ul', { class: 'wk-stands-list' }, ...standsOn(t).map((s) => h('li', { 'data-level': s.level }, s.text, s.fix ? h('span', { class: 'wk-fix' }, ` ${s.fix}.`) : null)))));
}

export function loadScreen(t: Trip, deps: TripScreenDeps): HTMLElement {
  // typed in the app (phases/11): the bot's own Picked up / Delivered times, the rate, and deleting the load
  const stampRow = (kind: StampKind): HTMLElement => {
    const at = kind === 'pickedUp' ? t.load.pickedUpAt : t.load.deliveredAt;
    const r: HTMLElement = row({ title: STAMP_WORD[kind], value: at ? stampLabel(at) : 'Not tapped', icon: 'pencil', onClick: () => openStampSheet({ load: t.load, kind, opener: r, loads: deps.loads }) });
    return r;
  };
  const rateRow: HTMLElement = row({ title: 'Rate', value: t.load.rate != null ? usdWhole(t.load.rate) : 'Add', icon: 'pencil', onClick: () => openRateSheet({ load: t.load, opener: rateRow }) });
  const actions: HTMLElement[] = [row({ title: 'Open the route on the Map', icon: 'foldedMap', onClick: () => deps.openRoute(t) })];
  const active = historyScope();
  const prefs = preferences();
  if (active && (prefs.assignments[t.id] ?? active) !== active) actions.push(row({ title: 'Assign to current truck and trailer', subtitle: `${prefs.vehicle} · ${prefs.trailer}`, onClick: () => {
    if (active !== historyScope()) return;
    const p = preferences();
    p.assignments[t.id] = active;
    savePreferences(p);
    void import('../history/runtime').then((m) => m.rebuildHistory());
  } }));
  const deleteRow: HTMLElement = row({ title: 'Delete load', icon: 'trash', onClick: () => confirmDeleteLoad({ load: t.load, opener: deleteRow, onDeleted: deps.afterDelete }) });
  actions.push(deleteRow);
  return sub(t, 'load',
    rowGroup([rateRow, stampRow('pickedUp'), stampRow('delivered')], { heading: 'Typed in the app' }),
    rowGroup(loadRows(t).map((x) => {
      if (x.label !== 'Gross weight') return row({ title: x.label, value: x.value });
      // the scale weight is typed here (phases/10): a pencil row that opens the Scale weight sheet
      const r: HTMLElement = row({ title: x.label, value: x.value, icon: 'pencil', onClick: () => openWeightSheet({ load: t.load, opener: r }) });
      r.setAttribute('aria-label', `${x.label}, ${x.value}. Change the scale weight`);
      return r;
    }), { heading: 'Load' }),
    rowGroup(tripMilesRows(t).map((x) => row({ title: x.label, value: x.value })), { heading: 'Miles' }),
    rowGroup(actions, { heading: 'Actions' }));
}

export const SUB_SCREEN: Record<TripSub, (t: Trip, deps: TripScreenDeps) => HTMLElement> = { money: moneyScreen, time: timeScreen, went: wentScreen, load: loadScreen };
