// Column chart (design G1: net profit by week). DOM only: each column is a <button> (a tap target ≥ 44 px wide), the
// selected one in the accent, a dashed average line labelled with its number, and values printed selectively (the
// selected, the extreme, the last). Arrow keys, Home and End move between columns.
import { CHARTS } from '../config';
import { h } from '../ui/dom';
import { columnRect } from './chartLayout';
import { chartTooltip } from './tooltip';

export interface Column {
  id: string;
  value: number | null;
  /** The column's full name, read out and shown in the tooltip, e.g. "This week · Dec 7 – 13". */
  name: string;
  /** A short label under the column ("Dec 7"); printed only where it helps (selected, last, a group's first). */
  tick?: string;
  /** Columns with the same group sit together under one label (a month), with a hairline between groups. */
  group?: string;
}

export interface ColumnChartOptions {
  /** Oldest first: left to right. */
  columns: readonly Column[];
  selected?: string | null;
  /** The chart's accessible name, also its visible title. */
  title: string;
  format(v: number): string;
  onActivate(id: string): void;
  /** Arrow keys activate the column they move to (selection follows focus), as on the Week chart. */
  selectOnArrow?: boolean;
  /**
   * The dashed average and the screen reader's "Average … over N weeks", when the columns are not one week each (a week
   * split across two months is two columns but one week). Default: the average of the known column values.
   */
  average?: { value: number; count: number } | null;
  /** Shown instead of the plot with fewer than two columns (one column compares nothing). */
  empty?: string;
}

const pct = (i: number, n: number): string => `${(i / n) * 100}%`;

/** The average of the known values, or null. */
export function averageOf(values: readonly (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return known.length ? known.reduce((t, v) => t + v, 0) / known.length : null;
}

export function columnChart(o: ColumnChartOptions): HTMLElement {
  const count = o.columns.length;
  if (count < 2) {
    return h('figure', { class: 'viz-cols' }, h('figcaption', { class: 'viz-title' }, o.title),
      h('p', { class: 'viz-empty' }, o.empty ?? 'Two weeks are needed to compare them.'));
  }
  // one slot per column across the plot; the slots are capped in width (CSS, from --viz-slots), so few columns on a wide
  // screen sit together in the middle instead of in thin far-apart strips
  const n = count;
  const plotH = CHARTS.columnPlotPx;
  const values = o.columns.map((c) => c.value);
  const known = values.filter((v): v is number => v !== null);
  const average = o.average !== undefined ? o.average : known.length ? { value: averageOf(values)!, count: known.length } : null;
  const avg = average?.value ?? null;
  // headroom for the printed values above (and below) the bars
  const lo = Math.min(0, ...known), hi = Math.max(0, ...known);
  const pad = (hi - lo || 1) * CHARTS.columnHeadroom;
  const min = lo < 0 ? lo - pad : 0, max = hi > 0 || lo === 0 ? hi + pad : 0;
  const yOf = (v: number): number => ((max - v) / (max - min || 1)) * plotH;
  const extreme = known.length ? values.indexOf(known.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))) : -1;
  const sel = o.columns.findIndex((c) => c.id === o.selected);
  const last = count - 1;
  const labelled = new Set([sel, extreme, last].filter((i) => i >= 0));

  const plot = h('div', { class: 'viz-cols-plot', style: { height: `${plotH}px` }, role: 'group', 'aria-label': o.title });
  const tip = chartTooltip(plot);
  plot.append(h('div', { class: 'viz-zero', style: { top: `${yOf(0)}px` }, 'aria-hidden': 'true' }));
  o.columns.forEach((c, i) => {
    if (i > 0 && c.group !== undefined && c.group !== o.columns[i - 1]!.group) {
      plot.append(h('div', { class: 'viz-sep', style: { left: pct(i, n) }, 'aria-hidden': 'true' }));
    }
  });
  const buttons = o.columns.map((c, i) => {
    const rect = columnRect(c.value, plotH, min, max, CHARTS.minBarPx);
    const text = `${c.name}: ${c.value === null ? 'not known yet' : o.format(c.value)}`;
    const b = h('button', {
      type: 'button', class: 'viz-col', 'aria-label': text, 'aria-current': i === sel ? 'true' : undefined,
      tabindex: i === (sel >= 0 ? sel : last) ? '0' : '-1', 'data-id': c.id,
      style: { left: pct(i, n), width: pct(1, n) },
      onclick: () => o.onActivate(c.id),
    },
    rect
      ? h('span', { class: 'viz-col-bar', 'data-neg': rect.negative ? 'true' : undefined, style: { top: `${rect.top}px`, height: `${rect.height}px`, maxWidth: `${CHARTS.barMaxPx}px` } })
      : h('span', { class: 'viz-col-none', style: { top: `${yOf(0) - 1}px` } }),
    rect && labelled.has(i) && c.value !== null
      ? h('span', { class: 'viz-col-val', style: rect.negative ? { top: `${rect.top + rect.height + CHARTS.columnLabelGapPx}px` } : { top: `${rect.top - CHARTS.columnLabelPx}px` } }, o.format(c.value))
      : null);
    tip.bind(b, text);
    return b;
  });
  const showAvg = avg !== null && known.length > 1;
  if (showAvg) {
    plot.append(h('div', { class: 'viz-ref', style: { top: `${yOf(avg)}px` }, 'aria-hidden': 'true' }));
  }
  plot.append(...buttons);
  plot.addEventListener('keydown', (e) => {
    const i = buttons.indexOf(e.target as HTMLButtonElement);
    if (i < 0) return;
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (to < 0 || to > last || to === i) return;
    e.preventDefault();
    buttons[i]!.tabIndex = -1;
    buttons[to]!.tabIndex = 0;
    buttons[to]!.focus();
    if (o.selectOnArrow) o.onActivate(o.columns[to]!.id);
  });

  const ticks = h('div', { class: 'viz-cols-ticks', 'aria-hidden': 'true' }, ...o.columns.map((c, i) => {
    const groupStart = c.group !== undefined && (i === 0 || c.group !== o.columns[i - 1]!.group);
    const text = groupStart ? c.group : i === sel || (i === last && c.group === undefined) ? c.tick : '';
    return h('span', { class: groupStart ? 'viz-tick is-group' : 'viz-tick', 'data-sel': i === sel ? 'true' : undefined, style: { left: pct(i, n), width: pct(1, n) } }, text ?? '');
  }));
  const summary = average === null ? '' : `Average ${o.format(average.value)} over ${average.count} ${average.count === 1 ? 'week' : 'weeks'}.`;
  const fig = h('figure', { class: 'viz-cols' },
    h('figcaption', { class: 'viz-title viz-title-row' }, h('span', {}, o.title, summary ? h('span', { class: 'sr-only' }, ` ${summary}`) : null),
      // the reference line's name and number, as a key beside the title (on the plot it would cover a column)
      showAvg ? h('span', { class: 'viz-ref-key', 'aria-hidden': 'true' }, h('span', { class: 'viz-ref-swatch' }), `Avg ${o.format(avg)}`) : null),
    h('div', { class: 'viz-cols-body' }, plot, ticks));
  // the CSS reads these: the slot count (to cap the group's width) and the gap between touching bars
  fig.style.setProperty('--viz-slots', String(n));
  fig.style.setProperty('--viz-slot-max', `${CHARTS.columnSlotMaxPx}px`);
  fig.style.setProperty('--viz-gap', `${CHARTS.gapPx}px`);
  return fig;
}
