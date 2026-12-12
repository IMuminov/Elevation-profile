// Money → Week: the hero (net profit), the loads of the week (each opens in place), the per-mile tiles and the rate per
// mile of each load against the break-even (G3).
import type { Load } from '../loads/api';
import { weekLabel } from '../loads/weeks';
import { loadRow, type RowCtx } from '../loads/loadView';
import { usdCents, usdWhole, waitingText } from '../money/summary';
import { weekWaterfall } from '../money/waterfall';
import { waterfallChart } from '../chart/waterfall';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { hero } from '../ui/hero';
import { row } from '../ui/listRow';
import { waitChip } from '../ui/waitChip';
import type { WeekEntry } from './model';
import { weekRateChart } from './rateChart';

export interface WeekViewDeps {
  today: string;
  /** How a load row is drawn and what its buttons do (src/loads/loadView.ts). */
  rows: RowCtx;
  /** Loads whose dates could not be read: they belong to no week and are listed under the week shown. */
  undated?: readonly Load[];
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

/** A group of loads; each row opens in place (the one row design of Money). */
export const loadsGroup = (heading: string, loads: readonly Load[], rows: RowCtx): HTMLElement =>
  h('div', { class: 'ns-group' }, h('h2', { class: 'ns-group-title' }, heading), h('div', { class: 'mn-loads' }, loads.map((l) => loadRow(l, rows))));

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
  // where the gross went, in dollars (G2); a week with loads but no gross yet (no rates) still shows its costs
  const rows = weekWaterfall(m);
  const hasCosts = rows.some((r) => r.kind !== 'start' && r.kind !== 'total');
  const flow = m.grossUsd > 0 || (e.loads.length > 0 && hasCosts)
    ? waterfallChart({ rows, format: usdWhole, step: 1, title: m.grossUsd > 0 ? 'Where the gross went' : 'Costs so far' })
    : null;
  const extra = deps.extra?.(e) ?? null;
  const undated = deps.undated?.length ? loadsGroup('No date', deps.undated, deps.rows) : null;
  if (!e.loads.length) {
    return h('div', { class: 'ns-week' }, top, flow, h('p', { class: 'ns-note' }, 'No loads this week yet.'), extra, undated);
  }
  const loads = loadsGroup('Loads', e.loads, deps.rows);
  const tiles = h('div', { class: 'ns-group' },
    h('h2', { class: 'ns-group-title' }, 'Per mile'),
    h('div', { class: 'ns-tiles' },
      tile('You earned', m.earnedPerMile === null ? '—' : usdCents(m.earnedPerMile)),
      tile('Break-even', m.breakEvenPerMile === null ? '—' : usdCents(m.breakEvenPerMile))));
  return h('div', { class: 'ns-week' }, top, flow, loads, extra, tiles, weekRateChart(e), undated);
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
