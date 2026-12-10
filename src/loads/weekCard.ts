// One week: caption, weekly gross, a totals line, and its loads. Open/closed state is kept by the page.
import { h } from '../ui/dom';
import { miles, money } from './format';
import { loadRow, type RowCtx } from './loadView';
import { weekLabel, type Week } from './weeks';

export interface WeekCtx extends RowCtx {
  today: string;
  isOpen(key: string | null): boolean;
  onToggle(key: string | null, open: boolean): void;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function weekCard(w: Week, ctx: WeekCtx): HTMLElement {
  const label = weekLabel(w.key, ctx.today);
  const id = `week-${w.key ?? 'undated'}`;
  const open = ctx.isOpen(w.key);
  const body = h('div', { class: 'week-loads', id: `${id}-loads`, hidden: !open }, w.loads.map((l) => loadRow(l, ctx)));
  const toggle = h('button', { type: 'button', class: 'fin-btn week-toggle', 'aria-expanded': String(open), 'aria-controls': body.id },
    open ? 'Hide' : 'Show', h('span', { class: 'sr-only' }, ` ${label.name} loads`));
  toggle.addEventListener('click', () => {
    const now = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(now));
    toggle.firstChild!.textContent = now ? 'Hide' : 'Show';
    body.hidden = !now;
    ctx.onToggle(w.key, now);
  });
  const parts = [plural(w.loads.length, 'load', 'loads'), miles(w.miles)];
  if (w.fuelUsd !== null) parts.push(`fuel est. ${money(Math.round(w.fuelUsd))}`, `after fuel ${money(Math.round(w.afterFuelUsd ?? 0))}`);
  return h('section', { class: 'week-card', 'aria-labelledby': `${id}-cap` },
    h('div', { class: 'week-head' },
      h('div', { class: 'week-sum' },
        h('h2', { class: 'week-caption', id: `${id}-cap` }, [label.name, label.range].filter(Boolean).join(' · ')),
        w.key !== null ? h('p', { class: 'week-gross' }, h('strong', null, money(w.grossUsd)), h('span', null, ' weekly gross')) : null,
        h('p', { class: 'week-line' }, parts.join(' · ')),
        w.noRate ? h('p', { class: 'week-warn' }, `${plural(w.noRate, 'load has', 'loads have')} no rate yet`) : null),
      toggle),
    body);
}
