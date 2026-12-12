// Dumbbells (design G5: price paid vs pump price, one row per fill-up). Each row: its name, a track on one shared scale
// with the pump price (context grey) joined to the price paid (series 1), and what the difference saved at the row end.
// Every row is a list item whose accessible name carries all three numbers.
import { h } from '../ui/dom';
import { paddedDomain } from './chartLayout';
import { linearScale, niceTicks } from './scale';
import { chartTooltip } from './tooltip';

export interface Dumbbell {
  id: string;
  name: string;
  /** A second, smaller line under the name (e.g. the place). */
  sub?: string;
  /** The price paid (the dot in series 1) and the reference price (the grey dot). */
  value: number;
  reference: number;
  /** What the row end prints (e.g. "+$42 saved"). */
  end: string;
  /** The tone of the row end: a saving or a loss. */
  tone?: 'ok' | 'bad';
}

export interface DumbbellOptions {
  title: string;
  rows: readonly Dumbbell[];
  /** The two dots' names for the key: [value, reference], e.g. ["Paid", "Pump"]. */
  keys: readonly [string, string];
  format(v: number): string;
  /** Shown instead of the rows when there is no row (an empty state). */
  empty: string;
  /** Fewer than this many rows → the empty sentence (default 2: one row is not a comparison). */
  minRows?: number;
  /** A line under the rows (e.g. the total saved). */
  note?: string;
}

export function dumbbellChart(o: DumbbellOptions): HTMLElement {
  const key = h('span', { class: 'viz-db-key', 'aria-hidden': 'true' },
    h('span', { class: 'viz-db-k' }, h('span', { class: 'viz-db-dot is-value' }), o.keys[0]),
    h('span', { class: 'viz-db-k' }, h('span', { class: 'viz-db-dot is-ref' }), o.keys[1]));
  const title = h('figcaption', { class: 'viz-title viz-title-row' }, h('span', {}, o.title), key);
  const note = o.note ? h('p', { class: 'viz-note' }, o.note) : null;
  if (o.rows.length < (o.minRows ?? 2)) return h('figure', { class: 'viz-card viz-db' }, title, h('p', { class: 'viz-empty' }, o.empty));

  const [lo, hi] = paddedDomain(o.rows.flatMap((r) => [r.value, r.reference]), [], 0.08)!;
  const x = linearScale([lo, hi], [0, 100]);
  const list = h('ul', { class: 'viz-db-rows', 'aria-label': o.title });
  const tip = chartTooltip(list);
  for (const r of o.rows) {
    const a = x(Math.min(r.value, r.reference)), b = x(Math.max(r.value, r.reference));
    const text = `${r.name}${r.sub ? `, ${r.sub}` : ''}: ${o.keys[0].toLowerCase()} ${o.format(r.value)}, ${o.keys[1].toLowerCase()} ${o.format(r.reference)}, ${r.end}`;
    const li = h('li', { class: 'viz-db-row', tabindex: '0', 'aria-label': text, 'data-id': r.id },
      h('span', { class: 'viz-db-label', 'aria-hidden': 'true' }, h('span', { class: 'viz-db-name' }, r.name), r.sub ? h('span', { class: 'viz-db-sub' }, r.sub) : null),
      h('span', { class: 'viz-db-track', 'aria-hidden': 'true' },
        h('span', { class: 'viz-db-join', style: { left: `${a}%`, width: `${b - a}%` } }),
        h('span', { class: 'viz-db-dot is-ref', style: { left: `${x(r.reference)}%` } }),
        h('span', { class: 'viz-db-dot is-value', style: { left: `${x(r.value)}%` } })),
      h('span', { class: 'viz-db-end', 'data-tone': r.tone, 'aria-hidden': 'true' }, r.end));
    tip.bind(li, `${o.keys[0]} ${o.format(r.value)} · ${o.keys[1]} ${o.format(r.reference)}`);
    list.append(li);
  }
  // the one axis: a few round prices under the tracks
  const ticks = niceTicks(lo, hi, 3).filter((t) => t >= lo && t <= hi);
  const axis = h('div', { class: 'viz-db-axis', 'aria-hidden': 'true' }, h('span'),
    h('span', { class: 'viz-db-ticks' }, ...ticks.map((t) => h('span', { class: 'viz-db-tick', style: { left: `${x(t)}%` } }, o.format(t)))), h('span'));
  return h('figure', { class: 'viz-card viz-db' }, title, list, axis, note);
}
