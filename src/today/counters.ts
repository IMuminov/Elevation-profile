// The four live money tiles inside the Today live card (earned, fuel burned, kept so far, per hour). Built once; `set()`
// rewrites only their text, so redrawing 10×/s keeps focus and costs little.
import { usdCents } from '../money/summary';
import { h } from '../ui/dom';
import type { Earnings } from './earnings';

export interface Counters {
  el: HTMLElement;
  set(e: Earnings): void;
}

const perMileText = (n: number | null): string => (n === null ? '' : `${usdCents(n)}/mi`);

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
  const el = h('div', { class: 'td-counters' },
    h('div', { class: 'td-ct-grid', role: 'group', 'aria-label': 'This load so far' }, earned.el, fuel.el, kept.el, hour.el),
    note);
  const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };

  return {
    el,
    set(e) {
      put(earned.value, usdCents(e.earnedUsd));
      put(earned.sub, [e.perMile === null ? '' : `${perMileText(e.perMile)} net`, e.milesDone === null ? '' : `${Math.round(e.milesDone)} mi`].filter(Boolean).join(' · '));
      put(fuel.value, e.fuelUsd === null ? '—' : `−${usdCents(e.fuelUsd)}`);
      put(fuel.sub, e.fuelUsd === null ? 'no fuel estimate yet' : e.fuelPerMile === null ? '' : `≈ ${perMileText(e.fuelPerMile)}`);
      put(kept.value, e.keptUsd === null ? '—' : usdCents(e.keptUsd));
      put(kept.sub, 'earned − fuel');
      put(hour.value, e.perHour === null ? '—' : `${usdCents(e.perHour)}/h`);
      put(hour.sub, e.plannedPerHour === null ? 'since pickup' : `planned ${usdCents(e.plannedPerHour)}/h`);
      note.hidden = e.source !== 'clock';
    },
  };
}
