// Route · Elevation · Tolls · Live: which panel the Map page shows. Phone: chips under the stops card; rail: a 4-column
// segmented control (see nav.css / workspace.css). The choice is `store.mapMode`.
import { MAP_MODES, type MapMode, type Store } from '../state/store';
import { h } from './dom';

export const MODE_LABELS: Record<MapMode, string> = { route: 'Route', elevation: 'Elevation', tolls: 'Tolls', live: 'Live' };

export function createMapMenu(store: Store): HTMLElement {
  const buttons = new Map<MapMode, HTMLButtonElement>();
  for (const m of MAP_MODES) {
    buttons.set(m, h('button', { type: 'button', class: 'mm-btn', 'aria-pressed': 'false', 'data-mode': m, onclick: () => store.set({ mapMode: m }) }, MODE_LABELS[m]));
  }
  const root = h('div', { class: 'map-menu', role: 'group', 'aria-label': 'Map view' }, ...buttons.values());
  const sync = () => {
    const cur = store.get().mapMode;
    for (const [m, b] of buttons) b.setAttribute('aria-pressed', String(m === cur));
  };
  store.subscribe(['mapMode'], sync);
  sync();
  return root;
}
