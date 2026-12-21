import type uPlot from 'uplot';

// uPlot (and its CSS) is its own chunk: fetched when the first elevation chart is built, not with the app's start-up code.
let UPlot: typeof uPlot | null = null;
let uPlotLoad: Promise<typeof uPlot> | null = null;
export function loadUPlot(): Promise<typeof uPlot> {
  uPlotLoad ??= Promise.all([import('uplot'), import('uplot/dist/uPlot.min.css')]).then(([m]) => (UPlot = m.default));
  return uPlotLoad;
}
import type { Profile } from '../types';
import { rafThrottle } from '../util/debounce';
import { M_PER_MI, formatElevation, toDisplayDistance, toDisplayElevation, type Units } from '../util/units';
import { h } from '../ui/dom';
import { cssVar } from '../util/theme';
import { CHART_COMPACT, CHART_CRAMPED, GRADE_STRIP, Y_MIN_SPAN_FT, Y_MIN_SPAN_M } from '../config';
import { rangeWithStripRoom } from '../profile/gradeStrip';
import { captionGap, compactRange, endSplit, gainOverNext, interpolateY, liveTagRight, paddedRange } from './chartMath';
import { attachSwipe, type SwipeHandle } from './swipePan';
import { drawAxisUnits, drawGradeFill, drawGradeStrip, drawPositionMarker, drawSteepBands } from './gradePaint';
import { distanceTagSpan, drawDistanceTick, drawElevationTick, liveTagWidth } from './liveTags';

export interface ProfileChartOptions {
  onHover?: (dMeters: number | null) => void;
  onSelect?: (dMeters: number) => void;
  onWindowChange?: (startM: number, endM: number) => void;
  /** The dashboard axes were drawn (size, range or labels may have changed): see `axisGap`. */
  onAxisLayout?: () => void;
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
  /** Dashboard presentation (three elevation levels, big numerals, bold outline). Also applied automatically when the box is cramped. */
  setCompact(on: boolean): void;
  /** True while the dashboard axes are in use. */
  isCompact(): boolean;
  /**
   * Dashboard axes: the free space (px, relative to the chart box) on the distance-label row, where a caption fits, and
   * the top of the label row. The row holds only the end label and the running distance tag (which stays at the same
   * place while the chart follows the truck). null when the chart is not in dashboard mode.
   */
  axisGap(): { left: number; right: number; top: number; fontPx: number } | null;
  destroy(): void;
  /** For debugging/tests. */
  readonly u: uPlot | null;
}

const empty = new Float64Array(0);
const AXIS_FONT = '600 14px system-ui, sans-serif';
const Y_TICKS = 5;
/** Height of the full chart's distance axis (labels + title). */
const FULL_X_AXIS_PX = 52;
/** room above the top elevation label for the unit (ft / m) in the dashboard chart */
const COMPACT_TOP_PAD = 28;


