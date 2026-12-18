// The week's net as a line from Monday to now (design B "Tiles", owner 2026-12-18), drawn along the bottom of the
// Week's big net tile. Each trip earns its money evenly from its start to its end (or to now while it runs); the costs
// that are not a trip's (between loads, the fixed and other costs) are taken off evenly over the hours so far, so the
// line ends on the week's net. From now to Sunday a dashed line holds the net. `runningNet` is pure; the view draws it.
import { svg } from '../ui/dom';
import type { Week } from '../work/types';

const HOUR = 3_600_000;
const WEEK_H = 168;

export interface RunningNet {
  /** [hours since Monday 00:00, net in dollars] every `stepH` hours, from 0 to `nowH`. */
  points: [number, number][];
  /** Hours since Monday 00:00 the line runs to (168 for a past week). */
  nowH: number;
  net: number;
}

/** The line, or null when the week has no net or has not begun. */
export function runningNet(w: Pick<Week, 'trips' | 'money'>, weekStartTs: number, now: number, stepH = 3): RunningNet | null {
  const net = w.money.netUsd;
  if (net === null) return null;
  const nowH = Math.min(Math.max((now - weekStartTs) / HOUR, 0), WEEK_H);
  if (nowH <= 0) return null;
  const spans = w.trips.flatMap((t) => {
    if (t.startTs === null || t.money.earnedUsd === null) return [];
    const a = Math.max(0, (t.startTs - weekStartTs) / HOUR); // a trip begun last week earns from Monday 00:00
    const b = t.endTs === null ? nowH : (t.endTs - weekStartTs) / HOUR;
    return [{ a, b: Math.max(b, a), usd: t.money.earnedUsd }];
  });
  const earned = (h: number): number => spans.reduce((s, x) => s + (h >= x.b ? x.usd : h <= x.a ? 0 : (x.usd * (h - x.a)) / (x.b - x.a)), 0);
  // what is not a trip's: spread evenly over the hours so far, so the line ends on the net
  const rest = earned(nowH) - net;
  const at = (h: number): number => earned(h) - (rest * h) / nowH;
  const points: [number, number][] = [];
  for (let h = 0; h < nowH; h += stepH) points.push([h, at(h)]);
  points.push([nowH, net]);
  return { points, nowH, net };
}

/** The picture: the area and line so far, a dashed line on to Sunday, a ring at now. Width × height in view-box units. */
export function weekLineSvg(r: RunningNet, width = 358, height = 64): SVGSVGElement {
  const vals = r.points.map((p) => p[1]);
  const lo = Math.min(0, ...vals), hi = Math.max(...vals, lo + 1);
  const pad = 6;
  const x = (h: number): number => (h / WEEK_H) * width;
  const y = (v: number): number => height - pad - ((v - lo) / (hi - lo)) * (height - 2 * pad - 4);
  const line = r.points.map(([h, v], i) => `${i ? 'L' : 'M'}${x(h).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const nx = x(r.nowH), ny = y(r.net);
  return svg('svg', { class: 'wk-run', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svg('path', { class: 'wk-run-area', d: `${line} L${nx.toFixed(1)} ${height} L0 ${height} Z` }),
    r.nowH < WEEK_H ? svg('path', { class: 'wk-run-ahead', d: `M${nx.toFixed(1)} ${ny.toFixed(1)} L${width} ${ny.toFixed(1)}`, 'vector-effect': 'non-scaling-stroke' }) : null,
    svg('path', { class: 'wk-run-line', d: line, 'vector-effect': 'non-scaling-stroke' }));
}

/** Where the ring goes, in percent of the picture (it is HTML over it, so it stays round however the tile stretches). */
export function ringAt(r: RunningNet, height = 64): { left: number; top: number } {
  const vals = r.points.map((p) => p[1]);
  const lo = Math.min(0, ...vals), hi = Math.max(...vals, lo + 1);
  const pad = 6;
  const y = height - pad - ((r.net - lo) / (hi - lo)) * (height - 2 * pad - 4);
  return { left: (r.nowH / WEEK_H) * 100, top: (y / height) * 100 };
}
