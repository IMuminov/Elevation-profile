// The Fuel page's "Fuel-ups" view: real fill-ups from receipts, newest first, with the discount saved.
import { h } from '../ui/dom';
import { discountedCostCents, retailCostCents, savingsCents, sortFuelUps, totalFuelUps, type FuelUp } from './fuelUps';

const usd = (cents: number): string => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const price = (x: number): string => `$${x.toFixed(3)}`;
const gal = (x: number): string => x.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const day = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

function row(f: FuelUp): HTMLElement {
  return h('article', { class: 'fp-card fp-up', 'aria-label': `Fuel-up ${day(f.date)}` },
    h('h3', { class: 'fp-card-title' }, day(f.date)),
    h('p', { class: 'fp-up-loc' }, f.location),
    h('dl', { class: 'fp-up-grid' },
      h('div', null, h('dt', null, 'Gallons'), h('dd', null, gal(f.gallons))),
      h('div', null, h('dt', null, 'Retail'), h('dd', null, `${price(f.retailPerGal)}/gal`)),
      h('div', null, h('dt', null, 'Discounted'), h('dd', null, `${price(f.discountedPerGal)}/gal`)),
      h('div', null, h('dt', null, 'Paid'), h('dd', null, usd(discountedCostCents(f)))),
      h('div', null, h('dt', null, 'Saved'), h('dd', { class: 'fp-up-save' }, `${usd(savingsCents(f))} vs ${usd(retailCostCents(f))}`))));
}

/** The view's content. */
export function renderFuelUps(list: readonly FuelUp[]): HTMLElement {
  if (!list.length) return h('section', { class: 'fp-card fp-empty', 'aria-label': 'Fuel-ups' }, h('p', null, 'No fuel-ups yet.'));
  const t = totalFuelUps(list);
  return h('div', { class: 'fp-ups-list' },
    h('section', { class: 'fp-card', 'aria-label': 'Fuel-ups total' },
      h('h2', { class: 'fp-card-title' }, 'Fuel-ups'),
      h('p', { class: 'fp-up-total' }, `${t.fills} fill${t.fills === 1 ? '' : 's'} · ${gal(t.gallons)} gal · ${usd(t.discountedCents)} paid · ${usd(t.savingsCents)} saved`)),
    sortFuelUps(list).map(row));
}
