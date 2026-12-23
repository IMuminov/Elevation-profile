// A graph of dots (one per fill-up) with their trend line and a cursor that is dragged along it. The cursor is owned by
// the caller, so several graphs over the same dates move as one (src/log-page/fillupsHome.ts). The whole plot is one
// slider: drag or tap anywhere, or the arrow keys; the dots themselves are not targets, so close ones never fight.
import { LOG_UI } from '../config';
import { h, svg } from '../ui/dom';
import { paddedDomain } from './chartLayout';
import { linearScale, niceTicks } from './scale';

export interface CursorPoint {
  ts: number;
  /** Null: nothing to plot here (the cursor still stops at it). */
  y: number | null;
  trend: number | null;
  /** Out of the ordinary: a hollow dot, at the edge when it is off the scale. */
  odd?: boolean;
  /** What a screen reader hears with the cursor here. */
  text: string;
}
export interface CursorChartOptions {
  label: string;
  /** Oldest first. */
  points: readonly CursorPoint[];
  axis: readonly { pct: number; text: string }[];
  x(ts: number): number;
  minSpan: number;
  format(v: number): string;
  onMove(index: number): void;
}
export interface CursorChart { el: HTMLElement; set(index: number): void }

/** The value scale: every usual value and the trend, never narrower than `minSpan` (a flat price must look flat). */
export function valueDomain(points: readonly CursorPoint[], minSpan: number): [number, number] {
  const usual = points.filter((p) => !p.odd);
  const vals = (usual.some((p) => p.y !== null) ? usual : points).flatMap((p) => [p.y, p.trend]).filter((v): v is number => v !== null);
  const [lo, hi] = paddedDomain(vals, [], 0.1) ?? [0, 1];
  const more = Math.max(0, minSpan - (hi - lo)) / 2;
  return [lo - more, hi + more];
}

/** The index of the value nearest to `at`. */
export function nearestIndex(xs: readonly number[], at: number): number {
  let best = 0;
  xs.forEach((x, i) => { if (Math.abs(x - at) < Math.abs(xs[best]! - at)) best = i; });
  return best;
}

export function cursorChart(o: CursorChartOptions): CursorChart {
  const H = LOG_UI.plotPx, last = o.points.length - 1;
  const [lo, hi] = valueDomain(o.points, o.minSpan);
  const y = linearScale([lo, hi], [H, 0]);
  const yOf = (v: number): number => Math.min(H - 3, Math.max(3, y(v)));
  const xs = o.points.map((p) => o.x(p.ts));

  const line = h('span', { class: 'cc-cursor' }), ring = h('span', { class: 'cc-ring' });
  const path = o.points.map((p, i) => ({ p, i })).filter((q) => q.p.trend !== null).map(({ p, i }, k) => `${k ? 'L' : 'M'}${xs[i]!.toFixed(2)} ${y(p.trend!).toFixed(2)}`).join('');
  const plot = h('div', { class: 'cc-plot', role: 'slider', tabindex: '0', 'aria-label': o.label, 'aria-valuemin': '1', 'aria-valuemax': String(last + 1), style: { height: `${H}px` } },
    niceTicks(lo, hi, 2).filter((t) => t > lo && t < hi).map((t) => h('span', { class: 'cc-grid', style: { top: `${y(t)}px` } }, h('span', { class: 'cc-tick' }, o.format(t)))),
    o.points.map((p, i) => (p.y === null ? null : h('span', { class: 'cc-dot', 'data-odd': p.odd ? 'true' : null, style: { left: `${xs[i]}%`, top: `${yOf(p.y)}px` } }))));
  plot.append(svg('svg', { class: 'cc-svg', viewBox: `0 0 100 ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { d: path, 'vector-effect': 'non-scaling-stroke' })), line, ring);

  let at = last;
  const set = (i: number): void => {
    at = Math.min(last, Math.max(0, i));
    const p = o.points[at]!;
    line.style.left = ring.style.left = `${xs[at]}%`;
    ring.hidden = p.y === null;
    if (p.y !== null) ring.style.top = `${yOf(p.y)}px`;
    plot.setAttribute('aria-valuenow', String(at + 1));
    plot.setAttribute('aria-valuetext', p.text);
  };
  const move = (i: number): void => { const to = Math.min(last, Math.max(0, i)); if (to !== at) o.onMove(to); };
  const follow = (e: PointerEvent): void => {
    const box = plot.getBoundingClientRect();
    if (box.width > 0) move(nearestIndex(xs, ((e.clientX - box.left) / box.width) * 100));
  };
  // sideways is the cursor's, up and down stays the page's scroll (touch-action: pan-y in log.css)
  let drag: number | null = null;
  plot.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = e.pointerId; plot.setPointerCapture(e.pointerId); follow(e); });
  plot.addEventListener('pointermove', (e) => { if (drag === e.pointerId) follow(e); });
  for (const end of ['pointerup', 'pointercancel'] as const) plot.addEventListener(end, () => { drag = null; });
  plot.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    move(to);
  });
  set(last);
  return {
    el: h('div', { class: 'cc' }, plot, h('div', { class: 'cc-axis', 'aria-hidden': 'true' },
      o.axis.map((a) => h('span', { style: { left: `${a.pct}%` }, 'data-end': a.pct > 90 ? 'true' : null }, a.text)))),
    set,
  };
}
