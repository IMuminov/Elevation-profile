// How a load's fuel estimate reads: the saved note and the status lines (a load row; the Weeks trip screen's Fuel).
import { h } from '../ui/dom';
import type { Load } from './api';
import type { FuelRecord } from './fuelRecord';
import { basisText } from '../fuel/dieselPrice';
import type { FuelState } from './fuelJob';
import type { RowCtx } from './loadView';

export interface FuelCtx {
  fuel: ReadonlyMap<string, FuelRecord>;
  fuelState(id: string): FuelState;
  onFuelAction(load: Load, action: 'retry' | 'recalculate'): void;
}

const savedDay = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** "535 mi ÷ 6.9 mpg × $3.92/gal (average of 2 fill-ups Dec 3–Dec 9, in the 7 days before delivery). Gallons calculated once on Dec 9 and saved." */
export function fuelNote(r: FuelRecord): string {
  const mi = Math.round(r.loadedMiles + r.deadheadMiles).toLocaleString('en-US');
  const price = r.pricePerGal !== null ? ` × $${r.pricePerGal.toFixed(2)}/gal${r.priceBasis ? ` (${basisText(r.priceBasis)})` : ''}` : '';
  const when = savedDay(r.calculatedAt);
  return `${mi} mi ÷ ${r.mpg.toFixed(1)} mpg${price}. Gallons calculated once${when ? ` on ${when}` : ''} and saved.${r.approximate ? ' Approximate: some stops were placed by ZIP code or the terrain data was limited.' : ''}`;
}

/** The status line under a load's money rows: calculating, failed, stale, or the note of the saved estimate. */
export function fuelStatus(l: Load, ctx: Pick<RowCtx, 'fuelRecords' | 'fuelState' | 'onFuelAction'>): HTMLElement | null {
  const r = ctx.fuelRecords.get(l.id) ?? null;
  const state = ctx.fuelState(l.id);
  const action = (text: string, kind: 'retry' | 'recalculate') =>
    h('button', { type: 'button', class: 'fin-btn fuel-action', onclick: () => ctx.onFuelAction(l, kind) }, text);
  if (state === 'failed') return h('p', { class: 'fuel-status is-failed', role: 'status' }, 'Fuel estimate failed — ', action('Retry', 'retry'));
  if (state === 'stale') return h('p', { class: 'fuel-status is-stale' }, 'Addresses changed — ', action('Recalculate', 'recalculate'));
  if (state === 'queued' || state === 'running') return h('p', { class: 'fuel-status', role: 'status' }, 'Calculating fuel…');
  if (!r) return null;
  if (r.costUsd === null) return h('p', { class: 'fuel-status fin-hint' }, 'No diesel fill-ups yet: log one with the bot\'s Fill up button to see the cost.');
  return h('p', { class: 'fuel-note fin-hint' }, fuelNote(r));
}
