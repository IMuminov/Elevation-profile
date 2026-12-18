import type { Map as MlMap } from 'maplibre-gl';
import { reverseGeocode, formatCoords, type Place } from '../geocode/photon';
import type { SetWaypointDetail } from '../map/inspectPopup';
import type { Store, WaypointSlots } from '../state/store';
import {
  MAX_VIA,
  addViaSlot,
  commitSlots,
  makeWaypoint,
  removeViaSlot,
  setSlot,
  swapSlots,
} from '../state/waypoints';
import type { LngLat } from '../types';
import { h } from './dom';
import { createAppFullscreenButton } from './appFullscreen';
import { icon } from './icons';
import { createSearchBox, type SearchBox } from './searchBox';
import { toast } from './toast';

export interface RoutePanelDeps {
  store: Store;
  /** The map may not exist yet (planner renders before the map loads). */
  getMap(): MlMap | null;
  openSettings(): void;
  /** Ask for the route again after a failed search. */
  retry(): void;
}

const COLLAPSE_KEY = 'ep:routepanel:collapsed';
/** The card's title until both ends of the route are set. */
const PLAN_TITLE = 'Plan a route';
let root_collapse: (c: boolean) => void = () => {};
/** When set (workspace layout), the collapse button hands the sidebar to the layout instead. */
let collapseOverride: (() => void) | null = null;

export function setRoutePanelCollapsed(c: boolean): void {
  root_collapse(c);
}
export function setRoutePanelCollapseOverride(fn: (() => void) | null): void {
  collapseOverride = fn;
}
let root_focus: () => void = () => {};
/** "Plan a route" from a view that has none: the planner opens with its first empty field focused. */
export function focusPlanner(): void {
  root_focus();
}

