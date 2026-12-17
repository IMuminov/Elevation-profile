// The Today page's parts as DOM: the top (the live load), the week so far, what needs attention, and the logged-out / loading /
// failed states. Built only when what they show changes (src/today/slot.ts); the live numbers update in place.
import type { Week } from '../work/types';
import type { LoadsStatus } from '../loads/service';
import { usdCents, usdWhole, waitingText } from '../money/summary';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row } from '../ui/listRow';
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
  c ? [c.load?.id ?? '', c.state, c.fraction !== null, counters, c.title, c.sub].join('|') : 'none';

const CARD_LABEL: Record<LiveCardModel['state'], string> = { live: 'Live load', between: 'Between loads', next: 'Next load' };

/**
 * The top of Today (design "Calm with a terrain line", owner 2026-12-17): no card, just the page. The live dot and the
 * load's name (the button to its route) with "Open load"; then, while the load counts, the arrival big; then the route's
 * own elevation with the truck on it (the plain bar when there is no profile) and the miles.
 */
export function liveCardView(card: LiveCardModel, o: { counters: Counters | null; terrain: HTMLElement | null; openLoad(): void; openRoute(): void }): LiveCardParts {
  const pct = card.fraction === null ? null : Math.round(card.fraction * 100);
  // live: a red flashing dot, no word (owner, 2026-12-17)
  const badge = card.state === 'live'
    ? h('span', { class: 'td-live-dot', role: 'img', 'aria-label': 'Live' })
    : h('span', { class: 'td-next' }, card.state === 'between' ? 'BETWEEN LOADS' : 'NEXT');
  const meter = pct === null ? null : h('span', { style: { width: `${pct}%` } });
  const line = h('p', { class: 'td-line' }, card.line);
  const label = card.state === 'live' ? 'Open load' : card.state === 'between' ? 'See the next load' : 'See load';
  const title = card.load
    ? h('h2', { class: 'td-load-title' }, h('button', { type: 'button', class: 'td-title-btn', 'data-fkey': 'open-route', 'aria-label': `${card.title}: open the route`, onclick: o.openRoute },
      h('span', null, card.title), icon('route', 18)))
    : h('h2', { class: 'td-load-title' }, card.title);
  const el = h('section', { class: 'td-hero', 'aria-label': CARD_LABEL[card.state] },
    h('div', { class: 'td-card-head' }, badge, title,
      card.load ? h('button', { type: 'button', class: 'td-open', 'data-fkey': 'open-load', onclick: o.openLoad }, label, h('span', { class: 'td-open-chev', 'aria-hidden': 'true' }, '›')) : null),
    o.counters?.eta ?? null,
    card.sub ? h('p', { class: 'td-sub' }, card.sub) : null,
    pct !== null ? o.terrain : null,
    meter ? h('div', { class: 'td-meter', role: 'progressbar', 'aria-label': 'Progress along the route', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, meter) : null,
    line);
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

/** "This week so far" (§6.5): net, per hour over 168 h, trips and loaded miles, from the work model's week. */
export const weekKey = (w: Week | undefined): string =>
  JSON.stringify(w ? [w.money.netUsd, w.money.grossUsd, w.rates.netPerHour168, w.trips.length, Math.round(w.miles.loaded), w.money.pendingFuel, w.money.noRate] : null);

/** The week in one quiet line under the load's figures: "Week  $2,180 net · $12.98/h · 3 trips · 1,932 mi". */
export function weekView(w: Week | undefined): HTMLElement {
  const wm = w?.money;
  const waiting = wm ? waitingText(wm.pendingFuel, wm.noRate) : null;
  const perHour = w?.rates.netPerHour168 ?? null;
  const part = (text: string, title: string): HTMLElement => h('span', { class: 'td-wk-v', title }, text);
  return h('section', { class: 'td-week', 'aria-label': 'This week so far' },
    h('div', { class: 'td-wk', role: 'group', 'aria-label': 'This week in figures' },
      h('span', { class: 'td-wk-l' }, 'Week'),
      part(wm?.netUsd == null ? '— net' : `${usdWhole(wm.netUsd)} net`, 'Net so far'),
      part(perHour === null ? '—/h' : `${usdCents(perHour)}/h`, 'Per hour (168 h)'),
      part(`${w?.trips.length ?? 0} trip${w?.trips.length === 1 ? '' : 's'}`, 'Trips'),
      part(`${Math.round(w?.miles.loaded ?? 0).toLocaleString('en-US')} mi`, 'Loaded miles')),
    wm && wm.grossUsd > 0 ? h('p', { class: 'td-gross' }, `from ${usdWhole(wm.grossUsd)} gross`) : null,
    waiting ? h('div', { class: 'td-wait' }, waitChip(waiting)) : null);
}

export const attentionKey = (items: readonly AttentionItem[]): string => items.map((it) => `${it.id}:${it.title}:${it.detail}`).join('|');

/** Whether the owner opened "Needs attention": kept over the redraws, so a refresh never closes it under them. */
let attentionOpen = false;

/** At the very bottom of Today, collapsed until opened (owner, 2026-12-16). The count is in the title. */
export function attentionView(items: readonly AttentionItem[], open: (it: AttentionItem) => void): HTMLElement {
  const rows = items.length
    ? items.map((it) => {
      const r = row({ title: it.title, subtitle: it.detail, icon: it.kind === 'statement' ? 'receipt' : it.kind === 'fillup-miles' ? 'fuelPump' : 'clock', onClick: () => open(it) });
      r.dataset.fkey = `att:${it.id}`;
      return r;
    })
    : [];
  const d = h('details', { class: 'td-attention' },
    // a row like the ones above it: the count in a red badge (read out as "(2)")
    h('summary', { class: 'td-attention-title' }, h('span', { class: 'td-att-word' }, 'Needs attention'),
      items.length ? h('span', { class: 'td-att-badge', 'data-n': String(items.length) }, h('span', { class: 'sr-only' }, ` (${items.length})`)) : null),
    rows.length ? h('div', { class: 'ns-list' }, ...rows) : h('p', { class: 'ns-note td-clear' }, 'Nothing needs attention.'));
  d.open = attentionOpen;
  d.addEventListener('toggle', () => { attentionOpen = d.open; });
  return d;
}

/** Logged out, loading, or a first read that failed. */
export function stateView(view: Exclude<TodayView, 'ready'>, st: Pick<LoadsStatus, 'text' | 'loginNote'>, a: { showMoney(): void; retry(): void }): HTMLElement {
  if (view === 'login') {
    return h('section', { class: 'ns-empty td-login', 'aria-label': 'Not logged in' },
      h('p', {}, 'Log in on the Weeks page to see your live load, this week and what needs attention.'),
      st.loginNote ? h('p', { class: 'ns-note' }, st.loginNote) : null,
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary', 'data-fkey': 'login', onclick: a.showMoney }, 'Log in on Weeks'));
  }
  if (view === 'error') {
    return h('section', { class: 'ns-empty td-error', role: 'alert' },
      h('p', {}, `Your loads could not be read. ${st.text}`.trim()),
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary', 'data-fkey': 'retry', onclick: a.retry }, 'Try again'));
  }
  return h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your loads' }, h('span'), h('span'), h('span'));
}
