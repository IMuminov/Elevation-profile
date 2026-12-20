// The card of the current view: the Route card or the Elevation card. Both are built once and only shown or hidden
// here; the box itself is moved by layout.ts (phone: into the sheet or under the chart, wider: into the side panel).
import type { MapMode, Store } from '../state/store';
import { h } from './dom';
import { focusPlanner } from './routePanel';
import { chooseMapMode } from './mapMenu';

/** What the Elevation view says with no route, and the one way forward. */
export const NEEDS_ROUTE = 'Plan a route to see its climbs, descents and steep grades.';

export function planRoute(store: Store): void {
  chooseMapMode(store, 'route');
  focusPlanner();
}

export function createModeBox(store: Store, cards: Record<MapMode, HTMLElement>): HTMLElement {
  const sections = (Object.keys(cards) as MapMode[]).map((m) => ({ m, el: h('div', { class: 'mode-card', 'data-mode': m }, cards[m]) }));
  const box = h('div', { class: 'mode-box' }, ...sections.map((s) => s.el));
  const sync = () => {
    const cur = store.get().mapMode;
    for (const sec of sections) sec.el.hidden = sec.m !== cur;
  };
  store.subscribe(['mapMode'], sync);
  sync();
  return box;
}
