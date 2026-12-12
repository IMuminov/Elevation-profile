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
import { mountSplitter } from './splitter';

export interface LayoutDeps {
  uiRoot: HTMLElement;
  routePanel: HTMLElement;
  profile: ProfilePanelHandle;
  strip: HTMLElement;
  /** Route · Elevation · Tolls · Live, shown under the stops card. */
  menu: HTMLElement;
  /** "Live load's route, loaded for you", above the stops card. */
  banner: HTMLElement;
  /** The panel of the current map mode: in the sheet on a phone, in the side panel on a rail. */
  modeBox: HTMLElement;
  store: Store;
  getMap(): MlMap | null;
}

export interface Layout {
  mode(): 'workspace' | 'phone';
  /** Phone + Map + Elevation: the chart owns the whole app rectangle. */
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
 * stay workspace, phones in either orientation are phone):
 *
 * - workspace (≥ WORKSPACE_MIN_WIDTH): sidebar | map over a docked elevation chart, persistent stats strip
 *   below. Below SIDEBAR_DOCK_MIN_WIDTH (narrow Split View) the sidebar floats over the map.
 * - phone: two pages. Map: top route card and a bottom sheet with the panel of the current mode (Route · Tolls · Live),
 *   no chart and no stats strip. Elevation (the shell's tab): the chart takes the whole app rectangle ("graph focus"):
 *   no sheet, strip, overview, legends or map.
 *
 * Panels are re-parented, never re-created, so text, selections, scroll position and the chart survive every
 * rotation, resize, theme switch and sidebar toggle. The map is resized only when its box changes.
 */
export function mountLayout(deps: LayoutDeps): Layout {
  const { uiRoot, routePanel, profile, strip, store, menu, modeBox, banner } = deps;
  const app = uiRoot.parentElement!;
  const mapEl = document.getElementById('map')!;

  const sidePanel = h('div', { class: 'side-panel', 'aria-label': 'Route planning' }, banner, routePanel, menu);
  uiRoot.prepend(sidePanel);
  uiRoot.append(strip);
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

  // Graph focus without a route: one clear way forward (the route is planned on the Map page).
  const gfEmpty = h(
    'div',
    { class: 'gf-empty', hidden: true },
    h(
      'div',
      { class: 'gf-empty-body' },
      icon('mountain', 40),
      h('p', null, 'No route yet'),
      h('button', { type: 'button', class: 'pp-btn primary gf-plan', onclick: () => {
        store.set({ mapMode: 'route' });
        window.dispatchEvent(new CustomEvent('ep:go', { detail: 'map' }));
      } }, icon('route', 18), 'Plan route on the map'),
    ),
  );
  uiRoot.append(gfEmpty);

  const { root, body, parts } = profile;
  const dockParts = [
    parts.status,
    parts.summaryP,
    parts.chartWrap,
    parts.overview,
    parts.legend,
  ].filter((x): x is HTMLElement => x !== null);

  body.append(modeBox);
  const sheet = createBottomSheet(
    root,
    body,
    () => Math.ceil(sidePanel.getBoundingClientRect().bottom),
    () => schedule(),
    // the strip, and the page bar under the app box (the sheet is fixed to the window, the app box is not)
    () => (strip.hidden ? 0 : strip.offsetHeight) + Math.max(0, Math.round(window.innerHeight - app.getBoundingClientRect().bottom)),
  );

  let mode: 'workspace' | 'phone' = 'phone';
  let open = true;
  let graphFocus = false;
  const docked = () => mode === 'workspace' && window.innerWidth >= SIDEBAR_DOCK_MIN_WIDTH;

  // ---- sizing -------------------------------------------------------------------------------------------
  const css = app.style; // on #app: its stylesheet defaults would shadow values set higher up
  app.style.setProperty('--side-ms', `${SIDEBAR_TRANSITION_MS}ms`);
  let raf = 0;
  const apply = () => {
    raf = 0;
    css.setProperty('--strip-h', `${strip.hidden ? 0 : Math.ceil(strip.getBoundingClientRect().height)}px`);
    app.classList.toggle('has-profile', !root.hidden);
    const map = deps.getMap();
    if (!map) return;
    let pad = { top: 0, bottom: 0, left: 0, right: 0 };
    if (graphFocus) return; // the map is hidden and keeps its last padding; the exit recomputes it
    if (store.get().immersive) {
      // nothing covers the map: no padding
    } else if (mode === 'phone') {
      const bottom = root.hidden ? 0 : Math.ceil(sheet.visibleHeight());
      pad = { top: Math.ceil(sidePanel.getBoundingClientRect().bottom), bottom, left: 0, right: 0 };
      css.setProperty('--profile-h', `${bottom}px`);
    } else if (!docked() && open) {
      pad.left = Math.ceil(sidePanel.getBoundingClientRect().right);
    }
    const cur = map.getPadding();
    if (
      cur.top !== pad.top ||
      cur.bottom !== pad.bottom ||
      cur.left !== pad.left ||
      cur.right !== pad.right
    ) {
      map.setPadding(pad);
    }
  };
  function schedule() {
    if (!raf) raf = requestAnimationFrame(apply);
  }
  const splitter = mountSplitter(
    app,
    () => ({ left: mapEl.getBoundingClientRect().left, right: profile.root.getBoundingClientRect().right }),
    () => schedule(),
  );
  uiRoot.append(splitter);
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
    const parts = { start: s.slots.start?.label, end: s.slots.end?.label, facts, distance };
    const full = pillCandidates(parts)[0] ?? '';
    pill.setAttribute('aria-label', `Open route planner: ${both ? full : 'Plan a route'}`);
    // Keep the pill inside the map's box, left of its zoom controls, so it never covers other buttons.
    const mapRect = mapEl.getBoundingClientRect();
    const uiRect = uiRoot.getBoundingClientRect();
    const avail = Math.max(44, mapRect.right - uiRect.left - PILL_LEFT - PILL_RIGHT_CLEARANCE);
    pill.style.maxWidth = `${Math.floor(avail)}px`;
    pill.title = both ? full : '';
    pill.textContent = pickPillText(pillCandidates(parts), (t) => {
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
      window.setTimeout(
        () => sidePanel.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true }),
        0,
      );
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
      body.replaceChildren(...dockParts);
      if (mode === 'workspace') sidePanel.append(modeBox);
      else body.append(modeBox);
      if (mode === 'workspace') {
        routePanel.classList.remove('collapsed');
        setRoutePanelCollapseOverride(() => setSidebar(false));
        app.classList.toggle('side-closed', !open);
        pill.hidden = open;
        if (!open) renderPill();
        body.hidden = false;
      } else {
        setRoutePanelCollapseOverride(null);
        app.classList.remove('side-closed', 'side-leaving', 'side-entering');
        pill.hidden = true;
        sheet.layout();
      }
    }
    updateFocus();
    renderPill();
    schedule();
  };
  // ---- graph focus ----------------------------------------------------------------------------------------
  // Phone + the Map's Elevation view: the chart owns the app rectangle (the corner Map button leaves it).
  const hasRoute = () => store.get().routes.length > 0 || store.get().routeStatus === 'loading';
  function updateFocus(): void {
    const phone = mode === 'phone' && isCompact();
    const want = phone && store.get().mapMode === 'elevation';
    const changed = want !== graphFocus;
    graphFocus = want;
    if (graphFocus && store.get().immersive) store.set({ immersive: false }); // the graph replaces the map
    app.classList.toggle('graph-focus', graphFocus);
    gfEmpty.hidden = !(graphFocus && !hasRoute());
    profile.setGraphFocus(graphFocus);
    if (!changed) return;
    sheet.enable(mode === 'phone' && !graphFocus);
    if (graphFocus) {
      // the planner must not be open behind the chart, and it never takes focus
      setRoutePanelCollapsed(true);
    } else {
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
  // the sheet is sized from the strip and the planner, so it follows when either changes height
  const relayout = () => {
    if (mode === 'phone') sheet.layout();
    schedule();
  };
  new ResizeObserver(relayout).observe(strip);
  new ResizeObserver(relayout).observe(sidePanel);
  new ResizeObserver(relayout).observe(modeBox); // the sheet opens to its content's height
  new MutationObserver(() => schedule()).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  arrange();
  store.subscribe(['mapMode', 'routes', 'routeStatus'], updateFocus);

  // Immersive view (src/map/immersiveControl.ts): only the map; immersive.css hides the rest, the map loses its padding.
  const setImmersive = () => {
    app.classList.toggle('immersive', store.get().immersive);
    schedule();
  };
  store.subscribe(['immersive'], setImmersive);
  setImmersive();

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
  // Driving starts → the Live panel shows and the planner shrinks to its summary, once. GPS updates never touch it, so a
  // planner the driver reopened stays open.
  let wasLive = store.get().liveMode !== 'off';
  store.subscribe(['liveMode'], (s) => {
    const live = s.liveMode !== 'off';
    if (live && !wasLive) {
      // driving: show the Live panel (its Stop button must stay reachable) and shrink the planner to its summary
      // (a phone showing the graph keeps it: the Live panel shows when the driver goes back to the map)
      if (!graphFocus) store.set({ mapMode: 'live' });
      if (mode === 'phone') {
        sheet.setSnap('half');
        setSidebar(false);
      } else setRoutePanelCollapsed(true);
    }
    wasLive = live;
  });
  // Expanded elevation is a tablet layout state (phones show the graph full screen instead).
  app.classList.toggle('elev-expanded', store.get().elevationExpanded);
  store.subscribe(['elevationExpanded'], (s) => {
    app.classList.toggle('elev-expanded', s.elevationExpanded);
    schedule();
  });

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
