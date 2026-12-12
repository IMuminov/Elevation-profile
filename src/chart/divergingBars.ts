// Diverging bars around zero (design G6: where the fuel went). One row per cause: its name, a track whose middle is 0
// with what was saved to the left (series 1) and what cost extra to the right (the diverging red), and the amount at the
// row end in the text colour. Every row is a list item whose accessible name carries its number and its direction.
import { h } from '../ui/dom';
import { divergingSpan } from './chartLayout';
import { chartTooltip } from './tooltip';

export interface DivergingRow {
  id: string;
  name: string;
  /** Signed: below 0 saved (drawn left), above 0 cost extra (drawn right). */
  value: number;
  /** What the row end prints (e.g. "+3.2 gal"). */
  end: string;
  /** A second, smaller line under the name. */
  sub?: string;
}

export interface DivergingOptions {
  title: string;
  rows: readonly DivergingRow[];
  /** The names of the two sides, [left, right], e.g. ["Saved", "Extra"]. */
  sides: readonly [string, string];
  /** The spoken form of a value, without its sign (e.g. "3.2 gallons"). */
  speak(abs: number): string;
  /** Shown instead of the rows when there is no row. */
  empty: string;
  note?: string;
}

export function divergingBars(o: DivergingOptions): HTMLElement {
  const title = h('figcaption', { class: 'viz-title' }, o.title);
  const note = o.note ? h('p', { class: 'viz-note' }, o.note) : null;
  if (!o.rows.length) return h('figure', { class: 'viz-card viz-dv' }, title, h('p', { class: 'viz-empty' }, o.empty), note);

  const maxAbs = Math.max(...o.rows.map((r) => Math.abs(r.value)));
  // the sides' names sit over the tracks, so the direction is read once, not per row
  const head = h('div', { class: 'viz-dv-row viz-dv-head', 'aria-hidden': 'true' }, h('span'),
    h('span', { class: 'viz-dv-sides' }, h('span', { class: 'viz-dv-side is-neg' }, `◀ ${o.sides[0]}`), h('span', { class: 'viz-dv-side is-pos' }, `${o.sides[1]} ▶`)), h('span'));
  const list = h('ul', { class: 'viz-dv-rows', 'aria-label': o.title });
  const tip = chartTooltip(list);
  for (const r of o.rows) {
    const s = divergingSpan(r.value, maxAbs);
    const dir = r.value < 0 ? o.sides[0].toLowerCase() : r.value > 0 ? o.sides[1].toLowerCase() : 'no change';
    const text = `${r.name}: ${r.value === 0 ? dir : `${dir} ${o.speak(Math.abs(r.value))}`}`;
    const li = h('li', { class: 'viz-dv-row', tabindex: '0', 'aria-label': text, 'data-id': r.id },
      h('span', { class: 'viz-dv-label', 'aria-hidden': 'true' }, h('span', { class: 'viz-dv-name' }, r.name), r.sub ? h('span', { class: 'viz-dv-sub' }, r.sub) : null),
      h('span', { class: 'viz-dv-track', 'aria-hidden': 'true' },
        h('span', { class: 'viz-dv-zero' }),
        s.width > 0 ? h('span', { class: 'viz-dv-bar', 'data-sign': r.value < 0 ? 'neg' : 'pos', style: { left: `${s.left.toFixed(2)}%`, width: `${s.width.toFixed(2)}%` } }) : null),
      h('span', { class: 'viz-dv-end', 'aria-hidden': 'true' }, r.end));
    tip.bind(li, text);
    list.append(li);
  }
  return h('figure', { class: 'viz-card viz-dv' }, title, head, list, note);
}
