import { FOLLOW_PAUSE_MS, GRADE_CLASSES } from '../config';
import { clampWindow } from '../chart/chartMath';
import { createProfileChart, type ProfileChart } from '../chart/profileChart';
import type { ProfileSync } from '../map/profileSync';
import type { Store } from '../state/store';
import type { Profile } from '../types';
import { M_PER_MI, formatDistance, formatElevation, type Units } from '../util/units';
import { h } from './dom';
import { createCityLabel } from './cityLabel';
import { createFullscreenButton } from './fullscreen';
import { icon } from './icons';
import { chooseMapMode } from './mapMenu';

export interface ProfilePanelDeps {
  store: Store;
  sync: ProfileSync;
  retry(): void;
  cancel?(): void;
}

const SPAN_PRESETS = [3, 10, 100];
const GRADE_LABELS = ['< 2 %', '2–4 %', '4–6 %', '6–8 %', '≥ 8 %'];

declare global {
  interface Window {
    __chart?: ProfileChart;
  }
}

export interface ProfilePanelHandle {
  /** Show one stretch of the route: the chart zooms to it and the map fits it (the Elevation card's grades). */
  showStretch(startD: number, endD: number): void;
  /** Mark a point of the route on the chart and fly the map to it (the Elevation card's Highest and Steepest). */
  showPoint(d: number): void;
  /** Phone Elevation view: big axes and swipe-to-pan. */
  setGraphFocus(on: boolean): void;
  root: HTMLElement;
  body: HTMLElement;
  parts: {
    header: HTMLElement;
    status: HTMLElement;
    summaryP: HTMLElement;
    chartEl: HTMLElement;
    /** chart + its overlay button; the unit the layout moves around */
    chartWrap: HTMLElement;
    legend: HTMLElement;
  };
}

