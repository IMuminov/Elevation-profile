// One week: caption, weekly gross, a totals line, and its loads. Open/closed state is kept by the page.
import { h } from '../ui/dom';
import type { Load } from './api';
import { miles, money } from './format';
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
  const toggle = h('button', { type: 'button', class: 'fin-btn week-toggle', 'aria-expanded': String(open), 'aria-controls': body.id },
    open ? 'Hide' : 'Show', h('span', { class: 'sr-only' }, ` ${label.name} loads`));
  toggle.addEventListener('click', () => {
    const now = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(now));
    toggle.firstChild!.textContent = now ? 'Hide' : 'Show';
    body.hidden = !now;
    ctx.onToggle(w.key, now);
  });
  const big = ctx.view?.big(w) ?? { value: money(w.grossUsd), label: ' weekly gross' };
  const parts = [plural(w.loads.length, 'load', 'loads'), miles(w.miles)];
  if (!ctx.view && w.fuelUsd !== null) parts.push(`fuel est. ${money(Math.round(w.fuelUsd))}`, `after fuel ${money(Math.round(w.afterFuelUsd ?? 0))}`);
  return h('section', { class: 'week-card', 'aria-labelledby': `${id}-cap` },
    h('div', { class: 'week-head' },
      h('div', { class: 'week-sum' },
        h('h2', { class: 'week-caption', id: `${id}-cap` }, [label.name, label.range].filter(Boolean).join(' · ')),
        w.key !== null ? h('p', { class: 'week-gross' }, h('strong', null, big.value), h('span', null, big.label)) : null,
        h('p', { class: 'week-line' }, ctx.view ? ctx.view.line(w) : parts.join(' · ')),
        w.noRate && !ctx.view ? h('p', { class: 'week-warn' }, `${plural(w.noRate, 'load has', 'loads have')} no rate yet`) : null),
      toggle),
    body);
}
