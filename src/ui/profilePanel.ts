import { FOLLOW_PAUSE_MS, GRADE_CLASSES } from '../config';
import { signedGradeVar } from './gradeTokens';
import { clampWindow } from '../chart/chartMath';
import { createOverview } from '../chart/overview';
import { createProfileChart, type ProfileChart } from '../chart/profileChart';
import type { ProfileSync } from '../map/profileSync';
import type { Store } from '../state/store';
import type { Profile, Segment } from '../types';
import {
  M_PER_MI,
  formatDistance,
  formatElevation,
  formatGrade,
  toDisplayDistance,
  type Units,
} from '../util/units';
import { h } from './dom';
import { createCityLabel } from './cityLabel';
import { createFullscreenButton } from './fullscreen';
import { createGradeSign } from './gradeSign';
import { icon } from './icons';
import { chooseMapMode, mapViewToReturnTo } from './mapMenu';

export interface ProfilePanelDeps {
  store: Store;
  sync: ProfileSync;
  retry(): void;
  cancel?(): void;
  /** Opens the Truck fuel page; its button is shown while the elevation view is expanded. */
}

const SPAN_PRESETS = [10, 30, 100];
const GRADE_LABELS = ['< 2 %', '2–4 %', '4–6 %', '6–8 %', '≥ 8 %'];

declare global {
  interface Window {
    __chart?: ProfileChart;
  }
}

export interface ProfilePanelHandle {
  attachForecast(f: import('../truck/ui/forecast').Forecast): void;
  highlight(startM:number,endM:number): void;
  /** Phone graph focus: dashboard axes and swipe-to-pan, whatever the expanded state. */
  setGraphFocus(on: boolean): void;
  root: HTMLElement;
  body: HTMLElement;
  parts: {
    header: HTMLElement;
    status: HTMLElement;
    live: HTMLElement | null;
    expand: HTMLElement;
    tiles: HTMLElement;
    controls: HTMLElement;
    summaryP: HTMLElement;
    chartEl: HTMLElement;
    /** chart + its overlay button; the unit the layout moves around */
    chartWrap: HTMLElement;
    back: HTMLElement;
    overview: HTMLElement;
    legend: HTMLElement;
    steepDetails: HTMLElement;
  };
}

