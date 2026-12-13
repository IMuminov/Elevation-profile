// The panel of the current map view. The four cards are built once and only shown/hidden here; the box itself is moved
// by layout.ts (phone: into the sheet, rail: into the side panel under the menu). Elevation, Tolls and Live have nothing
// to show without a route: they all say so the same way, with the one way forward.
import type { MapMode, Store } from '../state/store';
import { h } from './dom';
import { icon } from './icons';
import { chooseMapMode } from './mapMenu';
import { focusPlanner } from './routePanel';

export type ModeCards = Record<MapMode, HTMLElement[]>;

/** What each view shows once there is a route (the Route view has its own empty state, src/ui/routeSummary.ts). */
export const NEEDS_ROUTE: Record<Exclude<MapMode, 'route'>, string> = {
  elevation: 'Plan a route to see its climbs, descents and steep grades.',
  tolls: 'Plan a route to see its tolls and compare toll-free options.',
  live: 'Plan a route, then start driving or simulate the drive.',
};

export function planRoute(store: Store): void {
  chooseMapMode(store, 'route');
  focusPlanner();
}

export function createModeBox(store: Store, cards: ModeCards): HTMLElement {
  const sections = (Object.keys(cards) as MapMode[]).map((m) => {
    const content = h('div', { class: 'mode-content' }, ...cards[m]);
    const empty = m === 'route' ? null : h('div', { class: 'mode-empty', hidden: true },
      h('p', null, NEEDS_ROUTE[m]),
      h('button', { type: 'button', class: 'rp-btn primary', onclick: () => planRoute(store) }, icon('route', 18), 'Plan a route'));
    return { m, content, empty, el: h('div', { class: 'mode-card', 'data-mode': m }, empty, content) };
  });
  const box = h('div', { class: 'mode-box' }, ...sections.map((s) => s.el));
  const sync = () => {
    const s = store.get();
    const cur = s.mapMode;
    const none = s.routes.length === 0 && s.routeStatus !== 'loading' && s.liveMode === 'off';
    for (const sec of sections) {
      sec.el.hidden = sec.m !== cur;
      if (sec.empty) {
        sec.empty.hidden = !none;
        sec.content.hidden = none;
      }
    }
    document.getElementById('app')?.setAttribute('data-map-mode', cur);
  };
  store.subscribe(['mapMode', 'routes', 'routeStatus', 'liveMode'], sync);
  sync();
  return box;
}
