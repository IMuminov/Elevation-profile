// Gross-to-net waterfall (design G2): one row per step with its name, a floating bar on one shared scale and its amount.
// Replaces the stacked cost bar: every cost is printed in dollars, and the printed amounts add up to the printed net.
import type { WaterfallRow } from '../money/waterfall';
import { h } from '../ui/dom';
import { roundToTotal, spanExtent, waterfallSpans, type WaterfallSpan } from './chartLayout';
import { linearScale } from './scale';
import { chartTooltip } from './tooltip';

export interface WaterfallOptions {
  rows: readonly WaterfallRow[];
  /** Formats an amount (`$1,597`, `-$120` or `$1,597.00`); costs are printed as `− ` + the formatted size. */
  format(n: number): string;
  /** Round to whole dollars so the printed rows add up to the printed net (use with a whole-dollar `format`). */
  whole?: boolean;
  title?: string;
  /** Extra content per row (e.g. a sub line), by row id. */
  note?(r: WaterfallRow): string | undefined;
}

/** The signed amount a row adds to the running total (a cost takes off), for printing and for the bars. */
const signed = (r: WaterfallRow): number | null => (r.usd === null ? null : r.kind === 'start' || r.kind === 'total' ? r.usd : -r.usd);

function amountText(r: WaterfallRow, v: number | null, format: (n: number) => string): string {
  if (v === null) return r.missing ?? '—';
  if (r.kind === 'start' || r.kind === 'total') return format(v);
  return v === 0 ? format(0) : v < 0 ? `− ${format(-v)}` : `+ ${format(v)}`;
}

export function waterfallChart(o: WaterfallOptions): HTMLElement {
  const rows = o.rows;
  const total = rows.find((r) => r.kind === 'total');
  let shown = rows.map(signed);
  if (o.whole && total?.usd != null && shown.every((v) => v !== null)) {
    const steps = roundToTotal(shown.slice(0, -1), total.usd);
    shown = [...steps, Math.round(total.usd)];
  }
  // bars: only when the gross is known; a step not known yet moves nothing
  const start = rows[0]?.kind === 'start' ? rows[0].usd : null;
  const between = rows.slice(1).filter((r) => r.kind !== 'total');
  const spans: (WaterfallSpan | null)[] = [];
  if (start !== null) {
    const w = waterfallSpans(start, between.map(signed));
    spans.push(w.start, ...w.steps);
    if (total) spans.push(total.usd === null ? null : { from: 0, to: total.usd });
  }
  const [lo, hi] = spanExtent(spans);
  const x = linearScale([lo, hi || 1], [0, 100]);
  const list = h('ul', { class: 'viz-wf-rows' });
  const tip = chartTooltip(list);
  rows.forEach((r, i) => {
    const sp = spans[i] ?? null;
    const amt = amountText(r, shown[i] ?? null, o.format);
    const note = o.note?.(r) ?? r.note;
    let bar: HTMLElement | null = null;
    if (sp && sp.from !== sp.to) {
      const a = Math.min(sp.from, sp.to), b = Math.max(sp.from, sp.to);
      bar = h('span', {
        class: 'viz-wf-bar', 'data-kind': r.kind, 'data-neg': r.kind === 'total' && sp.to < 0 ? 'true' : undefined,
        'data-end': sp.to < sp.from ? 'left' : 'right',
        style: { left: `${x(a)}%`, width: `${Math.max(0.6, x(b) - x(a))}%` },
      });
      if (r.kind === 'cost' || r.kind === 'pending') tip.bind(bar, `${r.label} ${amt} · leaves ${amountText({ ...r, kind: 'total' }, sp.to, o.format)}`);
      else tip.bind(bar, `${r.label} ${amt}`);
    }
    list.append(h('li', { class: 'viz-wf-row', 'data-kind': r.kind, 'data-id': r.id },
      h('span', { class: 'viz-wf-label' }, h('span', { class: 'viz-wf-name' }, r.label), note ? h('span', { class: 'viz-wf-note' }, note) : null),
      h('span', { class: 'viz-wf-track', 'aria-hidden': 'true' }, bar),
      h('span', { class: 'viz-wf-amt', 'data-tone': r.kind === 'total' && r.usd !== null ? (r.usd < 0 ? 'bad' : 'ok') : undefined }, amt)));
  });
  return h('figure', { class: 'viz-wf' }, o.title ? h('figcaption', { class: 'viz-title' }, o.title) : null, list);
}
