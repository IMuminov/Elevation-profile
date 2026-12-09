import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { Profile } from '../types';
import { rafThrottle } from '../util/debounce';
import { M_PER_MI, formatElevation, toDisplayDistance, toDisplayElevation, type Units } from '../util/units';
import { h } from '../ui/dom';
import { gainOverNext, paddedRange } from './chartMath';
import { attachSwipe, type SwipeHandle } from './swipePan';
import { drawElevationTick, drawGradeFill, drawPositionMarker, drawSteepBands } from './gradePaint';

export interface ProfileChartOptions {
  onHover?: (dMeters: number | null) => void;
  onSelect?: (dMeters: number) => void;
  onWindowChange?: (startM: number, endM: number) => void;
}

export interface ProfileChart {
  setProfile(p: Profile, units: Units): void;
  setHover(dMeters: number | null): void;
  setPosition(dMeters: number | null): void;
  setWindow(startM: number, endM: number): void;
  resetWindow(): void;
  getWindow(): [number, number];
  setShowRaw(show: boolean): void;
  /** Swipe left/right on the chart pans the visible range (used while the elevation view is expanded). */
  setSwipeMode(on: boolean): void;
  destroy(): void;
  /** For debugging/tests. */
  readonly u: uPlot | null;
}

const empty = new Float64Array(0);
const AXIS_FONT = '600 14px system-ui, sans-serif';
const Y_TICKS = 5;

