// Dot strip (design G3: rate per mile, one dot per load) against a dashed reference line (break-even). DOM only: each dot
// is a focusable list item with its number in its accessible name; the pointer goes through one hit layer (the plot),
// which picks the dot nearest across, so dots closer than a 44 px target never fight over a tap. Dots under
// the reference are in the diverging red, the rest in series 1; the weakest, the strongest and the last are labelled.
import { CHARTS } from '../config';
import { h } from '../ui/dom';
import { labelledIndexes, paddedDomain } from './chartLayout';
import { linearScale, niceTicks } from './scale';
import { chartTooltip } from './tooltip';

export interface Dot { id: string; name: string; value: number }

export interface DotStripOptions {
  title: string;
  /** In time order: left to right. */
  dots: readonly Dot[];
  reference: { name: string; value: number } | null;
  format(v: number): string;
  /** Shown instead of the plot with fewer than two dots. */
  empty: string;
  /** A line under the plot (e.g. "2 loads with no rate are not shown"). */
  note?: string;
}

export function dotStrip(o: DotStripOptions): HTMLElement {
  const title = h('figcaption', { class: 'viz-title viz-title-row' }, h('span', {}, o.title),
    o.reference ? h('span', { class: 'viz-ref-key' }, h('span', { class: 'viz-ref-swatch', 'aria-hidden': 'true' }), `${o.reference.name} ${o.format(o.reference.value)}`) : null);
  const note = o.note ? h('p', { class: 'viz-note' }, o.note) : null;
  if (o.dots.length < 2) return h('figure', { class: 'viz-card viz-dots' }, title, h('p', { class: 'viz-empty' }, o.empty), note);

  const plotH = CHARTS.dotPlotPx;
  const values = o.dots.map((d) => d.value);
  const ref = o.reference?.value ?? null;
  const [lo, hi] = paddedDomain(values, [ref])!;
  const y = linearScale([lo, hi], [plotH, 0]);
  const n = o.dots.length;
  const labelled = new Set(labelledIndexes(values, { highest: true }));
  const plot = h('div', { class: 'viz-dots-plot', style: { height: `${plotH}px` }, role: 'list', 'aria-label': o.title });
  const tip = chartTooltip(plot);
  // the one axis: a few round values as faint lines, labelled on the left (the dots start clear of them)
  for (const t of niceTicks(lo, hi, 3).filter((v) => v > lo && v < hi)) {
    plot.append(h('div', { class: 'viz-grid', style: { top: `${y(t)}px` }, 'aria-hidden': 'true' }, h('span', { class: 'viz-grid-l' }, o.format(t))));
  }
  if (ref !== null) plot.append(h('div', { class: 'viz-ref', style: { top: `${y(ref)}px` }, 'aria-hidden': 'true' }));
  const left = CHARTS.pointLeftPct;
  const marks: { el: HTMLElement; x: number }[] = [];
  const texts: string[] = [];
  o.dots.forEach((d, i) => {
    const under = ref !== null && d.value < ref;
    const text = `${d.name}: ${o.format(d.value)}${ref === null ? '' : under ? `, ${o.format(ref - d.value)} under ${o.reference!.name.toLowerCase()}` : `, ${o.format(d.value - ref)} over ${o.reference!.name.toLowerCase()}`}`;
    const xPct = left + ((i + 0.5) / n) * (100 - left);
    const mark = h('span', {
      class: 'viz-dot', role: 'listitem', tabindex: '0', 'aria-label': text, 'data-id': d.id, 'data-under': under ? 'true' : undefined,
      style: { left: `${xPct}%`, top: `${y(d.value)}px` },
    }, h('span', { class: 'viz-dot-mark', style: { width: `${CHARTS.dotPx}px`, height: `${CHARTS.dotPx}px` } }),
    labelled.has(i) ? h('span', { class: 'viz-dot-val', 'aria-hidden': 'true' }, o.format(d.value)) : null);
    tip.bindFocus(mark, text);
    marks.push({ el: mark, x: xPct });
    texts.push(text);
    plot.append(mark);
  });
  tip.nearest(plot, marks, (i) => texts[i]!);
  const under = ref === null ? 0 : values.filter((v) => v < ref).length;
  const summary = ref === null ? '' : ` ${under} of ${n} under ${o.reference!.name.toLowerCase()}.`;
  title.firstElementChild!.append(h('span', { class: 'sr-only' }, summary));
  return h('figure', { class: 'viz-card viz-dots' }, title, plot, note);
}
