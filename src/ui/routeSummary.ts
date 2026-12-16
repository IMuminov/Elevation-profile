// The Route view's card: distance and time, the fuel line (src/fuel/routeFuelSource.ts), the tolls line, the alternatives, and Share / GPX. Every state says what to
// do next: no route yet (enter both ends, or open a GPX), finding one, or the route itself. A failed search is told in the
// planner, beside the stops it was for (src/ui/routePanel.ts).
import type { RouteFuelSource } from '../fuel/routeFuelSource';
import type { Store } from '../state/store';
import { rankCandidates } from '../tolls/rank';
import type { TollStore } from '../tolls/state';
import { formatDistance, formatDuration } from '../util/units';
import { h } from './dom';
import { createRouteTools } from './routeTools';
import { tollText } from './tollPanel';

export const NO_ROUTE_TEXT = 'Enter a start and a destination above. The route is found as soon as both are set.';

export function createRouteSummary(store: Store, tolls: TollStore, fuel?: RouteFuelSource): HTMLElement {
  const big = h('p', { class: 'rs-big' });
  const fuelText = h('span', { class: 'rs-fuel-text' });
  const fuelNote = h('small', { class: 'rs-note' });
  const fuelLine = h('p', { class: 'rs-fuel', hidden: true }, fuelText, fuelNote);
  const sub = h('p', { class: 'rs-sub' });
  const list = h('div', { class: 'rp-summary', 'aria-live': 'polite' });
  const empty = h('p', { class: 'rp-empty' }, NO_ROUTE_TEXT);
  const root = h('section', { class: 'route-summary', 'aria-label': 'Route' },
    h('h2', { class: 'mode-caption sr-only' }, 'Route'), big, fuelLine, sub, list, empty, createRouteTools(store));

  const render = () => {
    const s = store.get();
    const t = tolls.get();
    const active = s.routes[s.activeRouteIndex];
    const ready = s.routeStatus === 'ready' && !!active;
    empty.hidden = !!(s.slots.start && s.slots.end) || s.routes.length > 0;
    big.hidden = sub.hidden = !ready;
    if (!ready) fuelLine.hidden = true;
    if (ready) {
      big.replaceChildren(h('strong', null, formatDistance(active.distance, s.units)), active.duration > 0 ? ` ${formatDuration(active.duration)}` : '');
      const row = rankCandidates(s.routes, t.results, t.free, s.activeRouteIndex, t.settings, fuel?.gallons).rows[s.activeRouteIndex];
      const f = fuel?.line(active.distance) ?? null;
      fuelLine.hidden = !f;
      if (f) { fuelLine.dataset.forecastId=f.forecastId ?? ''; fuelText.textContent = f.text; fuelNote.textContent = f.note; }
      sub.textContent = t.status === 'loading' ? 'Pricing tolls…' : t.status === 'error' || !row ? 'Toll prices unavailable' : `Tolls: ${tollText(row)}`;
    }
    list.replaceChildren();
    if (s.routeStatus === 'loading') list.append(h('div', { class: 'rp-loading' }, 'Finding route…'));
    if (s.routeStatus === 'ready' || (s.routeStatus === 'loading' && s.routes.length)) {
      // alternatives only: a single route is already the big line above
      if (s.routes.length > 1 || s.routeStatus === 'loading') {
        if (s.routes.length > 1) list.append(h('p', { class: 'rs-alt-title' }, 'Choose a route'));
        s.routes.forEach((r, i) => {
          const gallons = fuel?.gallons?.(r);
          const note = [gallons ? `${gallons.toFixed(1)} gal` : '',r.provider === 'gpx' ? 'GPX' : '', r.summary ?? ''].filter(Boolean).join(' · ');
          list.append(h('button', { type: 'button', class: 'rp-route', 'aria-pressed': String(i === s.activeRouteIndex), onclick: () => store.set({ activeRouteIndex: i }) },
            h('strong', null, `${formatDistance(r.distance, s.units)} · ${r.duration > 0 ? formatDuration(r.duration) : '—'}`),
            note ? h('span', null, note) : null));
        });
      }
    }
  };
  store.subscribe(['routes', 'routeStatus', 'activeRouteIndex', 'units', 'slots'], render);
  tolls.subscribe(render);
  fuel?.subscribe(render);
  render();
  return root;
}
