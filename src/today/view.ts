// The Today page's parts as DOM: the live card, the week so far, what needs attention, and the logged-out / loading /
// failed states. Built only when what they show changes (src/today/slot.ts); the live numbers update in place.
import type { WeekMoney } from '../money/ledger';
import { tile } from '../finance-page/weekView';
import type { LoadsStatus } from '../loads/service';
import { usdWhole, waitingText } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { waitChip } from '../ui/waitChip';
import type { AttentionItem } from './attention';
import type { Counters } from './counters';
import type { LiveCardModel } from './liveCard';
import type { TodayView } from './state';

export interface LiveCardParts {
  el: HTMLElement;
  /** The progress bar's fill (only while the tracker follows the load). */
  meter: HTMLElement | null;
  line: HTMLElement;
}

/** What the live card's numbers are rebuilt on: everything else in it is updated in place. */
export const liveCardKey = (c: LiveCardModel | null, counters: boolean): string =>
  c ? [c.load.id, c.state, c.fraction !== null, counters, c.title].join('|') : 'none';

export function liveCardView(card: LiveCardModel, o: { counters: Counters | null; currency: () => HTMLElement; openLoad(): void; openRoute(): void }): LiveCardParts {
  const pct = card.fraction === null ? null : Math.round(card.fraction * 100);
  const badge = h('span', { class: card.state === 'live' ? 'load-live' : 'td-next' }, card.state === 'live' ? [h('span', { class: 'load-live-dot', 'aria-hidden': 'true' }), 'LIVE'] : 'NEXT');
  const meter = pct === null ? null : h('span', { style: { width: `${pct}%` } });
  const line = h('p', { class: 'td-line' }, card.line);
  const el = h('section', { class: 'td-card td-live', 'aria-label': card.state === 'live' ? 'Live load' : 'Next load' },
    o.counters ? h('div', { class: 'td-card-head' }, badge, o.currency()) : badge,
    h('h2', { class: 'td-load-title' }, card.title),
    meter ? h('div', { class: 'td-meter', role: 'progressbar', 'aria-label': 'Progress along the route', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, meter) : null,
    line,
    o.counters?.el ?? null,
    h('div', { class: 'td-actions' },
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary td-open', 'data-fkey': 'open-load', onclick: o.openLoad }, card.state === 'live' ? 'Open load' : 'See load'),
      h('button', { type: 'button', class: 'ns-btn td-route', 'data-fkey': 'open-route', onclick: o.openRoute }, 'Open route')));
  return { el, meter, line };
}

/** Sets the meter's width and its reported value (0…1). */
export function setMeter(meter: HTMLElement | null, fraction: number): void {
  if (!meter) return;
  const pct = Math.round(Math.min(Math.max(fraction, 0), 1) * 100);
  const w = `${pct}%`;
  if (meter.style.width !== w) meter.style.width = w;
  meter.parentElement?.setAttribute('aria-valuenow', String(pct));
}

export type WeekFigures = Pick<WeekMoney, 'netUsd' | 'grossUsd' | 'fuelBoughtUsd' | 'miles' | 'pendingFuel' | 'noRate'> | undefined;
export const weekKey = (wm: WeekFigures): string => JSON.stringify(wm ? [wm.netUsd, wm.grossUsd, wm.fuelBoughtUsd, Math.round(wm.miles), wm.pendingFuel, wm.noRate] : null);

export function weekView(wm: WeekFigures): HTMLElement {
  const waiting = wm ? waitingText(wm.pendingFuel, wm.noRate) : null;
  return h('section', { class: 'ns-group' },
    h('h2', { class: 'ns-group-title' }, 'This week so far'),
    h('div', { class: 'ns-tiles', role: 'group', 'aria-label': 'This week in figures' },
      tile('Net so far', wm?.netUsd == null ? '—' : usdWhole(wm.netUsd)),
      tile('Gross', usdWhole(wm?.grossUsd ?? 0)),
      tile('Fuel bought', wm ? usdWhole(wm.fuelBoughtUsd) : '—'),
      tile('Miles', Math.round(wm?.miles ?? 0).toLocaleString('en-US'))),
    waiting ? h('div', { class: 'td-wait' }, waitChip(waiting)) : null);
}

export const attentionKey = (items: readonly AttentionItem[]): string => items.map((it) => `${it.id}:${it.title}:${it.detail}`).join('|');

export function attentionView(items: readonly AttentionItem[], open: (it: AttentionItem) => void): HTMLElement {
  if (!items.length) return h('p', { class: 'ns-note td-clear' }, 'Nothing needs attention.');
  return rowGroup(items.map((it) => {
    const r = row({ title: it.title, subtitle: it.detail, icon: it.kind === 'statement' ? 'receipt' : 'clock', onClick: () => open(it) });
    r.dataset.fkey = `att:${it.id}`;
    return r;
  }), { heading: 'Needs attention' });
}

/** Logged out, loading, or a first read that failed. */
export function stateView(view: Exclude<TodayView, 'ready'>, st: Pick<LoadsStatus, 'text' | 'loginNote'>, a: { showMoney(): void; retry(): void }): HTMLElement {
  if (view === 'login') {
    return h('section', { class: 'ns-empty td-login', 'aria-label': 'Not logged in' },
      h('p', {}, 'Log in on the Money page to see your live load, this week and what needs attention.'),
      st.loginNote ? h('p', { class: 'ns-note' }, st.loginNote) : null,
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary', 'data-fkey': 'login', onclick: a.showMoney }, 'Log in on Money'));
  }
  if (view === 'error') {
    return h('section', { class: 'ns-empty td-error', role: 'alert' },
      h('p', {}, `Your loads could not be read. ${st.text}`.trim()),
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary', 'data-fkey': 'retry', onclick: a.retry }, 'Try again'));
  }
  return h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your loads' }, h('span'), h('span'), h('span'));
}
