// Today's "Planned fuel" tile (the saved estimate for the whole load, empty miles included): big numbers like the
// weather tile, two small tiles wide. Tapping it opens Fuel now with the load's route.
import type { FuelRecord } from '../loads/fuelRecord';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';

type Plan = Pick<FuelRecord, 'gallons' | 'mpg' | 'costUsd' | 'loadedMiles' | 'deadheadMiles'>;

export interface FuelTileText {
  gallons: string;
  mpg: string;
  cost: string | null;
  /** "$0.62 a mile · 870 mi", or the miles alone without a price. */
  foot: string;
}

/** Pure: the numbers the tile shows. */
export function fuelTileText(r: Plan): FuelTileText {
  const miles = r.loadedMiles + r.deadheadMiles;
  const perMile = r.costUsd !== null && miles > 0 ? `$${(r.costUsd / miles).toFixed(2)} a mile · ` : '';
  return {
    gallons: r.gallons.toFixed(1),
    mpg: r.mpg.toFixed(1),
    cost: r.costUsd === null ? null : `$${Math.round(r.costUsd).toLocaleString('en-US')}`,
    foot: `${perMile}${Math.round(miles).toLocaleString('en-US')} mi`,
  };
}

const stat = (value: string, unit: string, cls = ''): HTMLElement =>
  h('span', { class: `td-fuel-stat ${cls}`.trim() }, h('span', { class: 'td-fuel-v' }, value), ' ', h('span', { class: 'td-fuel-u' }, unit));

export function fuelTile(r: Plan, open: () => void): HTMLElement {
  const t = fuelTileText(r);
  return h('div', { class: 'ns-tiles td-tile-row' },
    h('button', { type: 'button', class: 'td-fuel', 'data-fkey': 'planned-fuel', onclick: open },
      h('span', { class: 'td-fuel-head' }, h('span', null, 'Planned fuel (all miles)'), icon('fuelPump', 20)),
      h('span', { class: 'td-fuel-stats' },
        stat(t.gallons, 'gal'), stat(t.mpg, 'mpg'), t.cost ? stat(t.cost, 'fuel', 'td-fuel-cost') : null),
      h('span', { class: 'td-fuel-foot' }, t.foot)));
}