export function mountRoutePanel(parent: HTMLElement, deps: RoutePanelDeps): HTMLElement {
  const { store } = deps;
  const near = (): LngLat | undefined => {
    const c = deps.getMap()?.getCenter();
    return c ? [c.lng, c.lat] : undefined;
  };

  const boxesEl = h('div', { class: 'rp-boxes' });
  let startBox: SearchBox;
  let endBox: SearchBox;
  let viaBoxes: SearchBox[] = [];
  let viaCount = -1;
  const shown = new Map<SearchBox, string>();

  const select = (role: 'start' | 'via' | 'end', index: number) => (p: Place) =>
    setSlot(store, role, index, makeWaypoint(p.lngLat, p.label));
  const clear = (role: 'start' | 'via' | 'end', index: number) => () => setSlot(store, role, index, null);
  const pick = (role: 'start' | 'via' | 'end', index: number) => () => {
    store.set({ pickTarget: { role, index } });
    toast('Tap the map to set the point (Esc to cancel)');
  };

  const useMyLocation = () => {
    if (!('geolocation' in navigator)) return toast('Geolocation is not available', { type: 'error' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ll: LngLat = [pos.coords.longitude, pos.coords.latitude];
        setSlot(store, 'start', 0, makeWaypoint(ll, formatCoords(ll)));
        void reverseGeocode(ll).then((label) => {
          const cur = store.get().slots.start;
          if (cur && cur.lngLat === ll) setSlot(store, 'start', 0, { ...cur, label });
        });
        const map = deps.getMap();
        if (map) map.easeTo({ center: ll, zoom: Math.max(map.getZoom(), 9) });
      },
      () => toast('Could not get your location (permission denied or timed out)', { type: 'error' }),
      { timeout: 10_000, enableHighAccuracy: true },
    );
  };

  const build = (vias: number) => {
    startBox = createSearchBox({
      label: 'Start',
      placeholder: 'Start (address, place, or lat, lng)',
      role: 'start',
      getNear: near,
      onSelect: select('start', 0),
      onClear: clear('start', 0),
      onPickOnMap: pick('start', 0),
      onUseMyLocation: useMyLocation,
    });
    viaBoxes = Array.from({ length: vias }, (_, i) =>
      createSearchBox({
        label: `Stop ${i + 1}`,
        placeholder: `Stop ${i + 1}`,
        role: 'via',
        getNear: near,
        onSelect: select('via', i),
        onClear: clear('via', i),
        onPickOnMap: pick('via', i),
        onRemove: () => removeViaSlot(store, i),
      }),
    );
    endBox = createSearchBox({
      label: 'End',
      placeholder: 'Destination',
      role: 'end',
      getNear: near,
      onSelect: select('end', 0),
      onClear: clear('end', 0),
      onPickOnMap: pick('end', 0),
    });
    shown.clear();
    boxesEl.replaceChildren(startBox.el, ...viaBoxes.map((b) => b.el), endBox.el);
  };

  const syncValues = (slots: WaypointSlots) => {
    const sync = (box: SearchBox, label: string | undefined) => {
      const want = label ?? '';
      if (shown.get(box) === want) return;
      shown.set(box, want);
      // never overwrite what the user is typing unless a slot was set programmatically
      if (label !== undefined || document.activeElement !== box.input) box.setValue(want);
    };
    sync(startBox, slots.start?.label);
    slots.via.forEach((w, i) => viaBoxes[i] && sync(viaBoxes[i], w?.label));
    sync(endBox, slots.end?.label);
  };

  const renderSlots = () => {
    const slots = store.get().slots;
    if (slots.via.length !== viaCount) {
      viaCount = slots.via.length;
      build(viaCount);
    }
    syncValues(slots);
    addStop.disabled = slots.via.length >= MAX_VIA;
    const short = (l?: string) => (l ? (l.split(',')[0] ?? l) : '…');
    titleEl.textContent = slots.start && slots.end ? `${short(slots.start.label)} → ${short(slots.end.label)}` : PLAN_TITLE;
    renderStart();
  };
  // Start driving (live GPS) once the route's elevation is there; while driving the same button stops it.
  const renderStart = () => {
    const s = store.get();
    const driving = s.liveMode !== 'off';
    startBtn.classList.toggle('primary', !driving);
    startBtn.replaceChildren(icon(driving ? 'stop' : 'play'), driving ? 'Stop' : 'Start driving');
    startBtn.title = driving ? 'Stop live navigation' : s.profile ? 'Start live navigation along this route' : 'Plan a route first';
    startBtn.disabled = !driving && !s.profile;
  };

  const addStop = h(
    'button',
    {
      type: 'button',
      class: 'rp-btn',
      title: 'Add a stop',
      'aria-label': 'Add stop',
      onclick: () => addViaSlot(store),
    },
    icon('plus', 20),
  );
  const swap = h(
    'button',
    {
      type: 'button',
      class: 'rp-btn',
      title: 'Swap start and destination',
      'aria-label': 'Swap start and destination',
      onclick: () => { store.set({ routeSource: { kind: 'user' } }); commitSlots(store, swapSlots(store.get().slots)); },
    },
    icon('swap', 20),
  );
  // No "Route" button: the route is found as soon as both ends are set (src/routing/controller.ts). A failed search says
  // so here, under the stops it was for, with Try again (the planner opens on a failure: src/ui/layout.ts).
  const failed = h('div', { class: 'rp-failed', role: 'alert', hidden: true },
    h('span', null, 'No route found between these places.'),
    h('button', { type: 'button', class: 'rp-btn', onclick: () => deps.retry() }, icon('refresh', 18), 'Try again'));
  const renderFailed = () => { failed.hidden = store.get().routeStatus !== 'error'; };
  const startBtn = h('button', {
    type: 'button',
    class: 'rp-btn primary rp-start',
    onclick: () => window.dispatchEvent(new Event(store.get().liveMode !== 'off' ? 'ep:stop-nav' : 'ep:start-nav')),
  });
  const settingsBtn = h(
    'button',
    {
      type: 'button',
      class: 'rp-icon-btn',
      'aria-label': 'Settings',
      title: 'Settings',
      onclick: () => deps.openSettings(),
    },
    icon('settings'),
  );

  const titleEl = h('span', null, PLAN_TITLE);
  const collapseBtn = h(
    'button',
    {
      type: 'button',
      class: 'rp-icon-btn rp-collapse-btn',
      'aria-expanded': 'true',
      'aria-label': 'Collapse route planner',
      title: 'Collapse',
    },
    icon('chevronUp', 18),
  );
  const setCollapsed = (c: boolean) => {
    root.classList.toggle('collapsed', c);
    collapseBtn.setAttribute('aria-expanded', String(!c));
    collapseBtn.title = c ? 'Expand' : 'Collapse';
    collapseBtn.replaceChildren(icon(c ? 'chevronDown' : 'chevronUp', 18));
    window.dispatchEvent(new Event('ep:layout'));
  };
  const toggleByUser = () => {
    if (collapseOverride) return collapseOverride();
    const c = !root.classList.contains('collapsed');
    setCollapsed(c);
    try {
      localStorage.setItem(COLLAPSE_KEY, c ? '1' : '0');
    } catch {
      /* ignore */
    }
  };
  collapseBtn.addEventListener('click', toggleByUser);
  root_collapse = setCollapsed;
  root_focus = () => {
    setCollapsed(false);
    const sl = store.get().slots;
    const box = !sl.start ? startBox : !sl.end ? endBox : startBox;
    window.setTimeout(() => box.input.focus(), 0);
  };

  const root = h(
    'section',
    { class: 'route-panel', 'aria-label': 'Route planner' },
    h(
      'div',
      { class: 'rp-head' },
      h('span', { class: 'rp-logo', 'aria-hidden': 'true' }, icon('mountain', 18)),
      h('h1', { class: 'rp-title', tabindex: '-1', onclick: () => root.classList.contains('collapsed') && setCollapsed(false) }, titleEl),
      createAppFullscreenButton({ kind: 'icon', cls: 'rp-icon-btn' }),
      settingsBtn,
      collapseBtn,
    ),
    boxesEl,
    failed,
    h('div', { class: 'rp-actions' }, addStop, swap, startBtn),
  );
  parent.append(root);
  try {
    if (localStorage.getItem(COLLAPSE_KEY) === '1') setCollapsed(true);
  } catch {
    /* ignore */
  }
  renderSlots();
  store.subscribe(['slots', 'profile'], renderSlots);
  store.subscribe(['liveMode'], renderStart);
  store.subscribe(['routeStatus'], renderFailed);
  renderFailed();

  window.addEventListener('ep:set-waypoint', (e) => {
    const { role, lngLat } = (e as CustomEvent<SetWaypointDetail>).detail;
    const wp = makeWaypoint(lngLat, formatCoords(lngLat));
    setSlot(store, role, 0, wp);
    // picking a point from the map means the user is planning: show the fields
    const sl = store.get().slots;
    if (!(sl.start && sl.end)) setCollapsed(false);
    void reverseGeocode(lngLat).then((label) => {
      const cur = store.get().slots[role];
      if (cur && cur.id === wp.id) setSlot(store, role, 0, { ...cur, label });
    });
  });
  return root;
}
