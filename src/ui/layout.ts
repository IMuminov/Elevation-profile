import type { Map as MlMap } from 'maplibre-gl';
import { SIDEBAR_DOCK_MIN_WIDTH, SIDEBAR_TRANSITION_MS } from '../config';
import type { Store } from '../state/store';
import { formatDistance, formatDuration } from '../util/units';
import { createBottomSheet } from './bottomSheet';
import { isCompact, onCompactChange } from './compact';
import { h } from './dom';
import { setFullscreen } from './fullscreen';
import { icon } from './icons';
import { pickPillText, pillCandidates } from './pillLabel';
import type { ProfilePanelHandle } from './profilePanel';
import { setRoutePanelCollapsed, setRoutePanelCollapseOverride } from './routePanel';
import { NEEDS_ROUTE, planRoute } from './modeBox';

export interface LayoutDeps {
  uiRoot: HTMLElement;
  routePanel: HTMLElement;
  profile: ProfilePanelHandle;
  /** Miles left, elevation, grade, next steep grade and Stop: shown only while driving, in both views. */
  driveBar: HTMLElement;
  /** The off-route notice, a full-width line above the chart. */
  driveNotice: HTMLElement;
  /** Route · Elevation, under the stops card (and alone at the top over the phone's chart). */
  menu: HTMLElement;
  /** "Live load's route, loaded for you", above the stops card. */
  banner: HTMLElement;
  /** The card of the current view: in the sheet or under the chart on a phone, in the side panel on a wider screen. */
  modeBox: HTMLElement;
  store: Store;
  getMap(): MlMap | null;
}

export interface Layout {
  mode(): 'workspace' | 'phone';
  /** Phone + Elevation: the chart and its card own the whole app rectangle. */
  graphFocus(): boolean;
  sidebarOpen(): boolean;
  setSidebar(open: boolean): void;
  /** Call once the map exists: sizes and pads it for the current layout. */
  mapReady(): void;
}

