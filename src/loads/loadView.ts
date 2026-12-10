// One load as a row (phone: tap to expand; rail: tap to select) and as the rail's detail pane.
import { h } from '../ui/dom';
import type { Load } from './api';
import { loadLines, money, routeTitle, savedLabel, timesLine } from './format';
import { barMiles } from './summary';
import type { FuelRecord } from './fuelRecord';
import type { FuelState } from './fuelJob';
import { fuelStatus } from './fuelView';
import type { FuelLookup } from './weeks';

export interface RowCtx {
  fuel: FuelLookup;
  /** The saved estimates (for the note under the figures). */
  fuelRecords: ReadonlyMap<string, FuelRecord>;
  fuelState(id: string): FuelState;
  onFuelAction(load: Load, action: 'retry' | 'recalculate'): void;
  live: ReadonlySet<string>;
  rail: boolean;
  expandedId: string | null;
  selectedId: string | null;
  onTap(load: Load): void;
  onShowRoute(load: Load): void;
}

export const liveBadge = (): HTMLElement => h('span', { class: 'load-live' }, h('span', { class: 'load-live-dot', 'aria-hidden': 'true' }), 'LIVE');

const fuelOf = (l: Load, ctx: RowCtx): number | null => ctx.fuel.get(l.id)?.costUsd ?? null;

/** The plain lines of a load: load #, broker, the message's own details, when it was saved, the original text. */
function extraLines(l: Load): (HTMLElement | null)[] {
  return [
    l.loadNo || l.broker ? h('p', { class: 'load-ref' }, [l.loadNo ? `Load ${l.loadNo}` : '', l.broker ?? ''].filter(Boolean).join(' · ')) : null,
    ...loadLines(l).map((t) => h('p', null, t)),
    h('p', { class: 'fin-hint' }, `Saved ${savedLabel(l.addedAt ?? l.updatedAt)}`),
    l.text ? h('details', null, h('summary', null, 'Original message'), h('pre', null, l.text)) : null,
  ];
}

function moneyRows(l: Load, ctx: RowCtx): HTMLElement {
  const fuel = fuelOf(l, ctx);
  const row = (label: string, value: string, cls = '') => h('div', { class: `money-row ${cls}` }, h('span', null, label), h('strong', null, value));
  return h('div', { class: 'money-rows' },
    row('Rate', l.rate != null ? money(l.rate) : 'not set'),
    fuel !== null ? [row('Fuel (estimate)', `− ${money(fuel)}`, 'is-fuel'), row('After fuel', l.rate != null ? money(l.rate - fuel) : '—', 'is-after')] : null,
    fuelStatus(l, ctx));
}

export function loadRow(l: Load, ctx: RowCtx): HTMLElement {
  const live = ctx.live.has(l.id);
  const title = `${live ? 'Live. ' : ''}${routeTitle(l).replace('→', 'to')}`;
  const open = !ctx.rail && ctx.expandedId === l.id;
  const detail = h('div', { class: 'load-detail', id: `load-${l.id}`, hidden: !open },
    moneyRows(l, ctx),
    h('button', { type: 'button', class: 'fin-btn load-route-btn', onclick: () => ctx.onShowRoute(l) }, 'Show route on map'),
    extraLines(l));
  const bar = h('button', {
    type: 'button', class: 'load-bar',
    ...(ctx.rail ? { 'aria-pressed': String(ctx.selectedId === l.id) } : { 'aria-expanded': String(open), 'aria-controls': detail.id }),
    'data-load': l.id, onclick: () => ctx.onTap(l),
  },
    h('span', { class: 'load-main' },
      live ? liveBadge() : null,
      h('span', { class: 'load-route' }, routeTitle(l)),
      h('span', { class: 'load-times' }, timesLine(l))),
    l.rate != null ? h('strong', { class: 'load-rate' }, money(l.rate)) : h('span', { class: 'load-rate load-norate' }, 'No rate'));
  return h('article', { class: `load-item${ctx.rail && ctx.selectedId === l.id ? ' is-selected' : ''}`, 'aria-label': title }, bar, ctx.rail ? null : detail);
}

/** The rail's right-hand pane for the selected load. */
export function loadPane(l: Load | null, ctx: RowCtx): HTMLElement {
  if (!l) return h('section', { class: 'load-pane', 'aria-label': 'Load detail' }, h('p', { class: 'fin-hint' }, 'Select a load to see it here.'));
  const fuel = fuelOf(l, ctx);
  const mi = barMiles(l);
  const stat = (label: string, value: string) => h('div', { class: 'stat-box' }, h('span', { class: 'pane-stat-label' }, label), h('strong', null, value));
  return h('section', { class: 'load-pane', 'aria-label': 'Load detail' },
    ctx.live.has(l.id) ? liveBadge() : null,
    h('h2', { class: 'pane-title' }, routeTitle(l)),
    h('p', { class: 'pane-times' }, timesLine(l)),
    h('div', { class: 'stat-boxes' },
      stat('Rate', l.rate != null ? money(l.rate) : '—'),
      fuel !== null ? [stat('Fuel (estimate)', `− ${money(fuel)}`), stat('After fuel', l.rate != null ? money(l.rate - fuel) : '—')] : null,
      stat('Miles', mi != null ? mi.toLocaleString('en-US') : '—')),
    fuelStatus(l, ctx),
    h('button', { type: 'button', class: 'fin-btn fin-primary', onclick: () => ctx.onShowRoute(l) }, 'Open route on the map'),
    extraLines(l));
}
