// The four live money tiles inside the Today live card (earned, fuel burned, kept so far, per hour). Built once; `set()`
// rewrites only their text, so redrawing 10×/s keeps focus and costs little.
import { uzsThousands, type FxRate } from '../money/fx';
import { usdCents } from '../money/summary';
import { h } from '../ui/dom';
import type { Earnings } from './earnings';

/** US dollars, or Uzbek so'm (UZS) at the given rate. */
export type Currency = { kind: 'usd' } | { kind: 'uzs'; rate: FxRate };

export interface Counters {
  el: HTMLElement;
  set(e: Earnings, cur: Currency): void;
}

/** One amount in the chosen currency: dollars with cents, UZS in thousands (`11,329K UZS`). */
export const moneyIn = (usd: number, cur: Currency): string => (cur.kind === 'usd' ? usdCents(usd) : uzsThousands(usd * cur.rate.uzsPerUsd));

/** `1 $ = 12,172.12 UZS · Central Bank of Uzbekistan, 12.12.2026`. */
export function rateLine(r: FxRate): string {
  const [y, m, d] = r.date.split('-');
  const n = r.uzsPerUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `1 $ = ${n} UZS · ${r.source === 'CBU' ? 'Central Bank of Uzbekistan' : 'open.er-api.com'}, ${d}.${m}.${y}`;
}

function counterTile(label: string, cls: string): { el: HTMLElement; value: HTMLElement; sub: HTMLElement } {
  const value = h('span', { class: `td-ct-v ${cls}` }, '—');
  const sub = h('span', { class: 'td-ct-s' });
  return { el: h('div', { class: 'td-ct' }, h('span', { class: 'td-ct-l' }, label), value, sub), value, sub };
}

export function createCounters(): Counters {
  const earned = counterTile('Earned', 'td-ct-up');
  const fuel = counterTile('Fuel burned', 'td-ct-down');
  const kept = counterTile('Kept so far', '');
  const hour = counterTile('Per hour', '');
  const note = h('p', { class: 'td-ct-note', hidden: true }, 'Live tracking is off · still counting by the clock from pickup to delivery');
  const fx = h('p', { class: 'td-ct-fx', hidden: true });
  const el = h('div', { class: 'td-counters' },
    h('div', { class: 'td-ct-grid', role: 'group', 'aria-label': 'This load so far' }, earned.el, fuel.el, kept.el, hour.el),
    note, fx);
  const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };

  return {
    el,
    set(e, cur) {
      const $ = (usd: number): string => moneyIn(usd, cur);
      const perMile = (n: number | null): string => (n === null ? '' : `${$(n)}/mi`);
      put(earned.value, $(e.earnedUsd));
      put(earned.sub, [e.perMile === null ? '' : `${perMile(e.perMile)} net`, e.milesDone === null ? '' : `${Math.round(e.milesDone)} mi`].filter(Boolean).join(' · '));
      put(fuel.value, e.fuelUsd === null ? '—' : `−${$(e.fuelUsd)}`);
      put(fuel.sub, e.fuelUsd === null ? 'no fuel estimate yet' : e.fuelPerMile === null ? '' : `≈ ${perMile(e.fuelPerMile)}`);
      put(kept.value, e.keptUsd === null ? '—' : $(e.keptUsd));
      put(kept.sub, 'earned − fuel');
      put(hour.value, e.perHour === null ? '—' : `${$(e.perHour)}/h`);
      put(hour.sub, e.plannedPerHour === null ? 'since pickup' : `planned ${$(e.plannedPerHour)}/h`);
      note.hidden = e.source !== 'clock';
      fx.hidden = cur.kind !== 'uzs';
      if (cur.kind === 'uzs') put(fx, rateLine(cur.rate));
    },
  };
}
