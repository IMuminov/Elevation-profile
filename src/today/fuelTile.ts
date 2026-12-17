// Today's "Planned fuel" tile (the saved estimate for the whole load, empty miles included). It is built like the
// weather tile, same size and type: a picture, one big number, a bold line and a muted line. Tapping it opens Fuel now.
import type { FuelRecord } from '../loads/fuelRecord';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { fitText } from '../ui/fitText';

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
 * The dark Planned fuel card (design "Calm with a terrain line", owner 2026-12-17): "Planned fuel" in amber, the cost
 * big, the gallons and MPG, an amber bar that fills as the plan's fuel is burned (`setBurn`, 1×/s from the live
 * counters), then "54.4 gal burned" and the cost a mile.
 */
export function fuelTile(r: Plan, open: () => void): { el: HTMLElement; setBurn(fraction: number | null): void } {
  const t = fuelTileText(r);
  const fill = h('span', { class: 'td-burn-fill' });
  const rest = t.sub.replace(/^Planned fuel · /, '');
  const burnedLine = h('span', { class: 'td-burn-text' });
  // the cost as big as the weather's temperature, smaller when it is longer ("$1,234"), so it always fits the card
  const big = h('span', { class: 'td-wx-temp' }, t.big);
  const bigRow = h('span', { class: 'td-wx-big' }, big);
  fitText(big, 46, 24, bigRow);
  const main = h('span', { class: 'td-wx-cond' }, t.main);
  fitText(main, 15, 11);
  const el = h('button', { type: 'button', class: 'td-wx td-fuel', 'data-fkey': 'planned-fuel', onclick: open },
    h('span', { class: 'td-wx-head' }, h('span', { class: 'td-fuel-cap' }, 'Planned fuel'), icon('chevronRight', 12)),
    bigRow,
    main,
    h('span', { class: 'td-burn', 'aria-hidden': 'true' }, fill),
    h('span', { class: 'td-wx-wind' }, burnedLine, h('span', { class: 'td-wx-gust' }, rest)));
  let shown: number | null | undefined;
  const setBurn = (fraction: number | null): void => {
    const f = fraction === null ? null : Math.round(Math.min(Math.max(fraction, 0), 1) * 1000) / 1000;
    if (f === shown) return;
    shown = f;
    fill.style.width = `${(f ?? 0) * 100}%`;
    const burned = burnText(r, f);
    // "54.4 gal" in amber, "burned" after it
    burnedLine.replaceChildren(...(burned ? [h('b', null, burned.replace(/ burned$/, '')), ' burned', h('span', { class: 'sr-only' }, ' · ')] : []));
  };
  setBurn(null);
  return { el, setBurn };
}
