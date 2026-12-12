// Finance → Week: the hero (net profit), the loads of the week with gross over net, the per-mile tiles and the rate per
// mile of each load against the break-even (G3).
import type { Load } from '../loads/api';
import { miles, routeTitle, stopDayTime } from '../loads/format';
import { weekLabel } from '../loads/weeks';
import { barMiles } from '../loads/summary';
import type { LoadMoney } from '../money/ledger';
import { usdCents, usdWhole, waitingText } from '../money/summary';
import { weekWaterfall } from '../money/waterfall';
import { waterfallChart } from '../chart/waterfall';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import { waitChip } from '../ui/waitChip';
import type { WeekEntry } from './model';
import { weekRateChart } from './rateChart';

export interface WeekViewDeps {
  today: string;
  openLoad(load: Load, opener: HTMLElement): void;
  /** What goes under the week (the carrier's settlement, when it has one). */
  extra?(e: WeekEntry): HTMLElement | null;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const netTone = (n: number | null): 'ok' | 'bad' | undefined => (n === null ? undefined : n < 0 ? 'bad' : 'ok');

export const tile = (label: string, value: string): HTMLElement => h('div', { class: 'ns-tile' }, h('span', { class: 'ns-tile-l' }, label), h('span', { class: 'ns-tile-v' }, value));

/** "This week" + "Dec 7 – 13", as one text. */
export const weekTitle = (key: string, today: string): string => { const l = weekLabel(key, today); return l.range ? `${l.name} · ${l.range}` : l.name; };

/** `‹ This week ›`: moves between weeks, newest first (so "previous" is the older one). */
export function weekStepper(entries: readonly WeekEntry[], index: number, today: string, go: (i: number) => void): HTMLElement {
  const e = entries[index]!;
  const lab = weekLabel(e.key, today);
  const btn = (label: string, to: number, glyph: 'chevronLeft' | 'chevronRight') =>
    h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': label, disabled: to < 0 || to >= entries.length, onclick: () => go(to) }, icon(glyph, 22));
  return h('div', { class: 'ns-stepper' },
    btn('Older week', index + 1, 'chevronLeft'),
    h('div', { class: 'ns-stepper-label', role: 'status' }, h('strong', {}, lab.name), h('span', {}, lab.range)),
    btn('Newer week', index - 1, 'chevronRight'));
}

export function loadRow(l: Load, m: LoadMoney, deps: WeekViewDeps): HTMLElement {
  const mi = barMiles(l);
  const sub = m.grossUsd !== null && m.netUsd === null ? 'fuel pending' : [stopDayTime(l.delivery, 'end'), mi != null ? miles(mi) : ''].filter(Boolean).join(' · ');
  const r: HTMLElement = row({
    title: routeTitle(l), subtitle: sub || undefined,
    value: m.grossUsd === null ? 'No rate' : usdWhole(m.grossUsd),
    valueSub: m.grossUsd === null ? undefined : m.netUsd === null ? 'net —' : `net ${usdWhole(m.netUsd)}`,
    subTone: netTone(m.netUsd),
    onClick: () => deps.openLoad(l, r),
  });
  return r;
}

/** The hero, where the gross went (the waterfall), the loads and the per-mile tiles of one week. */
export function weekDetail(e: WeekEntry, deps: WeekViewDeps): HTMLElement {
  const m = e.money;
  const subBits = [
    m.grossUsd > 0 ? `from ${usdWhole(m.grossUsd)} gross` : null,
    plural(e.loads.length, 'load'),
  ].filter(Boolean);
  const waiting = waitingText(m.pendingFuel, m.noRate);
  const top = hero({
    caption: waiting ? 'Net profit so far' : 'Net profit', badge: waiting ? waitChip(waiting) : null, value: m.netUsd === null ? '—' : usdWhole(m.netUsd), tone: netTone(m.netUsd), sub: subBits.join(' · '),
  });
  // where the gross went, in dollars (G2); a week with no gross has nothing to show
  const flow = m.grossUsd > 0 ? waterfallChart({ rows: weekWaterfall(m), format: usdWhole, whole: true, title: 'Where the gross went' }) : null;
  const extra = deps.extra?.(e) ?? null;
  if (!e.loads.length) {
    return h('div', { class: 'ns-week' }, top, flow, h('p', { class: 'ns-note' }, 'No loads this week yet.'), extra);
  }
  const loads = rowGroup(e.loads.map((l, i) => loadRow(l, m.loads[i]!, deps)), { heading: 'Loads' });
  const tiles = h('div', { class: 'ns-group' },
    h('h2', { class: 'ns-group-title' }, 'Per mile'),
    h('div', { class: 'ns-tiles' },
      tile('You earned', m.earnedPerMile === null ? '—' : usdCents(m.earnedPerMile)),
      tile('Break-even', m.breakEvenPerMile === null ? '—' : usdCents(m.breakEvenPerMile))));
  return h('div', { class: 'ns-week' }, top, flow, loads, extra, tiles, weekRateChart(e));
}

/** A weeks-list row (iPad master list): week and loads on the left, green net over gross on the right. */
export function weekRow(e: WeekEntry, today: string, selected: boolean, onClick: () => void): HTMLElement {
  const lab = weekLabel(e.key, today);
  const m = e.money;
  const r = row({
    title: lab.name, subtitle: `${lab.range} · ${plural(e.loads.length, 'load')}`,
    value: m.netUsd === null ? '—' : usdWhole(m.netUsd), valueSub: m.grossUsd > 0 ? `${usdWhole(m.grossUsd)} gross` : undefined,
    subTone: 'muted', tone: netTone(m.netUsd), onClick,
  });
  r.setAttribute('aria-current', String(selected));
  r.classList.toggle('is-selected', selected);
  return r;
}