export function mountProfilePanel(parent: HTMLElement, deps: ProfilePanelDeps): ProfilePanelHandle {
  const { store, sync } = deps;

  const title = h('div', { class: 'pp-title' });
  const sub = h('div', { class: 'pp-sub' });
  const collapse = h(
    'button',
    { type: 'button', class: 'pp-collapse', 'aria-expanded': 'true', 'aria-label': 'Collapse profile' },
    '▾',
  );
  // The same switch as the view menu's Elevation (src/ui/mapMenu.ts): the chart over the map, or the map back in the
  // view it was left in. The span is one button that steps through the presets; units are one toggle.
  const expand = h('button', { type: 'button', class: 'pp-btn pp-icon pp-expand', 'aria-pressed': 'false', 'aria-label': 'Expand elevation', title: 'Expand elevation' }, icon('expand', 20));
  expand.addEventListener('click', () => chooseMapMode(store, store.get().mapMode === 'elevation' ? mapViewToReturnTo(store) : 'elevation'));
  // the removed zoom menu's slot: kept as an empty node so the layout's `parts.controls` stays valid
  const controls = h('div', { class: 'pp-controls', hidden: true });
  const unitsBtn = h('button', { type: 'button', class: 'pp-btn pp-units' });
  unitsBtn.addEventListener('click', () => store.set({ units: store.get().units === 'imperial' ? 'metric' : 'imperial' }));
  const spanBar = h('div', { class: 'pp-spans' });
  const header = h(
    'div',
    { class: 'pp-header' },
    h('div', { class: 'pp-head-text' }, title, sub),
    h('div', { class: 'pp-head-actions' }, spanBar, unitsBtn, createFullscreenButton(), expand),
    collapse,
  );

  const status = h('div', { class: 'pp-status', 'aria-live': 'polite' });
  const tiles = h('div', { class: 'pp-tiles' });
  const summaryP = h('p', { class: 'sr-only', id: 'chart-summary' });
  const chartEl = h('div', {
    class: 'pp-chart',
    tabindex: '0',
    role: 'group',
    'aria-label':
      'Elevation chart. Use left and right arrow keys to move along the route, Enter to show the point on the map.',
    'aria-describedby': 'chart-summary',
  });
  // Shown while driving once the chart has been moved away from the truck (swipe, range menu, overview drag).
  const back = h(
    'button',
    { type: 'button', class: 'pp-btn primary pp-back', hidden: true, 'aria-label': 'Back to current elevation', title: 'Back to current elevation' },
    icon('locate', 20),
    h('span', { class: 'pp-back-text', 'aria-hidden': 'true' }, 'Now'),
  );
  const chartWrap = h('div', { class: 'pp-chart-wrap' }, chartEl, back, createGradeSign(store, 'chart'));
  const legend = h(
    'div',
    { class: 'pp-legend', 'aria-label': 'Grade colours' },
    ...GRADE_CLASSES.map((_, i) =>
      h('span', { class: 'pp-chip' }, h('i', { style: { background: `var(--grade-${i + 1})` } }), GRADE_LABELS[i]),
    ),
    // G8: the strip under the profile
    h('span', { class: 'pp-chip' }, h('i', { style: { background: signedGradeVar(2) } }), '▲ Climb'),
    h('span', { class: 'pp-chip' }, h('i', { style: { background: signedGradeVar(-2) } }), '▼ Descent'),
    h('span', { class: 'sr-only' }, 'The strip under the profile: climbs and descents, darker when steeper.'),
  );
  const steepList = h('div', { class: 'pp-steep-list' });
  const steepDetails = h(
    'details',
    { class: 'pp-steep' },
    h('summary', null, 'Steep grades on this route'),
    steepList,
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
      overview.setWindow(s, e);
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
  const overview = createOverview((s, e) => chart.setWindow(s, e));
  body.insertBefore(overview.el, legend);
  window.__chart = chart;

  collapse.addEventListener('click', () => {
    const open = body.hidden;
    body.hidden = !open;
    collapse.setAttribute('aria-expanded', String(open));
    collapse.textContent = open ? '▾' : '▴';
    measure();
  });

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
    const units = store.get().units;
    unitsBtn.textContent = units === 'imperial' ? 'mi · ft' : 'km · m';
    const to = units === 'imperial' ? 'metric (km, m)' : 'imperial (mi, ft)';
    unitsBtn.setAttribute('aria-label', unitsBtn.textContent);
    unitsBtn.title = `Switch to ${to}`;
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

  // ---- stats + steep list ----------------------------------------------------------------------
  const tile = (label: string, value: string, extra?: string, onclick?: () => void) => {
    const inner = [
      h('span', { class: 'pp-tile-label' }, label),
      h('strong', null, value),
      extra ? h('small', null, extra) : null,
    ];
    return onclick
      ? h('button', { type: 'button', class: 'pp-tile', onclick }, ...inner)
      : h('div', { class: 'pp-tile' }, ...inner);
  };
  const focusAt = (d: number) => {
    store.set({ hoverDistance: d });
    sync.flyToDistance(d);
  };
  const mileText = (d: number, units: Units) =>
    `${units === 'imperial' ? 'mi' : 'km'} ${toDisplayDistance(d, units).toFixed(0)}`;

  const renderTiles = (p: Profile, units: Units) => {
    const s = p.stats;
    const steep =
      Math.abs(s.maxGrade) >= Math.abs(s.minGrade)
        ? { g: s.maxGrade, at: s.maxGradeAt }
        : { g: s.minGrade, at: s.minGradeAt };
    tiles.replaceChildren(
      tile('Distance', formatDistance(s.totalDistance, units)),
      tile('Climb ▲', formatElevation(s.ascent, units)),
      tile('Descent ▼', formatElevation(s.descent, units)),
      tile('Highest', formatElevation(s.maxElev, units), mileText(s.maxElevAt, units), () =>
        focusAt(s.maxElevAt),
      ),
      tile('Lowest', formatElevation(s.minElev, units), mileText(s.minElevAt, units), () =>
        focusAt(s.minElevAt),
      ),
      tile(
        'Max estimated grade',
        `${steep.g >= 0 ? '▲' : '▼'} ${formatGrade(Math.abs(steep.g)).replace('+', '')}`,
        mileText(steep.at, units),
        () => focusAt(steep.at),
      ),
    );
  };

  const showSection = (seg: Segment) => {
    const w = (seg.endD - seg.startD) * 0.25;
    setWin(seg.startD - w, seg.endD + w);
    sync.fitSection(seg);
  };
  let forecast: import('../truck/ui/forecast').Forecast | null = null;
  const highlight = (startD:number,endD:number) => {
    const s = store.get();
    store.set({hoverDistance:(startD+endD)/2});
    if (s.liveMode !== 'off') return;
    const padding = (endD-startD)*0.25;
    setWin(startD-padding,endD+padding);
    sync.fitSection({startD,endD});
  };
  const renderSteep = (p: Profile, units: Units) => {
    const f = forecast?.get();
    if (f?.status === 'ready' && f.reference?.complete) {
      const hills = f.hills ?? [];
      const unavailable = (p.missingFraction ?? 0) > 0 || f.reference.sim.coverage.lowQualityM > 0 ||
        f.reference.sim.coverage.terrainUsableFraction < 1;
      steepDetails.querySelector('summary')!.textContent = unavailable ? 'Hill forecast unavailable' : `Steep grades on this route (${hills.length})`;
      if (unavailable || !hills.length) {
        steepList.replaceChildren(h('p',{class:'pp-none'},unavailable ? 'Terrain quality is too low for hill predictions.' : 'No sustained steep grades found.'));
        return;
      }
      steepList.replaceChildren(...hills.map(x => {
        const up = x.gradePct>0;
        const speed = (v:number) => Math.round(v*(units === 'metric' ? 3.6 : 2.236936));
        const label = `${up ? 'Climb +' : 'Descent '}${x.gradePct.toFixed(1)}% · ${formatDistance(x.lengthM,units)} near ${mileText(x.startM,units)}`;
        const extra = x.flatFuelGal == null ? '' : ` · ${(x.fuelGal-x.flatFuelGal).toFixed(2)} gal vs flat`;
        const detail = h('p',{class:'pp-none',hidden:true},`${x.fuelGal.toFixed(2)} gal${extra} · ${Math.round(x.timeS)} s · ${formatElevation(x.elevationDeltaM,units)} change · Entry / low / exit ${[x.entryMps,x.minimumMps,x.exitMps].map(speed).join(' / ')} ${units === 'metric' ? 'km/h' : 'mph'} estimated`);
        const button = h('button',{type:'button',class:'pp-steep-item','data-dir':up?'up':'down','aria-expanded':'false',onclick:()=>{
          detail.hidden=!detail.hidden;
          button.setAttribute('aria-expanded',String(!detail.hidden));
          if(!detail.hidden) highlight(x.startM,x.endM);
        }},label);
        return h('div',{},button,detail);
      }));
      return;
    }
    steepDetails.querySelector('summary')!.textContent =
      `Steep grades on this route (${p.steepSections.length})`;
    if (p.steepSections.length === 0) {
      steepList.replaceChildren(h('p', { class: 'pp-none' }, 'No sustained steep grades found.'));
      return;
    }
    steepList.replaceChildren(
      ...p.steepSections.map((s) => {
        const up = s.avgGrade >= 0;
        return h(
          'button',
          { type: 'button', class: 'pp-steep-item', 'data-dir': up ? 'up' : 'down', onclick: () => showSection(s) },
          `${up ? '▲' : '▼'} ${Math.abs(s.avgGrade).toFixed(1)} % for ${formatDistance(s.endD - s.startD, units)} near ${mileText(s.startD, units)} (${formatElevation(s.startE, units)} → ${formatElevation(s.endE, units)})`,
        );
      }),
    );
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
    title.textContent = 'Elevation profile';
    sub.textContent = '';
    const st = s.profileStatus;
    status.replaceChildren();
    chartEl.hidden = st !== 'ready';
    chartWrap.hidden = st !== 'ready';
    overview.el.hidden = st !== 'ready';
    unitsBtn.hidden = st !== 'ready';
    if (st !== 'ready') spanBar.hidden = true;
    legend.hidden = st !== 'ready';
    steepDetails.hidden = st !== 'ready';
    tiles.hidden = st !== 'ready';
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
        overview.setProfile(profile);
      }
      const st2 = s.profile.stats;
      summaryP.textContent = `Elevation profile, ${formatDistance(st2.totalDistance, s.units)} long. Total climb ${formatElevation(st2.ascent, s.units)}, total descent ${formatElevation(st2.descent, s.units)}. Highest point ${formatElevation(st2.maxElev, s.units)} at ${formatDistance(st2.maxElevAt, s.units)}; lowest ${formatElevation(st2.minElev, s.units)}. ${s.profile.steepSections.length} steep sections.`;
      renderTiles(s.profile, s.units);
      renderSteep(s.profile, s.units);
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
    overview.setProfile(s.profile);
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
    highlight,
    attachForecast(f) {
      if (forecast === f) return;
      forecast=f;
      const update = () => { const s=store.get(); if (s.profile) renderSteep(s.profile,s.units); };
      f.subscribe(update);
      update();
    },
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
      live: null,
      expand,
      tiles,
      controls,
      summaryP,
      chartEl,
      chartWrap,
      back,
      overview: overview.el,
      legend,
      steepDetails,
    },
  };
}
