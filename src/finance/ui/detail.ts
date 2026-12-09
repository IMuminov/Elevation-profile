import type { Store } from '../../state/store';
import type { TruckApp } from '../../truck/ui/mount';
import { h } from '../../ui/dom';
import { financeApi } from '../api';
import { createRefresher } from '../refresh';
import { clock, miles, shortDate, usd } from '../format';
import type { Entry, LoadDetail } from '../types';
import { openExpenseDialog } from './expenseDialog';
import { createFuelPanel } from './fuelPanel';
import { empty, entryRow, money, retryBar } from './parts';
import { FINANCE } from '../../config';

export interface DetailDeps {
  store: Store;
  getTruck(): Promise<TruckApp>;
  loadId: string;
  today: string;
  /** Bot data: no expenses or fuel estimates can be saved yet. */
  readOnly?: boolean;
  back(): void;
  /** Jump to the week that holds this load. */
  openWeek(anchor: string): void;
  changed(): void;
}

const FUEL_NOTE: Record<string, string> = {
  route: 'Fuel comes from the route estimate (speed and grade).',
  mileage: 'Fuel is a mileage estimate (miles ÷ MPG). Run Estimate fuel to replace it.',
  actual: 'Fuel is an actual purchase.',
};

export function createDetail(deps: DetailDeps): { el: HTMLElement; stop(): void } {
  const el = h('div', { class: 'fin-detail' });
  let fuelPanelFor = -1;
  const r = createRefresher<LoadDetail>({ load: (signal) => financeApi.loadDetail(deps.loadId, signal), pollMs: FINANCE.pollMs, minGapMs: FINANCE.minGapMs });
  const status = h('span', { class: 'fin-refresh' });

  function render(): void {
    const s = r.get();
    status.textContent = s.at ? `Updated ${clock(new Date(s.at))}` : s.loading ? 'Loading…' : '';
    const d = s.data;
    const children: (HTMLElement | null)[] = [
      h('div', { class: 'fin-bar' },
        h('button', { type: 'button', class: 'fin-btn', onclick: deps.back }, '← Back'), status,
        h('button', { type: 'button', class: 'fin-btn', onclick: () => void r.refresh(true) }, 'Refresh')),
      s.error ? retryBar(s.data ? `Showing the last update. ${s.error}` : s.error, () => void r.refresh(true)) : null,
    ];
    if (!d) { if (!s.error) children.push(empty('Loading load…')); el.replaceChildren(...children.filter((x): x is HTMLElement => x !== null)); return; }
    const l = d.load, sum = d.summary;
    const counted = d.entries.filter((e) => e.counted);
    const estimates = counted.filter((e) => e.status === 'estimated' && !e.derived);
    children.push(
      h('h2', null, `Load ${l.load_ref ?? '—'}`, l.broker ? h('small', null, ` · ${l.broker}`) : null),
      h('p', { class: 'fin-hint' }, `${l.pu_zip ?? '?'} → ${l.del_zip ?? '?'} · ${l.delivery_date ? `delivers ${shortDate(l.delivery_date)}` : 'no delivery date'}`),
      h('div', { class: 'fin-cards' },
        card('Rate', money(l.rate_cents, 'Rate pending')),
        card('Miles', h('span', { class: 'fin-money' }, miles(l.miles)), l.deadhead_miles ? `${miles(l.loaded_miles)} loaded + ${miles(l.deadhead_miles)} deadhead` : l.miles_source ? `source: ${l.miles_source}` : undefined),
        card('Costs', money(sum.costs_cents)),
        card('Net contribution', h('span', { class: 'fin-money' }, usd(sum.net_cents)), l.rate_cents == null ? 'Rate pending, so revenue is not counted yet' : undefined)),
      sum.fuel_basis ? h('p', { class: 'fin-hint' }, FUEL_NOTE[sum.fuel_basis]) : null,
      h('div', { class: 'fin-actions' },
        deps.readOnly ? null : h('button', { type: 'button', class: 'fin-btn fin-primary', onclick: () => void addExpense(d, estimates) }, 'Add expense to this load'),
        h('button', { type: 'button', class: 'fin-btn', onclick: () => deps.openWeek(l.week.start_date ?? deps.today) }, `Open week${l.week.start_date ? ` of ${shortDate(l.week.start_date)}` : ''}`)),
      h('h3', null, 'Money on this load'),
      d.entries.length ? h('div', { class: 'fin-list' }, d.entries.map((e) => entryRow(e, e.source === 'manual' && e.revision ? () => void editEntry(d, e, estimates) : undefined))) : empty('No entries yet.'),
    );
    if (fuelPanelFor !== l.revision) { // keep the panel (and what was typed) across polls; rebuild only when the load itself changed
      fuelPanelFor = l.revision;
      panel = createFuelPanel({ store: deps.store, getTruck: deps.getTruck, load: l, today: deps.today, onSaved: () => { void r.refresh(true); deps.changed(); } });
    }
    children.push(deps.readOnly ? h('p', { class: 'fin-hint' }, 'Fuel estimates and expenses can be saved once the bot moves to the new ledger (D1). Until then this page shows what the bot stores.') : panel);
    if (d.fuel_estimates.length) {
      children.push(h('h3', null, 'Saved fuel estimates'), h('div', { class: 'fin-list' }, d.fuel_estimates.map((f) =>
        h('div', { class: 'fin-row' }, h('span', { class: 'fin-row-main' },
          h('span', { class: 'fin-row-title' }, `${f.gallons.toFixed(1)} gal · ${f.cost_cents == null ? 'cost pending' : usd(f.cost_cents)}`),
          h('span', { class: 'fin-row-sub' }, `${f.created_at.slice(0, 10)} · ${f.model_version} · ${f.price_source ?? 'no price'} · terrain ${f.terrain_quality ?? '?'}${f.approximate ? ' · approximate' : ''}`))))));
    }
    children.push(h('h3', null, 'Change history'), d.history.length
      ? h('ul', { class: 'fin-history' }, d.history.map((x) => h('li', null, `${x.at.slice(0, 16).replace('T', ' ')} · ${x.entity} ${x.action.replace('_', ' ')} · ${x.actor}`)))
      : empty(deps.readOnly ? 'The bot does not keep a change history.' : 'No changes recorded.'));
    el.replaceChildren(...children.filter((x): x is HTMLElement => x !== null));
  }
  let panel: HTMLElement = h('div');

  async function addExpense(d: LoadDetail, est: Entry[]): Promise<void> {
    if (await openExpenseDialog({ loadId: d.load.id, loadLabel: d.load.load_ref, weekId: d.load.week_id, estimates: est, defaultDate: d.load.delivery_date ?? deps.today })) { void r.refresh(true); deps.changed(); }
  }
  async function editEntry(d: LoadDetail, e: Entry, est: Entry[]): Promise<void> {
    if (await openExpenseDialog({ loadId: d.load.id, loadLabel: d.load.load_ref, weekId: d.load.week_id, estimates: est, edit: e, defaultDate: e.posting_date })) { void r.refresh(true); deps.changed(); }
  }

  r.subscribe(render);
  render();
  r.start();
  return { el, stop: () => r.stop() };
}

const card = (label: string, value: HTMLElement, sub?: string): HTMLElement =>
  h('div', { class: 'fin-card' }, h('span', { class: 'fin-card-label' }, label), value, sub ? h('span', { class: 'fin-row-sub' }, sub) : null);
