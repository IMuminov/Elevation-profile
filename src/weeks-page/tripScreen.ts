// The Trip screen (docs/WEEKS_TRIPS_PLAN.md §6.3), pushed over Weeks (`?tab=weeks&trip=<load id>`): header, hero and
// tiles, the receipt, the trip in time and its phases, the load, miles, fuel, what this stands on, and the actions.
// The trip chart, stops and driving read the Trip Logger's track (Part 8); road, weather and where the fuel went, the
// fuel model's run over the trip's days (Part 9). A section without its data draws `—` and the reason, so the page has one shape. Every figure is the work model's (I5); the card prints the same ones.
import { destinationTime } from '../history/arrival';
import { sharedDepartureDb } from '../history/departureStore';
import { preferences, savePreferences, historyScope } from '../history/scope';
import type { Fillup } from '../fuel/fillups';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import type { Trip, WorkModel } from '../work/types';
import { weekLabel } from '../loads/weeks';
import { tripFuelSection } from './fuelSection';
import { tripMilesRows } from './milesSection';
import { phaseBar, phasesSection } from './phaseBar';
import { loadRows, standsOn } from './standsOn';
import { drivingSection } from './drivingSection';
import { stopsSection } from './stopsSection';
import { cardText } from './tripCard';
import { tripChart } from './tripChart';
import { tripReceipt } from './tripReceipt';
import { confirmDeleteLoad, openRateSheet } from '../entry/loadActions';
import type { Load } from '../loads/api';
import { openStampSheet } from '../entry/stampSheet';
import { STAMP_WORD, stampLabel, type StampKind } from '../entry/stamps';
import { openWeightSheet } from '../entry/weightSheet';
import { roadSection, weatherSection } from './roadSection';
import type { TerrainProfile } from '../work/terrainOf';
import { approx, WORDS } from './words';

