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

/** Pure: what the burn line says when `fraction` (0…1) of the load is driven: "54.4 gal burned", else the plan's $/mi. */
export function burnText(r: Pick<Plan, 'gallons'>, fraction: number | null): string | null {
  if (fraction === null) return null;
  return `${(r.gallons * Math.min(Math.max(fraction, 0), 1)).toFixed(1)} gal burned`;
}

/**
 * The dark Planned fuel card (design "Calm with a terrain line", owner 2026-12-17): the cost big, the gallons and MPG,
 * and an amber bar that burns down as the load is driven (`setBurn`, 1×/s from the live counters).
 */
export function fuelTile(r: Plan, open: () => void): { el: HTMLElement; setBurn(fraction: number | null): void } {
  const t = fuelTileText(r);
  const fill = h('span', { class: 'td-burn-fill' });
  const left = h('span', { class: 'td-burn' }, fill);
  const rest = t.sub.replace(/^Planned fuel · /, '');
  const sub = h('span', { class: 'td-wx-wind' }, rest);
  const el = h('button', { type: 'button', class: 'td-wx td-fuel', 'data-fkey': 'planned-fuel', onclick: open },
      h('span', { class: 'td-wx-glyph', 'aria-hidden': 'true' }, '⛽'),
      h('span', { class: 'td-wx-temp' }, t.big),
      h('span', { class: 'td-wx-text' }, h('span', { class: 'td-wx-cap' }, 'Planned fuel'), h('span', { class: 'td-wx-cond' }, t.main), left, sub),
      h('span', { class: 'td-wx-chev', 'aria-hidden': 'true' }, '›'));
  let shown: number | null | undefined;
  const setBurn = (fraction: number | null): void => {
    const f = fraction === null ? null : Math.round(Math.min(Math.max(fraction, 0), 1) * 1000) / 1000;
    if (f === shown) return;
    shown = f;
    // the bar is the fuel of the plan still in the tank: full at pickup, empty at delivery
    fill.style.width = `${f === null ? 100 : (1 - f) * 100}%`;
    left.dataset.live = f === null ? 'no' : 'yes';
    const burned = burnText(r, f);
    sub.textContent = burned ? `${burned} · ${rest}` : rest;
  };
  setBurn(null);
  return { el, setBurn };
}
