// One line over time (design G4: MPG between fill-ups) with a dashed, labelled reference (typical MPG). The line is SVG
// (stretched to the width, stroke kept crisp); each point is a focusable HTML mark on top with its number in its accessible
// name. The pointer goes through one hit layer (the plot) that picks the point nearest across, so close points never
// fight over a tap. The last value is labelled, so are the lowest and the highest.
import { CHARTS } from '../config';
import { h, svg } from '../ui/dom';
import { labelledIndexes, paddedDomain } from './chartLayout';
import { linearScale, niceTicks } from './scale';
import { chartTooltip } from './tooltip';

export interface LinePoint { id: string; x: number; y: number; name: string }

export interface LineChartOptions {
  title: string;
  /** Oldest first; `x` grows left to right (e.g. epoch ms). */
  points: readonly LinePoint[];
  reference: { name: string; value: number } | null;
  format(v: number): string;
  /** Shown instead of the plot with fewer than two points. */
  empty: string;
  note?: string;
}

export function lineChart(o: LineChartOptions): HTMLElement {
  const title = h('figcaption', { class: 'viz-title viz-title-row' }, h('span', {}, o.title),
    o.reference ? h('span', { class: 'viz-ref-key' }, h('span', { class: 'viz-ref-swatch', 'aria-hidden': 'true' }), `${o.reference.name} ${o.format(o.reference.value)}`) : null);
  const note = o.note ? h('p', { class: 'viz-note' }, o.note) : null;
  if (o.points.length < 2) return h('figure', { class: 'viz-card viz-line' }, title, h('p', { class: 'viz-empty' }, o.empty), note);

  const plotH = CHARTS.linePlotPx;
  const ys = o.points.map((p) => p.y);
  const ref = o.reference?.value ?? null;
  const [lo, hi] = paddedDomain(ys, [ref], 0.2)!;
  const y = linearScale([lo, hi], [plotH, 0]);
  const x0 = o.points[0]!.x, x1 = o.points[o.points.length - 1]!.x;
  // in from each side so the first and last marks are not cut in half, and the first clears the axis labels on the left
  const x = linearScale([x0, x1 === x0 ? x0 + 1 : x1], [CHARTS.pointLeftPct, CHARTS.pointRightPct]);
  const ticks = niceTicks(lo, hi, 3).filter((t) => t > lo && t < hi);

  const plot = h('div', { class: 'viz-line-plot', style: { height: `${plotH}px` }, role: 'list', 'aria-label': o.title });
  const tip = chartTooltip(plot);
  for (const t of ticks) {
    plot.append(h('div', { class: 'viz-grid', style: { top: `${y(t)}px` }, 'aria-hidden': 'true' }, h('span', { class: 'viz-grid-l' }, o.format(t))));
  }
  if (ref !== null) plot.append(h('div', { class: 'viz-ref', style: { top: `${y(ref)}px` }, 'aria-hidden': 'true' }));
  const d = o.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(2)} ${y(p.y).toFixed(2)}`).join(' ');
  plot.append(svg('svg', { class: 'viz-line-svg', viewBox: `0 0 100 ${plotH}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svg('path', { d, class: 'viz-line-path', 'vector-effect': 'non-scaling-stroke' })));
  const labelled = new Set(labelledIndexes(ys, { highest: true }));
  const marks: { el: HTMLElement; x: number }[] = [];
  o.points.forEach((p, i) => {
    const text = `${p.name}: ${o.format(p.y)}`;
    const mark = h('span', {
      class: 'viz-pt', role: 'listitem', tabindex: '0', 'aria-label': text, 'data-id': p.id, 'data-last': i === o.points.length - 1 ? 'true' : undefined,
      style: { left: `${x(p.x)}%`, top: `${y(p.y)}px` },
    }, h('span', { class: 'viz-pt-mark' }), labelled.has(i) ? h('span', { class: 'viz-pt-val', 'aria-hidden': 'true' }, o.format(p.y)) : null);
    tip.bindFocus(mark, text);
    marks.push({ el: mark, x: x(p.x) });
    plot.append(mark);
  });
  tip.nearest(plot, marks, (i) => `${o.points[i]!.name}: ${o.format(o.points[i]!.y)}`);
  const last = o.points[o.points.length - 1]!;
  title.firstElementChild!.append(h('span', { class: 'sr-only' }, ` Latest ${o.format(last.y)}, lowest ${o.format(Math.min(...ys))}, highest ${o.format(Math.max(...ys))}.`));
  return h('figure', { class: 'viz-card viz-line' }, title, plot, note);
}
