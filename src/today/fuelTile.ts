// Today's "Planned fuel" tile (the saved estimate for the whole load, empty miles included). It is built like the
// weather tile, same size and type: a picture, one big number, a bold line and a muted line. Tapping it opens Fuel now.
import type { FuelRecord } from '../loads/fuelRecord';
import { h } from '../ui/dom';

type Plan = Pick<FuelRecord, 'gallons' | 'mpg' | 'costUsd' | 'loadedMiles' | 'deadheadMiles'>;

export interface FuelTileText {
  /** The big number: the fuel cost, or the gallons without a price. */
  big: string;
  /** "133.8 gal · 6.5 mpg" (just the MPG when the gallons are the big number). */
  main: string;
  /** "Planned fuel · $0.62 a mile" (the miles are on the live card already). */
  sub: string;
}

/** Pure: the texts the tile shows. */
export function fuelTileText(r: Plan): FuelTileText {
  const miles = r.loadedMiles + r.deadheadMiles;
  const gal = `${r.gallons.toFixed(1)} gal`, mpg = `${r.mpg.toFixed(1)} mpg`;
  const sub = r.costUsd !== null && miles > 0 ? `Planned fuel · $${(r.costUsd / miles).toFixed(2)} a mile` : `Planned fuel · ${Math.round(miles).toLocaleString('en-US')} mi`;
  return r.costUsd === null
    ? { big: gal, main: mpg, sub }
    : { big: `$${Math.round(r.costUsd).toLocaleString('en-US')}`, main: `${gal} · ${mpg}`, sub };
}

export function fuelTile(r: Plan, open: () => void): HTMLElement {
  const t = fuelTileText(r);
  return h('div', { class: 'ns-tiles td-tile-row' },
    h('button', { type: 'button', class: 'td-wx td-fuel', 'data-fkey': 'planned-fuel', onclick: open },
      h('span', { class: 'td-wx-glyph', 'aria-hidden': 'true' }, '⛽'),
      h('span', { class: 'td-wx-temp' }, t.big),
      h('span', { class: 'td-wx-text' }, h('span', { class: 'td-wx-cond' }, t.main), h('span', { class: 'td-wx-wind' }, t.sub)),
      h('span', { class: 'td-wx-chev', 'aria-hidden': 'true' }, '›')));
}