export interface TripScreenDeps {
  now: number;
  today: string;
  fillups: readonly Fillup[];
  /** The model's recorded track (the trip chart). */ track: WorkModel['track'];
  /** All the loads: a Picked up / Delivered time that does not fit is asked about before it is saved. */ loads?: readonly Load[];
  /** The elevation profile of the loaded phase (Part 9), when the trip was modelled. */ profile?: TerrainProfile | null;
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

const corrected = (t: Trip): boolean => [t.pickup.arrive, t.pickup.depart, t.delivery.arrive, t.delivery.depart].some((m) => m?.src === 'override');

export function tripTiles(t: Trip, now: number): { label: string; value: string }[] {
  const c = cardText(t, now);
  const r = t.money.rates;
  return [
    { label: 'Gross per loaded mile', value: r.grossPerLoadedMile === null ? '—' : usdCents(r.grossPerLoadedMile) },
    { label: 'Earned per loaded mile', value: r.earnedPerLoadedMile === null ? '—' : `${approx(c.est)}${usdCents(r.earnedPerLoadedMile)}` },
    { label: 'MPG', value: t.fuel.mpg === null ? '—' : `${approx(c.est)}${t.fuel.mpg.toFixed(1)}` },
    { label: 'Took', value: c.took ?? '—' },
  ];
}

/** The tolls of a trip not on a statement: typed by hand (Data → Costs keeps them by load). */
function tollsRow(t: Trip, edit: (t: Trip, opener: HTMLElement) => void): HTMLElement {
  const r: HTMLElement = row({ title: 'Tolls on this load', value: t.money.tollsUsd ? usdCents(t.money.tollsUsd) : 'Add', icon: 'receipt', onClick: () => edit(t, r) });
  return rowGroup([r]);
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
  const departureForecast = h('div', { hidden: true });
  const prefs = preferences();
  const active = historyScope();
  const scope = active ? prefs.assignments[t.id] ?? active : null;
  if (scope) void sharedDepartureDb().then(async db => Promise.all([db.original(scope,t.id),db.candidates(scope,t.id)])).then(([record,versions]) => {
    if (historyScope() !== active) return;
    const latest = versions.filter(v => v.id !== record?.id && (!record || v.createdAt >= record.createdAt)).sort((a,b) => b.createdAt-a.createdAt)[0];
    const updates = latest ? [row({title: latest.version === 'reroute' ? 'Reroute estimate' : latest.remainingFromM != null ? 'Remaining route estimate' : latest.version === 'late' ? 'Late full-route estimate' : 'Revised estimate',
      value:`${latest.curve.fuelGal.at(-1)?.toFixed(1)} gal`,subtitle:`${new Date(latest.createdAt).toLocaleString()} · ${latest.remainingFromM == null ? '' : 'Partial coverage · '}Moving fuel only · excluded from original scoring`})] : [];
    if (!record) {
      if (latest) {
        departureForecast.replaceChildren(rowGroup(updates,{heading:'No locked departure forecast'}));
        departureForecast.hidden=false;
      }
      return;
    }
    const pair = record.paired;
    const curve = pair?.promoted ? pair.personal : record.curve;
    const idle = pair ? (pair.promoted ? pair.personalIdlePerM : pair.genericIdlePerM) * (curve.distanceM.at(-1) ?? 0) : 0;
    const gal = (curve.fuelGal.at(-1) ?? 0) + idle;
    const seconds = curve.timeS.at(-1);
    if (gal === undefined || seconds === undefined) return;
    departureForecast.replaceChildren(rowGroup([
      row({ title: 'Original departure forecast', value: `${gal.toFixed(1)} gal`, subtitle: pair ? `Loaded route including ${idle.toFixed(1)} gal planned idle · ${pair.promoted ? 'personalized' : 'generic'}` : 'Loaded route, moving fuel only' }),
      ...(pair?.deadheadGal != null ? [row({title:'All planned miles',value:`${(gal+pair.deadheadGal).toFixed(1)} gal`,subtitle:'Includes estimated deadhead fuel'})] : []),
      ...(pair?.promoted && pair.stopS != null ? [row({title:'Expected arrival',value:destinationTime((record.departedAt ?? record.createdAt)+(seconds+pair.stopS)*1000,t.load.delivery),subtitle:`Includes ${Math.round(pair.stopS/60)} min of expected stops`})] : []),
      ...updates,
      ...(t.miles.gps != null ? [row({title:'Recorded vs planned loaded distance',value:`${(t.miles.gps-(curve.distanceM.at(-1) ?? 0)/1609.344).toFixed(1)} mi`,subtitle:'GPS miles minus original route miles'})] : []),
      row({ title: 'Predicted moving time', value: `${(seconds / 3600).toFixed(1)} h` }),
    ], { heading: 'Departure forecast' }));
    departureForecast.hidden = false;
  }).catch(() => undefined);
  const actions: HTMLElement[] = [
    row({ title: 'Open the route on the Map', icon: 'foldedMap', onClick: () => deps.openRoute(t) }),
    row({ title: WORDS.showTrack, subtitle: deps.track ? 'From the Trip Logger' : `— ${WORDS.noRecording}`, icon: 'foldedMap', onClick: () => deps.showTrack(t) }),
    row({ title: 'Open the recorded days', subtitle: 'Data → Recorded days', icon: 'list', onClick: () => deps.openDays() }),
  ];
  const fix: HTMLElement = row({ title: 'Correct the pickup and delivery times', subtitle: corrected(t) ? 'Some times are corrected by hand' : 'Typed by you, else Picked up / Delivered, else the Trip Logger at the address, else the load’s own times', icon: 'clock', onClick: () => deps.correct(t, fix) });
  actions.push(fix);
  if (active && scope !== active) actions.push(row({ title:'Assign to current truck and trailer',
    subtitle:`${prefs.vehicle} · ${prefs.trailer}`,onClick:() => {
      if (active !== historyScope()) return;
      const p = preferences();
      p.assignments[t.id] = active;
      savePreferences(p);
      void import('../history/runtime').then(m => m.rebuildHistory());
    } }));
  // typed in the app (phases/11): the bot's own Picked up / Delivered times, the rate, and deleting the load
  const stampRow = (kind: StampKind): HTMLElement => {
    const at = kind === 'pickedUp' ? t.load.pickedUpAt : t.load.deliveredAt;
    const r: HTMLElement = row({ title: STAMP_WORD[kind], value: at ? stampLabel(at) : 'Not tapped', icon: 'pencil', onClick: () => openStampSheet({ load: t.load, kind, opener: r, loads: deps.loads }) });
    return r;
  };
  const rateRow: HTMLElement = row({ title: 'Rate', value: t.load.rate != null ? usdWhole(t.load.rate) : 'Add', icon: 'pencil', onClick: () => openRateSheet({ load: t.load, opener: rateRow }) });
  const deleteRow: HTMLElement = row({ title: 'Delete load', icon: 'trash', onClick: () => confirmDeleteLoad({ load: t.load, opener: deleteRow, onDeleted: deps.afterDelete }) });
  actions.push(deleteRow);
  return h('div', { class: 'ns-content wk-trip', 'data-trip': t.id },
    head, top, tiles,
    tripReceipt(t, now),
    deps.editTolls && !t.money.settlementId ? tollsRow(t, deps.editTolls) : null,
    h('section', { class: 'wk-time' }, phaseBar(t, now), tripChart(t, deps.track, now)),
    phasesSection(t, now),
    stopsSection(t.stops, t, t.phases.some((p) => p.time.movingS !== null)),
    rowGroup([rateRow, stampRow('pickedUp'), stampRow('delivered')], { heading: 'Typed in the app' }),
    rowGroup(loadRows(t).map((x) => {
      if (x.label !== 'Gross weight') return row({ title: x.label, value: x.value });
      // the scale weight is typed here (phases/10): a pencil row that opens the Scale weight sheet
      const r: HTMLElement = row({ title: x.label, value: x.value, icon: 'pencil', onClick: () => openWeightSheet({ load: t.load, opener: r }) });
      r.setAttribute('aria-label', `${x.label}, ${x.value}. Change the scale weight`);
      return r;
    }), { heading: 'Load' }),
    rowGroup(tripMilesRows(t).map((x) => row({ title: x.label, value: x.value })), { heading: 'Miles' }),
    tripFuelSection(t, deps.fillups, new Date(now)),
    departureForecast,
    deps.fuelStatus?.(t) ?? null,
    roadSection(t, deps.profile),
    weatherSection(t),
    drivingSection(t),
    h('section', { class: 'ns-group wk-stands' }, h('h2', { class: 'ns-group-title' }, 'What this stands on'),
      h('ul', { class: 'wk-stands-list' }, ...stands.map((s) => h('li', { 'data-level': s.level }, s.text, s.fix ? h('span', { class: 'wk-fix' }, ` ${s.fix}.`) : null)))),
    rowGroup(actions, { heading: 'Actions' }));
}
