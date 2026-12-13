// The week's rate tiles (docs/WEEKS_TRIPS_PLAN.md §6.2 section 2, §4.8): per hour (168 h), per day, per mile (all
// miles), gross per loaded mile, each with its change against the mean of the weeks before. `rateTileText` is pure.
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import type { Week } from '../work/types';
import { changeText } from './words';

export interface RateTile { label: string; value: string; change: string | null }

export function rateTileText(w: Week): RateTile[] {
  const r = w.rates, c = w.compare;
  const soFar = w.status === 'current' ? ' so far' : '';
  const ch = (now: number | null, before: number | null | undefined): string | null => (c && before !== undefined ? changeText(now, before, c.weeks) : null);
  return [
    { label: `Per hour (168 h)${soFar}`, value: r.netPerHour168 === null ? '—' : usdCents(r.netPerHour168), change: ch(r.netPerHour168, c?.netPerHour168) },
    { label: `Per day${soFar}`, value: r.netPerDay === null ? '—' : usdWhole(r.netPerDay), change: null },
    { label: 'Per mile, all miles', value: r.netPerMile === null ? '—' : usdCents(r.netPerMile), change: ch(r.netPerMile, c?.netPerMile) },
    { label: 'Gross per loaded mile', value: r.grossPerLoadedMile === null ? '—' : usdCents(r.grossPerLoadedMile), change: ch(r.grossPerLoadedMile, c?.grossPerLoadedMile) },
  ];
}

export function rateTiles(w: Week): HTMLElement {
  return h('section', { class: 'ns-group', 'aria-label': 'Rates' },
    h('div', { class: 'ns-tiles wk-tiles' }, ...rateTileText(w).map((t) =>
      h('div', { class: 'ns-tile' }, h('span', { class: 'ns-tile-l' }, t.label), h('span', { class: 'ns-tile-v' }, t.value),
        t.change ? h('span', { class: 'wk-tile-change' }, t.change) : null))));
}
