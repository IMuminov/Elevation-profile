// One week: caption, weekly gross, a totals line, and its loads. Open/closed state is kept by the page.
import { LOADS_UI } from '../config';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { Load } from './api';
import { miles, moneyCompact as money } from './format';
import { loadRow, type RowCtx } from './loadView';
import { weekLabel, type Week } from './weeks';

/** What the Fuel page changes about a week: its big number and totals line, and how each load reads. */
export interface WeekView {
  /** Prefix of the element ids (two pages hold week cards at once). */
  idPrefix: string;
  big(w: Week): { value: string; label: string };
  line(w: Week): string;
  row(l: Load): HTMLElement;
}

export interface WeekCtx extends RowCtx {
  today: string;
  /** Default: weekly gross and the loads' rows. */
  view?: WeekView;
  isOpen(key: string | null): boolean;
  onToggle(key: string | null, open: boolean): void;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function weekCard(w: Week, ctx: WeekCtx): HTMLElement {
  const label = weekLabel(w.key, ctx.today);
  const id = `${ctx.view?.idPrefix ?? 'week'}-${w.key ?? 'undated'}`;
  const open = ctx.isOpen(w.key);
  const body = h('div', { class: 'week-loads', id: `${id}-loads`, hidden: !open }, w.loads.map((l) => (ctx.view ? ctx.view.row(l) : loadRow(l, ctx))));
  const toggle = h('button', { type: 'button', class: 'fin-btn week-toggle', 'aria-expanded': String(open), 'aria-controls': body.id });
  const setToggle = (on: boolean) => {
    toggle.setAttribute('aria-expanded', String(on));
    toggle.setAttribute('aria-label', `${on ? 'Hide' : 'Show'} ${label.name} loads`);
    toggle.replaceChildren(icon(on ? 'chevronUp' : 'chevronDown', 22));
  };
  setToggle(open);
  toggle.addEventListener('click', () => {
    const now = toggle.getAttribute('aria-expanded') !== 'true';
    setToggle(now);
    body.hidden = !now;
    ctx.onToggle(w.key, now);
  });
  const big = ctx.view?.big(w) ?? { value: money(w.grossUsd), label: ' gross' };
  const parts = [plural(w.loads.length, 'load', 'loads'), miles(w.miles)];
  // fuel and what is left after it: a second line of figures, not more words on the first
  const money2 = !ctx.view && w.fuelUsd !== null
    ? h('p', { class: 'week-fuel' },
      h('span', null, `company ${LOADS_UI.companyCutPercent}% `, h('strong', null, money(Math.round(w.companyUsd)))),
      h('span', null, 'fuel est. ', h('strong', null, money(Math.round(w.fuelUsd)))),
      h('span', null, 'left ', h('strong', null, money(Math.round(w.afterFuelUsd ?? 0)))))
    : null;
  return h('section', { class: 'week-card', 'aria-labelledby': `${id}-cap` },
    h('div', { class: 'week-head' },
      h('div', { class: 'week-sum' },
        h('h2', { class: 'week-caption', id: `${id}-cap` }, [label.name, label.range].filter(Boolean).join(' · ')),
        w.key !== null ? h('p', { class: 'week-gross' }, h('strong', null, big.value), h('span', null, big.label)) : null,
        h('p', { class: 'week-line' }, ctx.view ? ctx.view.line(w) : parts.join(' · ')),
        money2,
        w.noRate && !ctx.view ? h('p', { class: 'week-warn' }, `${plural(w.noRate, 'load has', 'loads have')} no rate yet`) : null),
      toggle),
    body);
}
