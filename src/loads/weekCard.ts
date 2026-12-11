// One week: caption, weekly gross, a totals line, and its loads. Open/closed state is kept by the page.
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { dollars, miles } from './format';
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
  const gross = dollars(w.grossUsd);
  const parts = [plural(w.loads.length, 'load', 'loads'), miles(w.miles)];
  // Gross and Net side by side, both big. Net is "—" while no load of the week has its fuel yet (never counted as $0 fuel).
  const net = w.netUsd;
  const figures = h('div', { class: 'week-figures' },
    h('p', { class: 'week-gross' }, h('strong', null, gross), h('span', null, 'Gross')),
    h('p', { class: 'week-net', 'data-tone': net === null ? undefined : net < 0 ? 'bad' : 'ok' }, h('strong', null, net === null ? '—' : dollars(net)), h('span', null, net === null && w.loads.length ? 'Net · fuel pending' : 'Net')));
  return h('section', { class: 'week-card', 'aria-labelledby': `${id}-cap` },
    h('div', { class: 'week-head' },
      h('div', { class: 'week-sum' },
        h('h2', { class: 'week-caption', id: `${id}-cap` }, [label.name, label.range].filter(Boolean).join(' · ')),
        w.key !== null ? figures : null,
        h('p', { class: 'week-line' }, parts.join(' · ')),
        w.noRate ? h('p', { class: 'week-warn' }, `${plural(w.noRate, 'load has', 'loads have')} no rate yet`) : null),
      toggle),
    body);
}
