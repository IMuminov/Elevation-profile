// Route · Elevation: the Map page's two views, one switch, in the same place on every screen. Route is the map with the
// route's card (miles, time, fuel, tolls, the other routes); Elevation puts the chart in the main area with the climbs
// under it. The choice is `store.mapMode`. Driving is not a view: it is a state both views show (src/ui/driveBar.ts).
import { MAP_MODES, type MapMode, type Store } from '../state/store';
import { h } from './dom';
import { icon, type IconName } from './icons';

export const MODE_LABELS: Record<MapMode, string> = { route: 'Route', elevation: 'Elevation' };
const MODE_ICONS: Record<MapMode, IconName> = { route: 'route', elevation: 'mountain' };

/** The user picks a view (the switch, the chart's own Expand / Show map button, the Map item re-tapped). */
export function chooseMapMode(store: Store, m: MapMode): void {
  store.set({ mapMode: m });
}

export function createMapMenu(store: Store): HTMLElement {
  const buttons = new Map<MapMode, HTMLButtonElement>();
  for (const m of MAP_MODES) {
    buttons.set(m, h('button', { type: 'button', class: 'mm-btn', 'aria-pressed': 'false', 'data-mode': m, onclick: () => chooseMapMode(store, m) },
      h('span', { class: 'mm-in' }, icon(MODE_ICONS[m], 18), MODE_LABELS[m])));
  }
  const root = h('div', { class: 'map-menu', role: 'group', 'aria-label': 'Map view' }, ...buttons.values());
  const sync = () => {
    const cur = store.get().mapMode;
    root.style.setProperty('--seg-at', String(MAP_MODES.indexOf(cur))); // the thumb slides there (mappage.css)
    for (const [m, b] of buttons) b.setAttribute('aria-pressed', String(m === cur));
    document.getElementById('app')?.setAttribute('data-map-mode', cur);
  };
  store.subscribe(['mapMode'], sync);
  sync();
  return root;
}