export function createProfileChart(el: HTMLElement, opts: ProfileChartOptions = {}): ProfileChart {
  let profile: Profile | null = null;
  let units: Units = 'imperial';
  let xs: Float64Array = empty;
  let ys: Float64Array = empty;
  let raw: Float64Array = empty;
  let grades: Float32Array = new Float32Array(0);
  let positionM: number | null = null;
  let u: uPlot | null = null;
  /** A range asked for while uPlot was still loading: applied when the chart is built. */
  let pendingWindow: [number, number] | null = null;
  let pointerInside = false;
  let external = false;
  let lastTouchedHover: number | null = null;
  let showRaw = false;
  let swipeMode = false;
  let swipe: SwipeHandle | null = null;
  /** forced by the layout policy (phone) */
  let compactForced = false;
  /** what the chart is currently built as */
  let compact = false;

  const tip = h('div', { class: 'chart-tip', hidden: true });
  const toDispD = (m: number) => toDisplayDistance(m, units);
  const fromDispD = (v: number) => (units === 'imperial' ? v * M_PER_MI : v * 1000);
  const distLabel = () => (units === 'imperial' ? 'mi' : 'km');

  const isCramped = () => compactForced || (el.clientWidth > 0 && el.clientWidth < CHART_CRAMPED.width) || (el.clientHeight > 0 && el.clientHeight < CHART_CRAMPED.height);
  let measureCtx: CanvasRenderingContext2D | null | undefined;
  const textWidth = (text: string, font: string): number => {
    if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
    if (!measureCtx) return text.length * 10;
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  };
  const fmtElev = (v: number) => Math.round(v).toLocaleString().replace('-', '−');
  let axisFont = '';
  const fmtDist = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1 });
  const compactAxisRowPx = () => CHART_COMPACT.fontPx + 18;
  /** Dashboard: where the running distance tag sits now (CSS px from the chart's left edge), null when not shown. */
  const distanceTag = (self: uPlot): [number, number] | null => {
    if (positionM == null) return null;
    const x = toDispD(positionM);
    return distanceTagSpan(self, x, liveTagWidth(fmtDist(x), CHART_COMPACT.liveTickPx, textWidth));
  };
  /** Dashboard: the end distance label's left and right edges (CSS px from the chart's left edge). */
  const endLabelSpan = (self: uPlot, text: string): [number, number] => {
    const dpr = devicePixelRatio || 1;
    const mid = (self.bbox.left + self.bbox.width) / dpr;
    const w = textWidth(text, axisFont);
    return [mid - w / 2, mid + w / 2];
  };

  const emitHover = rafThrottle((d: number | null) => opts.onHover?.(d));

  function drawHook(self: uPlot): void {
    if (!profile) return;
    const t0 = performance.now();
    drawSteepBands(self, profile.steepSections, toDispD);
    if (compact) {
      drawAxisUnits(self, units === 'imperial' ? 'ft' : 'm', distLabel());
      opts.onAxisLayout?.();
    }
    if (positionM != null) {
      const x = toDispD(positionM);
      // y on the plotted line itself, not the next vertex's elevation
      const curY = interpolateY(xs, ys, x);
      drawPositionMarker(self, x, curY);
      const elevText = Math.round(curY).toLocaleString();
      if (compact) {
        const tagPx = CHART_COMPACT.liveTickPx;
        const right = liveTagRight(self.bbox.left / (devicePixelRatio || 1), liveTagWidth(elevText, tagPx, textWidth), 2, CHART_COMPACT.liveTagShift);
        drawElevationTick(self, curY, elevText, tagPx, right);
        drawDistanceTick(self, x, fmtDist(x), tagPx, compactAxisRowPx());
      } else drawElevationTick(self, curY, elevText);
    }
    const dt = performance.now() - t0;
    if (dt > 16 && new URLSearchParams(location.search).has('debug'))
      console.warn(`chart overlay draw ${dt.toFixed(1)} ms`);
  }

  function drawSeriesHook(self: uPlot): void {
    if (!profile) return;
    const t0 = performance.now();
    drawGradeFill(self, xs, ys, grades, {
      dimBeforeX: positionM != null ? toDispD(positionM) : null,
      ...(compact ? { outlinePx: CHART_COMPACT.outlinePx, halo: true } : {}),
    });
    drawGradeStrip(self, xs, grades);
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
    const Ctor = UPlot;
    if (!Ctor) {
      // first chart: build once uPlot has arrived (a newer profile by then is built instead)
      loadUPlot().then(() => { if (!u) build(); }, (err: unknown) => console.warn('Elevation chart unavailable', err));
      return;
    }
    const width = Math.max(el.clientWidth, 200);
    const height = Math.max(el.clientHeight, 120);
    compact = isCramped();
    const minSpan = units === 'imperial' ? Y_MIN_SPAN_FT : Y_MIN_SPAN_M;
    const fontPx = CHART_COMPACT.fontPx;
    const cFont = `600 ${fontPx}px system-ui, sans-serif`;
    axisFont = cFont;
    // the gutter is measured from the widest label the axis can show (including a minus sign and the thousands separator)
    const stripRoomPx = GRADE_STRIP.heightPx + GRADE_STRIP.gapPx + GRADE_STRIP.lineClearPx;
    // the first range is worked out before uPlot lays out the plot: its height is estimated from the padding and axis
    const plotGuessPx = height - (compact ? COMPACT_TOP_PAD + fontPx + 18 : 8 + FULL_X_AXIS_PX);
    const yRange = (lo: number, hi: number, plotPx: number): [number, number] => rangeWithStripRoom(
      (a, b) => (compact ? compactRange(a, b, minSpan) : paddedRange(a, b, minSpan)), lo, hi, stripRoomPx, plotPx);
    const [, dHi] = yRange(Math.min(...ys), Math.max(...ys), plotGuessPx);
    // …and from the live elevation tag, which sits in the same gutter
    const tagFont = `700 ${CHART_COMPACT.liveTickPx}px system-ui, sans-serif`;
    const tagW = textWidth(fmtElev(dHi), tagFont) + 2 * Math.round(CHART_COMPACT.liveTickPx / 4) + 2;
    const yGutter = Math.ceil(Math.max(tagW, textWidth(fmtElev(dHi), cFont) + 14));
    const xEndLabel = fmtDist(xs.length ? xs[xs.length - 1]! : 0);
    const xHalf = Math.ceil(textWidth(xEndLabel, cFont) / 2);
    const axisColor = () => cssVar('--c-fg');
    const compactAxes: uPlot.Axis[] = [
      {
        stroke: axisColor,
        grid: { show: false },
        ticks: { show: false },
        font: cFont,
        size: compactAxisRowPx(),
        gap: 8,
        // only the end of the range: the running distance tag shows where the truck is
        splits: (_u, _i, min, max) => endSplit(min, max),
        values: (self, vals) => vals.map((v) => {
          const text = fmtDist(v);
          const tag = distanceTag(self);
          const [l, r] = endLabelSpan(self, text);
          // the running tag covers the end label when the truck is there
          return tag && tag[0] < r + 4 && tag[1] > l - 4 ? '' : text;
        }),
      },
      {
        stroke: axisColor,
        grid: { stroke: () => cssVar('--c-chart-grid'), width: 1 },
        ticks: { show: false },
        font: cFont,
        size: yGutter,
        gap: 6,
        // only the top of the range: the running elevation tag shows the current elevation
        splits: (_u, _i, min, max) => endSplit(min, max),
        values: (_u, vals) => vals.map(fmtElev),
      },
    ];
    const uOpts: uPlot.Options = {
      width,
      height,
      padding: compact ? [COMPACT_TOP_PAD, xHalf + 4, 0, 0] : [8, 8, 0, 0],
      legend: { show: false },
      cursor: {
        drag: { x: true, y: false, setScale: true },
        points: { show: false },
        y: false,
      },
      scales: {
        x: { time: false },
        y: {
          // G8: the grade strip sits over the plot's bottom edge; the range leaves room under the line for it
          range: (self, min, max) => yRange(min, max, self.bbox.height > 0 ? self.bbox.height / (devicePixelRatio || 1) : plotGuessPx),
        },
      },
      axes: compact ? compactAxes : [
        {
          label: `Distance (${distLabel()})`,
          stroke: () => cssVar('--c-fg'),
          grid: { show: false },
          ticks: { stroke: () => cssVar('--c-chart-tick') },
          font: AXIS_FONT,
          labelFont: AXIS_FONT,
          space: 120,
          size: FULL_X_AXIS_PX,
          values: (_u, vals) => vals.map((v) => v.toLocaleString(undefined, { maximumFractionDigits: 1 })),
        },
        {
          label: `Elevation (${units === 'imperial' ? 'ft' : 'm'})`,
          stroke: () => cssVar('--c-fg'),
          grid: { stroke: () => cssVar('--c-chart-grid'), width: 1 },
          ticks: { stroke: () => cssVar('--c-chart-tick') },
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
        { label: 'Raw', stroke: () => cssVar('--c-chart-raw'), width: 1, show: showRaw, points: { show: false } },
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
    u = new Ctor(uOpts, data, el);
    u.over.append(tip);
    if (pendingWindow) {
      u.setScale('x', { min: toDispD(pendingWindow[0]), max: toDispD(pendingWindow[1]) });
      pendingWindow = null;
    }
    wireInteractions(u);
    el.dataset.compact = compact ? '1' : '0';
    el.setAttribute(
      'aria-label',
      `Elevation chart: elevation in ${units === 'imperial' ? 'feet' : 'metres'} against distance in ${units === 'imperial' ? 'miles' : 'kilometres'} from the route start. Use left and right arrow keys to move along the route, Enter to show the point on the map.`,
    );
  }

  /** Rebuilds with the current presentation, keeping the visible distance window and the cursor. */
  function rebuildKeepingView(): void {
    const prev = u;
    const min = prev?.scales.x?.min;
    const max = prev?.scales.x?.max;
    const left = prev?.cursor.left ?? -1;
    const hadCursor = left >= 0;
    const idx = prev?.cursor.idx ?? null;
    build();
    if (!u) return;
    if (min != null && max != null) u.setScale('x', { min, max });
    if (hadCursor && idx != null && xs.length) u.setCursor({ left: u.valToPos(xs[Math.min(idx, xs.length - 1)]!, 'x'), top: 10 });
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
    if (w <= 0 || hgt <= 0) return;
    if (isCramped() !== compact) rebuildKeepingView();
    else u.setSize({ width: w, height: hgt });
  });
  ro.observe(el);
  const refreshTheme = () => u?.redraw(true, true);
  window.addEventListener('ep:theme', refreshTheme);

  function setWindow(startM: number, endM: number): void {
    if (!u) {
      if (profile) pendingWindow = [startM, endM];
      return;
    }
    u.setScale('x', { min: toDispD(startM), max: toDispD(endM) });
  }

  function getWindow(): [number, number] {
    if (!u && pendingWindow) return [pendingWindow[0], pendingWindow[1]];
    const min = u?.scales.x?.min;
    const max = u?.scales.x?.max;
    if (min == null || max == null) return [0, profile?.stats.totalDistance ?? 0];
    return [fromDispD(min), fromDispD(max)];
  }

  function resetWindow(): void {
    pendingWindow = null;
    if (!u || xs.length === 0) return;
    u.setScale('x', { min: xs[0]!, max: xs[xs.length - 1]! });
  }

  return {
    get u() {
      return u;
    },
    setProfile(p, newUnits) {
      profile = p;
      pendingWindow = null;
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
      // dashboard: the end label hides under the running distance tag, so the axes are redone too
      u?.redraw(false, compact);
    },
    setWindow,
    resetWindow,
    getWindow,
    setShowRaw(show) {
      showRaw = show;
      u?.setSeries(2, { show });
    },
    setCompact(on) {
      if (compactForced === on) return;
      compactForced = on;
      if (u && isCramped() !== compact) rebuildKeepingView();
    },
    isCompact: () => compact,
    axisGap() {
      if (!u || !compact || !axisFont) return null;
      const dpr = devicePixelRatio || 1;
      const min = u.scales.x?.min;
      const max = u.scales.x?.max;
      if (min == null || max == null || !(max > min)) return null;
      // the widest end label the axis can show (the end of the route): the gap does not depend on its current text
      const [endL] = endLabelSpan(u, fmtDist(xs.length ? xs[xs.length - 1]! : 0));
      const [left, right] = captionGap(u.bbox.left / dpr, endL, distanceTag(u), 8);
      return {
        left,
        right,
        top: (u.bbox.top + u.bbox.height) / dpr + 8,
        fontPx: CHART_COMPACT.fontPx,
      };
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
