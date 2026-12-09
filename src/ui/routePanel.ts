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
import { formatDistance, formatDuration } from '../util/units';
import { h } from './dom';
import { icon } from './icons';
import { createRouteTools } from './routeTools';
import { createSearchBox, type SearchBox } from './searchBox';
import { toast } from './toast';

export interface RoutePanelDeps {
  store: Store;
  /** The map may not exist yet (planner renders before the map loads). */
  getMap(): MlMap | null;
  openSettings(): void;
  /** Opens the Truck fuel page (loaded on demand). */
  openTruck?(): void;
  openFinance?(): void;
  reroute(): void;
  /** shown under the route list (the toll comparison) */
  extra?: HTMLElement;
}

const COLLAPSE_KEY = 'ep:routepanel:collapsed';
let root_collapse: (c: boolean) => void = () => {};
/** When set (workspace layout), the collapse button hands the sidebar to the layout instead. */
let collapseOverride: (() => void) | null = null;

export function setRoutePanelCollapsed(c: boolean): void {
  root_collapse(c);
}
export function setRoutePanelCollapseOverride(fn: (() => void) | null): void {
  collapseOverride = fn;
}

export function mountRoutePanel(parent: HTMLElement, deps: RoutePanelDeps): HTMLElement {
  const { store } = deps;
  const near = (): LngLat | undefined => {
    const c = deps.getMap()?.getCenter();
    return c ? [c.lng, c.lat] : undefined;
  };

  const boxesEl = h('div', { class: 'rp-boxes' });
  const summaryEl = h('div', { class: 'rp-summary', 'aria-live': 'polite' });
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
    titleEl.textContent =
      slots.start && slots.end
        ? `${short(slots.start.label)} → ${short(slots.end.label)}`
        : 'US Elevation Profile';
    emptyEl.hidden = !!(slots.start && slots.end);
    routeBtn.disabled = !(slots.start && slots.end);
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
    icon('plus'),
    'Stop',
  );
  const swap = h(
    'button',
    {
      type: 'button',
      class: 'rp-btn',
      title: 'Swap start and destination',
      onclick: () => commitSlots(store, swapSlots(store.get().slots)),
    },
    icon('swap'),
    'Swap',
  );
  const routeBtn = h(
    'button',
    { type: 'button', class: 'rp-btn primary', onclick: () => deps.reroute() },
    'Route',
  );
  const provider = h(
    'select',
    { 'aria-label': 'Routing profile', class: 'rp-select', title: 'Routing profile' },
    h('option', { value: 'valhalla' }, 'Truck (no key)'),
    h('option', { value: 'ors-hgv' }, 'Truck (ORS)'),
  );
  provider.value = store.get().routingProvider;
  provider.addEventListener('change', () => {
    const v = provider.value === 'ors-hgv' ? 'ors-hgv' : 'valhalla';
    store.set({ routingProvider: v });
    if (v === 'ors-hgv' && !store.get().orsApiKey) {
      toast('Truck routing needs a free OpenRouteService key — add it in Settings', { type: 'info' });
      deps.openSettings();
    }
  });
  store.subscribe(['routingProvider'], (s) => {
    provider.value = s.routingProvider;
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

  const truckBtn = deps.openTruck
    ? h(
        'button',
        {
          type: 'button',
          class: 'rp-icon-btn',
          'aria-label': 'Truck fuel',
          title: 'Truck fuel',
          onclick: () => deps.openTruck?.(),
        },
        icon('truck'),
      )
    : null;

  const financeBtn = deps.openFinance
    ? h(
        'button',
        {
          type: 'button',
          class: 'rp-icon-btn',
          'aria-label': 'Finance',
          title: 'Finance',
          onclick: () => deps.openFinance?.(),
        },
        icon('finance'),
      )
    : null;

  const renderSummary = () => {
    const s = store.get();
    summaryEl.replaceChildren();
    if (s.routeStatus === 'loading') summaryEl.append(h('div', { class: 'rp-loading' }, 'Finding route…'));
    if (s.routeStatus === 'ready' || (s.routeStatus === 'loading' && s.routes.length)) {
      s.routes.forEach((r, i) => {
        summaryEl.append(
          h(
            'button',
            {
              type: 'button',
              class: 'rp-route',
              'aria-pressed': String(i === s.activeRouteIndex),
              onclick: () => store.set({ activeRouteIndex: i }),
            },
            h(
              'strong',
              null,
              `${formatDistance(r.distance, s.units)} · ${r.duration > 0 ? formatDuration(r.duration) : '—'}`,
            ),
            h(
              'span',
              null,
              `${r.provider === 'gpx' ? 'GPX' : 'Truck'}${r.summary ? ` · ${r.summary}` : ''}`,
            ),
          ),
        );
      });
    }
  };

  const titleEl = h('span', null, 'US Elevation Profile');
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
  const emptyEl = h(
    'p',
    { class: 'rp-empty' },
    'Choose a start and destination to see the elevation profile.',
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

  const root = h(
    'section',
    { class: 'route-panel', 'aria-label': 'Route planner' },
    h(
      'div',
      { class: 'rp-head' },
      h('span', { class: 'rp-logo', 'aria-hidden': 'true' }, icon('mountain', 18)),
      h('h1', { class: 'rp-title', onclick: () => root.classList.contains('collapsed') && toggleByUser() }, titleEl),
      truckBtn,
      financeBtn,
      settingsBtn,
      collapseBtn,
    ),
    boxesEl,
    h('div', { class: 'rp-actions' }, addStop, swap, provider, routeBtn),
    createRouteTools(store),
    summaryEl,
    deps.extra ?? null,
    emptyEl,
  );
  parent.append(root);
  try {
    if (localStorage.getItem(COLLAPSE_KEY) === '1') setCollapsed(true);
  } catch {
    /* ignore */
  }
  renderSlots();
  renderSummary();
  store.subscribe(['slots'], renderSlots);
  store.subscribe(['routes', 'routeStatus', 'activeRouteIndex', 'units'], renderSummary);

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
