// One load as a row of Money → Week: tap to expand in place. It reads the money first (rate, fuel, after fuel, miles), then the two stops, the route button, and everything else under
// "Details" (load #, broker, full addresses, the message's extras, the fuel arithmetic, the original text).
import { defaultCosts } from '../money/costs';
import { ledgerInputs, loadMoney, type LedgerInputs, type LoadMoney } from '../money/ledger';
import { LOADS_UI } from '../config';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { Load, Stop } from './api';
import { loadLines, dollars as money, ratePerMile, routeTitle, savedLabel, stopDayTime, timesLine } from './format';
import { barMiles, placeName, placeOf } from './summary';
import type { FuelRecord } from './fuelRecord';
import type { FuelState } from './fuelJob';
import { fuelNote, fuelStatus } from './fuelView';
import type { FuelLookup } from './weeks';

export interface RowCtx {
  fuel: FuelLookup;
  /** The money rules' inputs (typed costs, measured fuel). Default: the saved estimates with no typed costs. */
  ledger?: LedgerInputs;
  /** The saved estimates (for the note under the figures). */
  fuelRecords: ReadonlyMap<string, FuelRecord>;
  fuelState(id: string): FuelState;
  onFuelAction(load: Load, action: 'retry' | 'recalculate'): void;
  live: ReadonlySet<string>;
  expandedId: string | null;
  onTap(load: Load): void;
  onShowRoute(load: Load): void;
  /** Opens the load's receipt (gross to net, step by step); the button is left out without it. */
  onReceipt?(load: Load, opener: HTMLElement): void;
}

export const liveBadge = (): HTMLElement => h('span', { class: 'load-live' }, h('span', { class: 'load-live-dot', 'aria-hidden': 'true' }), 'LIVE');

/** The load's money from the ledger: the same net Money and Trips show. */
export const moneyOf = (l: Load, ctx: Pick<RowCtx, 'fuel' | 'ledger'>): LoadMoney => loadMoney(l, ctx.ledger ?? ledgerInputs(ctx.fuel, defaultCosts()));

const FUEL_LABEL: Record<NonNullable<LoadMoney['fuelSource']>, string> = { statement: 'Fuel (billed)', measured: 'Fuel (measured)', modelled: 'Fuel (modelled)', estimated: 'Fuel (estimate)' };

/** `net $1,487`, `net −$212` (the sign is never left to the colour) or `net —` while the fuel is pending. */
export function netText(net: number | null): string {
  return net === null ? 'net —' : `net ${money(net)}`;
}

/**
 * Gross · Net first, then what comes off (Company · Fuel · DEF · Tolls) and the miles, as small tiles. Net is "—" until
 * the load has a fuel figure; the $/mile the row used to show lives under Gross.
 */
function statBoxes(l: Load, ctx: RowCtx): HTMLElement {
  const m = moneyOf(l, ctx);
  const cut = ctx.ledger?.cutPercent ?? LOADS_UI.companyCutPercent;
  const mi = barMiles(l);
  const stat = (label: string, value: string, cls = '', sub = '') =>
    h('div', { class: `stat-box ${cls}` }, h('span', { class: 'pane-stat-label' }, label), h('strong', null, value), sub ? h('small', null, sub) : null);
  return h('div', { class: 'stat-boxes' },
    stat('Gross', l.rate != null ? money(l.rate) : '—', '', ratePerMile(l)),
    m.fuelUsd !== null && m.cutUsd !== null ? stat('Net', m.netUsd !== null ? money(m.netUsd) : '—', 'is-after') : stat('Net', '—', 'is-after', l.rate != null ? 'fuel pending' : ''),
    m.fuelUsd !== null && m.cutUsd !== null ? stat(m.settlementId ? 'Company (as paid)' : `Company ${cut}%`, `− ${money(m.cutUsd)}`, 'is-fuel') : null,
    m.fuelUsd !== null ? [
      stat(FUEL_LABEL[m.fuelSource ?? 'estimated'], `− ${money(m.fuelUsd)}`, 'is-fuel'),
      m.defUsd ? stat('DEF', `− ${money(m.defUsd)}`, 'is-fuel') : null,
      m.tollsUsd ? stat('Tolls', `− ${money(m.tollsUsd)}`, 'is-fuel') : null,
    ] : null,
    stat('Miles', mi != null ? mi.toLocaleString('en-US') : '—'));
}