export function createProfileChart(el: HTMLElement, opts: ProfileChartOptions = {}): ProfileChart {
  let profile: Profile | null = null;
  let units: Units = 'imperial';
  let xs: Float64Array = empty;
  let ys: Float64Array = empty;
  let raw: Float64Array = empty;
  let grades: Float32Array = new Float32Array(0);
  let positionM: number | null = null;
  let u: uPlot | null = null;
  let pointerInside = false;
  let external = false;
  let lastTouchedHover: number | null = null;
  let showRaw = false;
  let swipeMode = false;
  let swipe: SwipeHandle | null = null;

  const tip = h('div', { class: 'chart-tip', hidden: true });
  const toDispD = (m: number) => toDisplayDistance(m, units);
  const fromDispD = (v: number) => (units === 'imperial' ? v * M_PER_MI : v * 1000);
  const distLabel = () => (units === 'imperial' ? 'mi' : 'km');

  const emitHover = rafThrottle((d: number | null) => opts.onHover?.(d));

  function drawHook(self: uPlot): void {
    if (!profile) return;
    const t0 = performance.now();
    drawSteepBands(self, profile.steepSections, toDispD);
    if (positionM != null) {
      const pts = profile.points;
      const idx = Math.min(
        pts.length - 1,
        Math.max(
          0,
          xs.findIndex((x) => x >= toDispD(positionM!)),
        ),
      );
      const curY = ys[idx] ?? ys[0] ?? 0;
      drawPositionMarker(self, toDispD(positionM), curY);
      drawElevationTick(self, curY, Math.round(curY).toLocaleString());
    }
    const dt = performance.now() - t0;
    if (dt > 16 && new URLSearchParams(location.search).has('debug'))
      console.warn(`chart overlay draw ${dt.toFixed(1)} ms`);
  }

  function drawSeriesHook(self: uPlot): void {
    if (!profile) return;
    const t0 = performance.now();
    drawGradeFill(self, xs, ys, grades, { dimBeforeX: positionM != null ? toDispD(positionM) : null });
    const dt = performance.now() - t0;
    if (dt > 16 && new URLSearchParams(location.search).has('debug'))
      console.warn(`chart fill draw ${dt.toFixed(1)} ms`);
  }

  function updateTip(self: uPlot): void {
    const idx = self.cursor.idx;
    const left = self.cursor.left ?? -1;
    if (!profile || idx == null || left < 0) {
      tip.hidden = true;
      return;
    }
    const p = profile.points[idx];
    if (!p) return;
    const arrow = p.grade >= 0 ? '▲' : '▼';
    const nextM = units === 'imperial' ? M_PER_MI : 1000;
    const gain = gainOverNext(profile.points, p.d, nextM);
    const gainTxt = `${gain >= 0 ? '+' : '−'}${formatElevation(Math.abs(gain), units)}`;
    tip.replaceChildren(
      h(
        'div',
        null,
        `${distLabel() === 'mi' ? 'Mile' : 'Km'} ${toDispD(p.d).toFixed(1)} · ${formatElevation(p.e, units)} · ${arrow} ${Math.abs(p.grade).toFixed(1)} %`,
      ),
      h('div', { class: 'chart-tip-sub' }, `Next 1 ${distLabel()}: ${gainTxt}`),
    );
    tip.hidden = false;
    const overW = self.over.clientWidth;
    const w = tip.offsetWidth || 160;
    const x = Math.min(Math.max(left - w / 2, 0), Math.max(0, overW - w));
    tip.style.left = `${x}px`;
    tip.style.top = '4px';
  }

  function build(): void {
    u?.destroy();
    u = null;
    el.replaceChildren();
    if (!profile) return;
    const width = Math.max(el.clientWidth, 200);
    const height = Math.max(el.clientHeight, 120);
    const uOpts: uPlot.Options = {
      width,
      height,
      padding: [8, 8, 0, 0],
      legend: { show: false },
      cursor: {
        drag: { x: true, y: false, setScale: true },
        points: { show: false },
        y: false,
      },
      scales: {
        x: { time: false },
        y: { range: (_u, min, max) => paddedRange(min, max) },
      },
      axes: [
        {
          label: `Distance (${distLabel()})`,
          stroke: () => getComputedStyle(document.documentElement).getPropertyValue('--c-fg').trim(),
          grid: { show: false },
          ticks: { stroke: 'rgba(100,89,75,.65)' },
          font: AXIS_FONT,
          labelFont: AXIS_FONT,
          space: 120,
          size: 52,
          values: (_u, vals) => vals.map((v) => v.toLocaleString(undefined, { maximumFractionDigits: 1 })),
        },
        {
          label: `Elevation (${units === 'imperial' ? 'ft' : 'm'})`,
          stroke: () => getComputedStyle(document.documentElement).getPropertyValue('--c-fg').trim(),
          grid: { stroke: 'rgba(100,89,75,.25)', width: 1 },
          ticks: { stroke: 'rgba(100,89,75,.65)' },
          font: AXIS_FONT,
          labelFont: AXIS_FONT,
          size: 76,
          splits: (_u, _i, min, max) => Array.from({ length: Y_TICKS }, (_v, k) => min + ((max - min) * k) / (Y_TICKS - 1)),
          values: (_u, vals) => vals.map((v) => Math.round(v).toLocaleString()),
        },
      ],
      series: [
        {},
        { label: 'Elevation', stroke: 'transparent', paths: () => null, points: { show: false } },
        { label: 'Raw', stroke: '#9e9e9e', width: 1, show: showRaw, points: { show: false } },
      ],
      hooks: {
        drawSeries: [drawSeriesHook],
        draw: [drawHook],
        setCursor: [
          (self) => {
            updateTip(self);
            if (external) return;
            const idx = self.cursor.idx;
            const left = self.cursor.left ?? -1;
            const d = idx != null && left >= 0 && profile ? (profile.points[idx]?.d ?? null) : null;
            if (d !== lastTouchedHover) {
              lastTouchedHover = d;
              emitHover(d);
            }
          },
        ],
        setScale: [
          (self, key) => {
            if (key !== 'x') return;
            const min = self.scales.x?.min;
            const max = self.scales.x?.max;
            if (min != null && max != null) opts.onWindowChange?.(fromDispD(min), fromDispD(max));
          },
        ],
      },
    };
    const data: uPlot.AlignedData = [
      xs as unknown as number[],
      ys as unknown as number[],
      raw as unknown as number[],
    ];
    u = new uPlot(uOpts, data, el);
    u.over.append(tip);
    wireInteractions(u);
  }

  function wireInteractions(self: uPlot): void {
    const over = self.over;
    let downX = 0;
    let downY = 0;
    over.addEventListener('pointerenter', () => (pointerInside = true));
    over.addEventListener('pointerleave', () => {
      pointerInside = false;
      lastTouchedHover = null;
      emitHover(null);
    });
    over.addEventListener('mousedown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
    });
    over.addEventListener('click', (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4 || !profile) return;
      const idx = self.cursor.idx;
      const p = idx != null ? profile.points[idx] : undefined;
      if (p) opts.onSelect?.(p.d);
    });
    over.addEventListener('dblclick', () => resetWindow());

    swipe?.stop();
    swipe = attachSwipe({
      over,
      enabled: () => swipeMode,
      getWindow,
      setWindow,
      total: () => profile?.stats.totalDistance ?? 0,
      scrubTo: (left) => self.setCursor({ left, top: 10 }),
      onTouch: () => (pointerInside = true),
    });
  }

  let kbX: number | null = null;
  el.addEventListener('keydown', (e) => {
    if (!u || !profile) return;
    if (e.key === 'Enter') {
      const p = u.cursor.idx != null ? profile.points[u.cursor.idx] : undefined;
      if (p) {
        e.preventDefault();
        opts.onSelect?.(p.d);
      }
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const min = u.scales.x?.min ?? 0;
    const max = u.scales.x?.max ?? 0;
    const step = (max - min) * (e.shiftKey ? 0.1 : 0.01) * (e.key === 'ArrowLeft' ? -1 : 1);
    kbX = Math.min(max, Math.max(min, (kbX ?? (min + max) / 2) + step));
    u.setCursor({ left: u.valToPos(kbX, 'x'), top: 10 });
  });

  const ro = new ResizeObserver(() => {
    if (!u) return;
    const w = el.clientWidth;
    const hgt = el.clientHeight;
    if (w > 0 && hgt > 0) u.setSize({ width: w, height: hgt });
  });
  ro.observe(el);
  const refreshTheme = () => u?.redraw(true, true);
  window.addEventListener('ep:theme', refreshTheme);

  function setWindow(startM: number, endM: number): void {
    if (!u) return;
    u.setScale('x', { min: toDispD(startM), max: toDispD(endM) });
  }

  function getWindow(): [number, number] {
    const min = u?.scales.x?.min;
    const max = u?.scales.x?.max;
    if (min == null || max == null) return [0, profile?.stats.totalDistance ?? 0];
    return [fromDispD(min), fromDispD(max)];
  }

  function resetWindow(): void {
    if (!u || xs.length === 0) return;
    u.setScale('x', { min: xs[0]!, max: xs[xs.length - 1]! });
  }

  return {
    get u() {
      return u;
    },
    setProfile(p, newUnits) {
      profile = p;
      units = newUnits;
      const pts = p.points;
      xs = Float64Array.from(pts, (q) => toDisplayDistance(q.d, units));
      ys = Float64Array.from(pts, (q) => toDisplayElevation(q.e, units));
      raw = Float64Array.from(pts, (q) => toDisplayElevation(q.eRaw, units));
      grades = Float32Array.from(pts, (q) => q.grade);
      build();
    },
    setHover(d) {
      if (!u || !profile) return;
      if (pointerInside) return;
      external = true;
      try {
        if (d == null) u.setCursor({ left: -10, top: -10 });
        else {
          const left = u.valToPos(toDispD(d), 'x');
          if (left >= 0 && left <= u.over.clientWidth) u.setCursor({ left, top: 10 });
          else u.setCursor({ left: -10, top: -10 });
        }
      } finally {
        external = false;
      }
    },
    setPosition(d) {
      positionM = d;
      u?.redraw(false, false);
    },
    setWindow,
    resetWindow,
    getWindow,
    setShowRaw(show) {
      showRaw = show;
      u?.setSeries(2, { show });
    },
    setSwipeMode(on) {
      swipeMode = on;
      if (!on) swipe?.stop();
    },
    destroy() {
      swipe?.stop();
      ro.disconnect();
      window.removeEventListener('ep:theme', refreshTheme);
      u?.destroy();
      u = null;
      el.replaceChildren();
    },
  };
}
