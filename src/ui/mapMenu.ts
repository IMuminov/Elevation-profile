// Route · Elevation · Tolls · Live: which view the Map page shows. One control, the same on every screen: chips on a
// phone (also over the full-screen graph), a 4-column segmented control on the rail (see nav.css / workspace.css). The
// choice is `store.mapMode`, and it means the same everywhere: Elevation puts the chart in the main area (over the map),
// the other three show the map with their panel. Nothing else switches between the map and the chart.
import { MAP_MODES, type MapMode, type Store } from '../state/store';
import { h } from './dom';

/** Set when the user picks a mode themselves: from then on the app never chooses one for them. */
export const MODE_CHOSEN_KEY = 'ep:mapmode:chosen';

export const MODE_LABELS: Record<MapMode, string> = { route: 'Route', elevation: 'Elevation', tolls: 'Tolls', live: 'Live' };

/** The user picks a view (the menu, the chart's own Expand / Show map button, the Map item re-tapped). */
export function chooseMapMode(store: Store, m: MapMode): void {
  try { localStorage.setItem(MODE_CHOSEN_KEY, '1'); } catch { /* storage unavailable */ }
  store.set({ mapMode: m });
}

// the last view that shows the map, so leaving Elevation returns to it
let lastMapView: Exclude<MapMode, 'elevation'> = 'route';

/** The view the map comes back in when Elevation is left: Live while driving, else the last map view. */
export function mapViewToReturnTo(store: Store): Exclude<MapMode, 'elevation'> {
  return store.get().liveMode !== 'off' ? 'live' : lastMapView;
}

export function createMapMenu(store: Store): HTMLElement {
  const buttons = new Map<MapMode, HTMLButtonElement>();
  for (const m of MAP_MODES) {
    buttons.set(m, h('button', { type: 'button', class: 'mm-btn', 'aria-pressed': 'false', 'data-mode': m, onclick: () => chooseMapMode(store, m) }, MODE_LABELS[m]));
  }
  const root = h('div', { class: 'map-menu', role: 'group', 'aria-label': 'Map view' }, ...buttons.values());
  const sync = () => {
    const cur = store.get().mapMode;
    if (cur !== 'elevation') lastMapView = cur;
    for (const [m, b] of buttons) b.setAttribute('aria-pressed', String(m === cur));
  };
  store.subscribe(['mapMode'], sync);
  sync();
  return root;
}