/** Pickup and delivery as a two-point timeline: day and time, then the city. */
function stopsList(l: Load): HTMLElement {
  const item = (kind: 'pickup' | 'delivery', s: Stop | null) =>
    h('li', { class: `load-stop is-${kind}` },
      h('span', { class: 'load-stop-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'load-stop-kind' }, kind === 'pickup' ? 'Pickup' : 'Delivery'),
      h('span', { class: 'load-stop-when' }, stopDayTime(s, kind === 'pickup' ? 'start' : 'end') || '—'),
      h('span', { class: 'load-stop-place' }, placeName(placeOf(s))));
  return h('ol', { class: 'load-stops', 'aria-label': 'Stops' }, item('pickup', l.pickup), item('delivery', l.delivery));
}

/** Everything that is not needed at a glance. */
function details(l: Load, ctx: RowCtx): HTMLElement {
  const rec = ctx.fuelRecords.get(l.id) ?? null;
  const ref = [l.loadNo ? `Load ${l.loadNo}` : '', l.broker ?? ''].filter(Boolean).join(' · ');
  return h('details', { class: 'load-more' },
    h('summary', null, h('span', null, 'Details'), icon('chevronDown', 18)),
    h('div', { class: 'load-more-body' },
      ref ? h('p', { class: 'load-ref' }, ref) : null,
      ...loadLines(l).map((t) => h('p', null, t)),
      rec && rec.costUsd !== null ? h('p', { class: 'fuel-note fin-hint' }, fuelNote(rec)) : null,
      h('p', { class: 'fin-hint' }, `Saved ${savedLabel(l.addedAt ?? l.updatedAt)}`),
      l.text ? h('details', { class: 'load-msg' }, h('summary', null, 'Original message'), h('pre', null, l.text)) : null));
}

/** The figures, stops, route and receipt buttons and details of one load (under its row). */
function loadBody(l: Load, ctx: RowCtx): (HTMLElement | null)[] {
  const status = fuelStatus(l, ctx);
  const receipt: HTMLElement | null = ctx.onReceipt
    ? h('button', { type: 'button', class: 'fin-btn load-receipt-btn', onclick: () => ctx.onReceipt?.(l, receipt!) }, icon('receipt', 18), 'Receipt')
    : null;
  return [
    statBoxes(l, ctx),
    status && !status.classList.contains('fuel-note') ? status : null,
    stopsList(l),
    h('div', { class: 'load-actions' },
      h('button', { type: 'button', class: 'fin-btn fin-primary load-route-btn', onclick: () => ctx.onShowRoute(l) }, icon('foldedMap', 18), 'Show route on map'),
      receipt),
    details(l, ctx),
  ];
}

export function loadRow(l: Load, ctx: RowCtx): HTMLElement {
  const live = ctx.live.has(l.id);
  const title = `${live ? 'Live. ' : ''}${routeTitle(l).replace('→', 'to')}`;
  const open = ctx.expandedId === l.id;
  const detail = h('div', { class: 'load-detail', id: `load-${l.id}`, hidden: !open }, loadBody(l, ctx));
  const net = l.rate != null ? moneyOf(l, ctx).netUsd : null;
  const bar = h('button', {
    type: 'button', class: 'load-bar', 'aria-expanded': String(open), 'aria-controls': detail.id, 'data-load': l.id, onclick: () => ctx.onTap(l),
  },
    h('span', { class: 'load-main' },
      live ? liveBadge() : null,
      h('span', { class: 'load-route' }, routeTitle(l)),
      h('span', { class: 'load-times' }, timesLine(l))),
    h('span', { class: 'load-side' },
      l.rate != null ? h('strong', { class: 'load-rate' }, money(l.rate)) : h('span', { class: 'load-rate load-norate' }, 'No rate'),
      l.rate != null ? h('span', { class: 'load-net', 'data-tone': net === null ? undefined : net < 0 ? 'bad' : 'ok' }, netText(net)) : null));
  return h('article', { class: 'load-item', 'aria-label': title }, bar, detail);
}
