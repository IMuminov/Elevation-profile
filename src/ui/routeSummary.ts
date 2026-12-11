// The Route mode card: distance and time, the tolls line, the alternatives, and Share / GPX. Moved out of routePanel.ts.
import type { Store } from '../state/store';
import { rankCandidates } from '../tolls/rank';
import type { TollStore } from '../tolls/state';
import { formatDistance, formatDuration } from '../util/units';
import { h } from './dom';
import { createRouteTools } from './routeTools';
import { tollText } from './tollPanel';

export function createRouteSummary(store: Store, tolls: TollStore): HTMLElement {
  const big = h('p', { class: 'rs-big' });
  const sub = h('p', { class: 'rs-sub' });
  const list = h('div', { class: 'rp-summary', 'aria-live': 'polite' });
  const empty = h('p', { class: 'rp-empty' }, 'Choose a start and destination to see the elevation profile.');
  const root = h('section', { class: 'route-summary', 'aria-label': 'Route' },
    h('h2', { class: 'mode-caption sr-only' }, 'Route'), big, sub, list, createRouteTools(store), empty);

  const render = () => {
    const s = store.get();
    const t = tolls.get();
    const active = s.routes[s.activeRouteIndex];
    const ready = s.routeStatus === 'ready' && !!active;
    empty.hidden = !!(s.slots.start && s.slots.end);
    big.hidden = sub.hidden = !ready;
    if (ready) {
      big.replaceChildren(h('strong', null, formatDistance(active.distance, s.units)), active.duration > 0 ? ` ${formatDuration(active.duration)}` : '');
      const row = rankCandidates(s.routes, t.results, t.free, s.activeRouteIndex, t.settings).rows[s.activeRouteIndex];
      sub.textContent = t.status === 'loading' ? 'Pricing tolls…' : t.status === 'error' || !row ? 'Toll prices unavailable' : `Tolls: ${tollText(row)}`;
    }
    list.replaceChildren();
    if (s.routeStatus === 'loading') list.append(h('div', { class: 'rp-loading' }, 'Finding route…'));
    if (s.routeStatus === 'ready' || (s.routeStatus === 'loading' && s.routes.length)) {
      // alternatives only: a single route is already the big line above
      if (s.routes.length > 1 || s.routeStatus === 'loading') s.routes.forEach((r, i) => {
        const note = [r.provider === 'gpx' ? 'GPX' : '', r.summary ?? ''].filter(Boolean).join(' · ');
        list.append(h('button', { type: 'button', class: 'rp-route', 'aria-pressed': String(i === s.activeRouteIndex), onclick: () => store.set({ activeRouteIndex: i }) },
          h('strong', null, `${formatDistance(r.distance, s.units)} · ${r.duration > 0 ? formatDuration(r.duration) : '—'}`),
          note ? h('span', null, note) : null));
      });
    }
  };
  store.subscribe(['routes', 'routeStatus', 'activeRouteIndex', 'units', 'slots'], render);
  tolls.subscribe(render);
  render();
  return root;
}