export function mountProfilePanel(parent: HTMLElement, deps: ProfilePanelDeps): ProfilePanelHandle {
  const { store, sync } = deps;

  const title = h('div', { class: 'pp-title' }, 'Elevation');
  const sub = h('div', { class: 'pp-sub' });
  // The same switch as the view menu (src/ui/mapMenu.ts): the chart takes the main area, or the map comes back.
  const expand = h('button', { type: 'button', class: 'pp-btn pp-icon pp-expand', 'aria-pressed': 'false', 'aria-label': 'Expand elevation', title: 'Expand elevation' }, icon('expand', 20));
  expand.addEventListener('click', () => chooseMapMode(store, store.get().mapMode === 'elevation' ? 'route' : 'elevation'));
  const spanBar = h('div', { class: 'pp-spans' });
  const header = h(
    'div',
    { class: 'pp-header' },
    h('div', { class: 'pp-head-text' }, title, sub),
    h('div', { class: 'pp-head-actions' }, spanBar, createFullscreenButton(), expand),
  );

  const status = h('div', { class: 'pp-status', 'aria-live': 'polite' });
  const summaryP = h('p', { class: 'sr-only', id: 'chart-summary' });
  const chartEl = h('div', {
    class: 'pp-chart',
    tabindex: '0',
    role: 'group',
    'aria-label':
      'Elevation chart. Use left and right arrow keys to move along the route, Enter to show the point on the map.',
    'aria-describedby': 'chart-summary',
  });
  // Shown while driving once the chart has been moved away from the truck (swipe, range menu).
  const back = h(
    'button',
    { type: 'button', class: 'pp-btn primary pp-back', hidden: true, 'aria-label': 'Back to current elevation', title: 'Back to current elevation' },
    icon('locate', 20),
    h('span', { class: 'pp-back-text', 'aria-hidden': 'true' }, 'Now'),
  );
  const chartWrap = h('div', { class: 'pp-chart-wrap' }, chartEl, back);
  // one line: the five grade colours of the chart's fill, lightest to steepest
  const legend = h(
    'div',
    { class: 'pp-legend', 'aria-label': 'Grade colours' },
    h('span', { class: 'pp-legend-cap' }, 'Grade'),
    ...GRADE_CLASSES.map((_, i) =>
      h('span', { class: 'pp-chip' }, h('i', { style: { background: `var(--grade-${i + 1})` } }), GRADE_LABELS[i]),
    ),
  );
  const body = h(
    'div',
    { class: 'pp-body' },
    status,
    summaryP,
    chartWrap,
    legend,
  );

  const root = h(
    'section',
    { class: 'profile-panel', hidden: true, 'aria-label': 'Elevation profile' },
    header,
    body,
  );
  parent.append(root);

  let profile: Profile | null = null;

  /** the range live follow last asked for: uPlot reports scale changes later, so a flag would miss them */
  let autoWin: [number, number] = [NaN, NaN];
  let userZoomAt = 0;
  let lastWin: [number, number] = [NaN, NaN];
  let layoutCity: () => void = () => undefined;
  const chart = createProfileChart(chartEl, {
    onAxisLayout: () => layoutCity(),
    onHover: (d) => store.set({ hoverDistance: d }),
    onSelect: (d) => sync.flyToDistance(d),
    onWindowChange: (s, e) => {
      // a resize (e.g. Expand elevation) re-reports the same range: that is not the user moving the chart
      const near = (w: [number, number]) => Math.abs(s - w[0]) <= 1 && Math.abs(e - w[1]) <= 1;
      // the first report after the chart is (re)built is its initial range, not a user move either
      const moved = Number.isFinite(lastWin[0]) && !near(lastWin);
      lastWin = [s, e];
      if (moved && !near(autoWin)) userZoomAt = Date.now();
      updateBack();
    },
  });
  const city = createCityLabel(store, chartWrap, chart);
  layoutCity = city.place;
  window.__chart = chart;

  // ---- window controls -------------------------------------------------------------------------
  const total = () => profile?.stats.totalDistance ?? 0;
  const unitM = () => (store.get().units === 'imperial' ? M_PER_MI : 1000);
  const setWin = (s: number, e: number) => {
    const [a, b] = clampWindow(s, e, total());
    chart.setWindow(a, b);
  };
  /** The span the user picked (metres); Infinity = entire trip; null = the default look-ahead. It sticks while following. */
  let chosenSpan: number | null = null;
  const spanM = () => chosenSpan ?? store.get().lookaheadMeters;
  /** What the button shows: the picked span, else the look-ahead while driving, else the whole route (the chart's default). */
  const shownSpan = () => chosenSpan ?? (store.get().progress ? store.get().lookaheadMeters : Infinity);
  let drivingShown = false;
  const applySpan = (span: number) => {
    chosenSpan = span;
    userZoomAt = 0;
    const d = store.get().progress?.distanceAlong;
    if (!Number.isFinite(span)) {
      autoWin = [0, total()];
      chart.setWindow(0, total());
    } else if (d != null) followTo(d);
    else {
      const [ws] = chart.getWindow();
      const [a, b] = clampWindow(ws, ws + span, total());
      autoWin = [a, b];
      chart.setWindow(a, b);
    }
    renderSpans();
    updateBack();
  };
  /** The spans the one button steps through, in metres: the presets that fit the route, then the entire trip. */
  const spanSteps = (): number[] => [...SPAN_PRESETS.filter((n) => n * unitM() < total()).map((n) => n * unitM()), Infinity];
  const spanLabel = (span: number): string => (Number.isFinite(span) ? `${Math.round(span / unitM())} ${store.get().units === 'imperial' ? 'mi' : 'km'}` : 'Trip');
  const renderSpans = () => {
    const steps = spanSteps();
    spanBar.hidden = total() <= 0;
    const cur = shownSpan();
    const i = steps.findIndex((v) => v === cur || Math.abs(v - cur) < 1);
    // on a preset: the next one, round to the first; between presets (the default look-ahead): the next longer one
    const next = i >= 0 ? steps[(i + 1) % steps.length]! : (steps.find((v) => v > cur) ?? steps[0]!);
    const label = spanLabel(cur);
    spanBar.replaceChildren(
      h(
        'button',
        {
          type: 'button',
          class: 'pp-btn chip pp-span',
          'aria-label': `Chart span: ${label}. Press to show ${Number.isFinite(next) ? spanLabel(next) : 'the entire trip'}`,
          title: `Next: ${spanLabel(next)}`,
          onclick: () => applySpan(next),
        },
        label,
      ),
    );
  };

  // ---- the Elevation card's links into the chart and the map -------------------------------------
  const showPoint = (d: number) => {
    store.set({ hoverDistance: d });
    sync.flyToDistance(d);
  };
  const showStretch = (startD: number, endD: number) => {
    store.set({ hoverDistance: (startD + endD) / 2 });
    // while driving the chart follows the truck: mark the stretch, do not move the chart or the map away
    if (store.get().liveMode !== 'off') return;
    const pad = (endD - startD) * 0.25;
    setWin(startD - pad, endD + pad);
    sync.fitSection({ startD, endD });
  };

  // ---- state rendering ---------------------------------------------------------------------------

  const measure = () => window.dispatchEvent(new Event('ep:layout'));

  const render = () => {
    const s = store.get();
    const route = s.routes[s.activeRouteIndex];
    const visible = s.profileStatus !== 'idle' || s.routeStatus === 'loading';
    root.hidden = !visible || (!route && s.profileStatus === 'idle');
    if (root.hidden) {
      measure();
      return;
    }
    const st = s.profileStatus;
    status.replaceChildren();
    chartEl.hidden = st !== 'ready';
    chartWrap.hidden = st !== 'ready';
    if (st !== 'ready') spanBar.hidden = true;
    legend.hidden = st !== 'ready';
    if (st !== 'ready') sub.textContent = '';
    if (st === 'loading') {
      status.append(
        h('div', null, 'Building elevation profile…'),
        h('button', { type: 'button', class: 'pp-btn', onclick: () => deps.cancel?.() }, 'Cancel'),
        h('progress', {
          max: '100',
          value: String(Math.round(s.profileProgress * 100)),
          class: 'pp-progress',
        }),
      );
    } else if (st === 'error') {
      status.append(
        h('div', { class: 'pp-error' }, 'Could not build the elevation profile.'),
        h('button', { type: 'button', class: 'pp-btn', onclick: () => deps.retry() }, 'Retry'),
      );
    }
    if (st === 'ready' && s.profile) {
      if (s.profile !== profile) {
        profile = s.profile;
        renderSpans();
        // chart needs a laid-out container: build after unhiding
        lastWin = [NaN, NaN];
        chart.setProfile(profile, s.units);
      }
      const st2 = s.profile.stats;
      summaryP.textContent = `Elevation profile, ${formatDistance(st2.totalDistance, s.units)} long. Total climb ${formatElevation(st2.ascent, s.units)}, total descent ${formatElevation(st2.descent, s.units)}. Highest point ${formatElevation(st2.maxElev, s.units)} at ${formatDistance(st2.maxElevAt, s.units)}; lowest ${formatElevation(st2.minElev, s.units)}. ${s.profile.steepSections.length} steep sections.`;
      // the two figures a driver wants beside the chart: total climb and total descent
      sub.textContent = `▲ ${formatElevation(st2.ascent, s.units)} · ▼ ${formatElevation(st2.descent, s.units)}`;
    } else if (st !== 'ready') {
      profile = null;
    }
    measure();
  };

  store.subscribe(
    ['profile', 'profileStatus', 'profileProgress', 'routes', 'activeRouteIndex', 'routeStatus', 'slots'],
    render,
  );
  let prevUnits: Units = store.get().units;
  store.subscribe(['units'], () => {
    const s = store.get();
    if (!s.profile) return;
    // the same span in the new unit (10 mi → 10 km), not the same metres
    if (chosenSpan !== null && Number.isFinite(chosenSpan)) chosenSpan = (chosenSpan / (prevUnits === 'imperial' ? M_PER_MI : 1000)) * unitM();
    prevUnits = s.units;
    renderSpans();
    lastWin = [NaN, NaN];
    chart.setProfile(s.profile, s.units);
    render();
  });
  store.subscribe(['hoverDistance'], (s) => chart.setHover(s.hoverDistance));
  const followPaused = () => Date.now() - userZoomAt <= FOLLOW_PAUSE_MS;
  const followTo = (d: number) => {
    const W = spanM();
    const [a, b] = Number.isFinite(W) ? clampWindow(d - 0.1 * W, d + W, total()) : [0, total()];
    autoWin = [a, b];
    chart.setWindow(a, b);
  };
  /** "Back to current elevation": only while driving, when the chart does not show the truck as it follows it. */
  function updateBack(): void {
    const d = store.get().progress?.distanceAlong;
    if (d == null || !profile) {
      back.hidden = true;
      return;
    }
    const [ws, we] = chart.getWindow();
    back.hidden = !(followPaused() || d < ws || d > we);
  }
  back.addEventListener('click', () => {
    const d = store.get().progress?.distanceAlong;
    if (d == null || !profile) return;
    userZoomAt = 0;
    followTo(d);
    back.hidden = true;
    chartEl.focus({ preventScroll: true });
  });

  store.subscribe(['progress'], (s) => {
    const d = s.progress?.distanceAlong ?? null;
    if ((d !== null) !== drivingShown) { drivingShown = d !== null; renderSpans(); }
    chart.setPosition(d);
    if (d != null && s.followMode && !followPaused() && profile) followTo(d);
    updateBack();
  });
  store.subscribe(['liveMode'], (s) => {
    if (s.liveMode === 'off') {
      chart.setPosition(null);
      userZoomAt = 0;
      updateBack();
    }
  });
  let graphFocus = false;
  // Elevation view = the chart fills the main area (src/ui/layout.ts); the button and class follow the view
  let wasExpanded: boolean | null = null;
  const syncExpanded = (s: { mapMode: string }): void => {
    const on = s.mapMode === 'elevation';
    if (on === wasExpanded) return;
    wasExpanded = on;
    const label = on ? 'Show map' : 'Expand elevation';
    expand.replaceChildren(icon(on ? 'shrink' : 'expand', 20));
    expand.setAttribute('aria-label', label);
    expand.title = label;
    expand.setAttribute('aria-pressed', String(on));
    root.classList.toggle('expanded', on);
    chart.setSwipeMode(on || graphFocus);
  };
  syncExpanded(store.get());
  store.subscribe(['mapMode'], (s) => { const was = wasExpanded; syncExpanded(s); if (was !== wasExpanded) measure(); });
  render();
  return {
    showStretch,
    showPoint,
    setGraphFocus(on) {
      graphFocus = on;
      chart.setCompact(on);
      chart.setSwipeMode(store.get().mapMode === 'elevation' || on);
      root.classList.toggle('graph-focus', on);
    },
    root,
    body,
    parts: {
      header,
      status,
      summaryP,
      chartEl,
      chartWrap,
      legend,
    },
  };
}