/** Pill offset from the left edge, and room kept clear on the map's right for the zoom controls. */
const PILL_LEFT = 10;
const PILL_RIGHT_CLEARANCE = 60;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Two arrangements, chosen by the shared compact decision (src/ui/compact.ts; iPad landscape, portrait and Split View
 * stay workspace, phones in either orientation are phone). Both have the same two views (src/ui/mapMenu.ts):
 *
 * - workspace: a side panel (stops, the view switch, the view's card) beside the main area. Route: the map with the
 *   elevation chart as a band under it. Elevation: the chart takes the whole main area. Below SIDEBAR_DOCK_MIN_WIDTH
 *   (narrow Split View) the side panel floats over the map.
 * - phone: the stops card and the view switch at the top. Route: the map with a bottom sheet holding the Route card.
 *   Elevation ("graph focus"): the chart at the top of the app rectangle with the Elevation card under it; a rotated
 *   phone and full screen show the chart alone.
 *
 * While driving, the drive bar sits above the chart (and above the Route card in the phone's sheet).
 * Panels are re-parented, never re-created, so text, selections, scroll position and the chart survive every
 * rotation, resize, theme switch and sidebar toggle. The map is resized only when its box changes.
 */
export function mountLayout(deps: LayoutDeps): Layout {
  const { uiRoot, routePanel, profile, store, menu, modeBox, banner, driveBar, driveNotice } = deps;
  const app = uiRoot.parentElement!;
  const mapEl = document.getElementById('map')!;

  const sidePanel = h('div', { class: 'side-panel', 'aria-label': 'Route planning' }, banner, routePanel, menu);
  uiRoot.prepend(sidePanel);
  const pill = h('button', {
    type: 'button',
    class: 'route-pill',
    hidden: true,
    'aria-expanded': 'false',
    'aria-controls': 'route-sidebar',
  });
  sidePanel.id = 'route-sidebar';
  uiRoot.append(pill);
  const offline = h(
    'div',
    { class: 'offline-banner', role: 'status', hidden: true },
    "You're offline — map tiles and routing unavailable",
  );
  uiRoot.append(offline);

  // Phone Elevation view without a route: one line and the way forward.
  const gfEmpty = h(
    'div',
    { class: 'gf-empty', hidden: true },
    h(
      'div',
      { class: 'gf-empty-body' },
      icon('mountain', 40),
      h('p', null, NEEDS_ROUTE),
      h('button', { type: 'button', class: 'pp-btn primary gf-plan', onclick: () => planRoute(store) }, icon('route', 18), 'Plan a route'),
    ),
  );
  uiRoot.append(gfEmpty);

  const { root, body, parts } = profile;
  const dockParts = [driveNotice, driveBar, parts.status, parts.summaryP, parts.chartWrap, parts.legend];

  body.replaceChildren(...dockParts, modeBox);
  const sheet = createBottomSheet(
    root,
    body,
    () => Math.ceil(sidePanel.getBoundingClientRect().bottom),
    () => schedule(),
    // the page bar under the app box (the sheet is fixed to the window, the app box is not)
    () => Math.max(0, Math.round(window.innerHeight - app.getBoundingClientRect().bottom)),
  );

  let mode: 'workspace' | 'phone' = 'phone';
  let open = true;
  let graphFocus = false;
  const docked = () => mode === 'workspace' && window.innerWidth >= SIDEBAR_DOCK_MIN_WIDTH;
  const expanded = () => store.get().mapMode === 'elevation';

  // ---- sizing -------------------------------------------------------------------------------------------
  const css = app.style; // on #app: its stylesheet defaults would shadow values set higher up
  app.style.setProperty('--side-ms', `${SIDEBAR_TRANSITION_MS}ms`);
  let raf = 0;
  const apply = () => {
    raf = 0;
    app.classList.toggle('has-profile', !root.hidden);
    // workspace: the map ends where the chart band starts (the band is as tall as its content)
    const band = mode === 'workspace' && !root.hidden && !expanded() ? Math.ceil(root.getBoundingClientRect().height) : 0;
    if (mode === 'workspace' && !expanded()) css.setProperty('--band-h', `${band}px`);
    const map = deps.getMap();
    if (!map) return;
    let pad = { top: 0, bottom: 0, left: 0, right: 0 };
    if (graphFocus) return; // the map is hidden and keeps its last padding; the exit recomputes it
    if (mode === 'phone') {
      const bottom = root.hidden ? 0 : Math.ceil(sheet.visibleHeight());
      pad = { top: Math.ceil(sidePanel.getBoundingClientRect().bottom), bottom, left: 0, right: 0 };
      css.setProperty('--profile-h', `${bottom}px`);
    } else if (!docked() && open) {
      pad.left = Math.ceil(sidePanel.getBoundingClientRect().right);
    }
    const cur = map.getPadding();
    if (cur.top !== pad.top || cur.bottom !== pad.bottom || cur.left !== pad.left || cur.right !== pad.right) map.setPadding(pad);
  };
  function schedule() {
    if (!raf) raf = requestAnimationFrame(apply);
  }
  // MapLibre only tracks window resizes; resize it when (and only when) its own box changes.
  let lastBox = '';
  new ResizeObserver(() => {
    const r = mapEl.getBoundingClientRect();
    const box = `${Math.round(r.width)}x${Math.round(r.height)}`;
    if (box === lastBox) return;
    lastBox = box;
    deps.getMap()?.resize();
    renderPill();
  }).observe(mapEl);

  // ---- sidebar ------------------------------------------------------------------------------------------
  const renderPill = () => {
    const s = store.get();
    const r = s.routes[s.activeRouteIndex];
    const both = s.slots.start && s.slots.end;
    const distance = r ? formatDistance(r.distance, s.units) : '';
    const facts = r ? ` · ${distance} · ${r.duration > 0 ? formatDuration(r.duration) : '—'}` : '';
    const textParts = { start: s.slots.start?.label, end: s.slots.end?.label, facts, distance };
    const full = pillCandidates(textParts)[0] ?? '';
    pill.setAttribute('aria-label', `Open route planner: ${both ? full : 'Plan a route'}`);
    // Keep the pill inside the map's box, left of its zoom controls, so it never covers other buttons.
    const mapRect = mapEl.getBoundingClientRect();
    const uiRect = uiRoot.getBoundingClientRect();
    const avail = Math.max(44, mapRect.right - uiRect.left - PILL_LEFT - PILL_RIGHT_CLEARANCE);
    pill.style.maxWidth = `${Math.floor(avail)}px`;
    pill.title = both ? full : '';
    pill.textContent = pickPillText(pillCandidates(textParts), (t) => {
      pill.textContent = t;
      return !!pill.hidden || pill.scrollWidth <= pill.clientWidth;
    });
  };
  const setSidebar = (next: boolean) => {
    if (mode === 'phone') {
      setRoutePanelCollapsed(!next);
      open = next;
      return;
    }
    if (next === open) return;
    open = next;
    renderPill();
    pill.setAttribute('aria-expanded', String(next));
    const instant = reducedMotion();
    if (next) {
      // 1) give the column back (one map resize to the final size), 2) slide the panel in
      app.classList.add('side-entering');
      app.classList.remove('side-closed');
      pill.hidden = true;
      requestAnimationFrame(() => requestAnimationFrame(() => app.classList.remove('side-entering')));
      window.setTimeout(() => sidePanel.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true }), 0);
    } else {
      // 1) slide out over the map, 2) only then take the column away (one map resize)
      app.classList.add('side-leaving');
      const done = () => {
        app.classList.remove('side-leaving');
        app.classList.add('side-closed');
        pill.hidden = false;
        renderPill();
        schedule();
      };
      if (instant) done();
      else window.setTimeout(done, SIDEBAR_TRANSITION_MS);
    }
    schedule();
  };
  pill.addEventListener('click', () => setSidebar(true));

  // ---- arrangement --------------------------------------------------------------------------------------
  const arrange = () => {
    const next = isCompact() ? 'phone' : 'workspace';
    const changed = next !== mode;
    mode = next;
    app.classList.toggle('workspace', mode === 'workspace');
    app.classList.toggle('side-overlay', mode === 'workspace' && !docked());
    root.classList.toggle('dock', mode === 'workspace');
    root.classList.toggle('sheet', mode === 'phone');
    sheet.enable(mode === 'phone' && !graphFocus);
    if (changed) {
      if (mode === 'workspace') {
        sidePanel.append(modeBox);
        routePanel.classList.remove('collapsed');
        setRoutePanelCollapseOverride(() => setSidebar(false));
        app.classList.toggle('side-closed', !open);
        pill.hidden = open;
        if (!open) renderPill();
        body.hidden = false;
      } else {
        body.append(modeBox);
        setRoutePanelCollapseOverride(null);
        app.classList.remove('side-closed', 'side-leaving', 'side-entering');
        pill.hidden = true;
        css.setProperty('--band-h', '0px');
        sheet.layout();
      }
    }
    updateFocus();
    renderPill();
    schedule();
  };
  // ---- graph focus ----------------------------------------------------------------------------------------
  // Phone + the Elevation view: the chart and its card own the app rectangle (the view switch above them leaves it).
  const hasRoute = () => store.get().routes.length > 0 || store.get().routeStatus === 'loading';
  function updateFocus(): void {
    const phone = mode === 'phone' && isCompact();
    const want = phone && expanded();
    const changed = want !== graphFocus;
    graphFocus = want;
    app.classList.toggle('graph-focus', graphFocus);
    gfEmpty.hidden = !(graphFocus && !hasRoute());
    profile.setGraphFocus(graphFocus);
    if (!changed) return;
    sheet.enable(mode === 'phone' && !graphFocus);
    body.scrollTop = 0;
    // the planner is out of view (display: none) behind the chart and keeps its own open/closed state for the return
    if (!graphFocus) {
      setFullscreen(false);
      // the map is back: one valid resize, then padding for the sheet
      requestAnimationFrame(() => {
        deps.getMap()?.resize();
        if (mode === 'phone') sheet.layout();
        schedule();
      });
    }
    schedule();
  }
  window.addEventListener('ep:tab', () => updateFocus());
  const onResize = () => {
    arrange();
    if (mode === 'phone') sheet.layout();
    schedule();
  };
  window.addEventListener('resize', onResize);
  onCompactChange(onResize);
  window.addEventListener('orientationchange', () => window.setTimeout(arrange, 50));
  window.addEventListener('ep:layout', schedule);
  // the menu folded away or came back (src/nav/menuFold.ts): the app box changed height under the fixed sheet
  window.addEventListener('ep:nav-room', () => {
    if (mode === 'phone' && !graphFocus) sheet.layout();
    schedule();
  });
  // the sheet is sized from the planner and its own content, so it follows when either changes height
  const relayout = () => {
    if (mode === 'phone' && !graphFocus) sheet.layout();
    schedule();
  };
  new ResizeObserver(relayout).observe(sidePanel);
  new ResizeObserver(relayout).observe(modeBox); // the sheet opens to its content's height
  new ResizeObserver(relayout).observe(driveBar);
  new ResizeObserver(relayout).observe(driveNotice);
  new ResizeObserver(() => schedule()).observe(root); // the chart band's height is the map's bottom edge
  new MutationObserver(() => schedule()).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  arrange();
  store.subscribe(['mapMode', 'routes', 'routeStatus'], updateFocus);

  // ---- state-driven behaviour ---------------------------------------------------------------------------
  store.subscribe(['slots', 'routes', 'activeRouteIndex', 'units'], renderPill);
  let sheetShown = false;
  store.subscribe(['routes', 'profileStatus', 'routeStatus'], (s) => {
    if (mode !== 'phone') return;
    const has = s.routeStatus === 'loading' || s.routes.length > 0;
    if (has && !sheetShown) {
      sheetShown = true;
      sheet.setSnap('half'); // the sheet opens to its content (at most half the screen)
      setRoutePanelCollapsed(true);
    }
    if (!has) sheetShown = false;
    if (s.routeStatus === 'error') {
      setRoutePanelCollapsed(false);
      sheetShown = false;
    }
  });
  // Driving starts → the planner shrinks to its summary, once (the drive bar's Stop stays in reach in the sheet). GPS
  // updates never touch it, so a planner the driver reopened stays open.
  let wasLive = store.get().liveMode !== 'off';
  store.subscribe(['liveMode'], (s) => {
    const live = s.liveMode !== 'off';
    if (live && !wasLive) {
      if (mode === 'phone') {
        sheet.setSnap('half');
        setSidebar(false);
      } else setRoutePanelCollapsed(true);
    }
    wasLive = live;
    relayout();
  });
  // The Elevation view on a wide screen: the chart band grows over the map (phones use graph focus instead).
  const syncExpanded = () => {
    app.classList.toggle('elev-expanded', expanded());
    schedule();
  };
  syncExpanded();
  store.subscribe(['mapMode'], syncExpanded);

  const setOnline = () => {
    store.set({ online: navigator.onLine });
    offline.hidden = navigator.onLine;
  };
  window.addEventListener('online', setOnline);
  window.addEventListener('offline', setOnline);
  setOnline();

  return {
    mode: () => mode,
    graphFocus: () => graphFocus,
    sidebarOpen: () => open,
    setSidebar: (o) => setSidebar(o),
    mapReady: () => {
      lastBox = '';
      schedule();
    },
  };
}
