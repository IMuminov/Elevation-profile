// Pilot / Flying J truck stops along the selected route, as map pins; a heart on the ones the owner filled up at
// (src/stops/truckStops.ts matches the fill-ups). Tapping a pin shows the stop, where it is on the route and the visits.
import * as maplibregl from 'maplibre-gl';
import { TRUCK_STOPS } from '../config';
import { whenLabel } from '../fuel/fillups';
import { sharedFillups, type FillupStore } from '../fuel/fillupStore';
import type { Store } from '../state/store';
import { createStopsLoader, type StopsLoader } from '../stops/load';
import { stopKey, stopsAlongRoute, visitedStops, type StopOnRoute, type StopVisits, type TruckStop } from '../stops/truckStops';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import { formatDistance } from '../util/units';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEART = 'M12 21s-7.5-4.6-9.6-9.2C.9 8.6 2.8 5 6.3 5c2 0 3.4 1.1 4.2 2.4h3C14.3 6.1 15.7 5 17.7 5c3.5 0 5.4 3.6 3.9 6.8C19.5 16.4 12 21 12 21z';

function heart(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'stop-heart');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', HEART);
  svg.append(path);
  return svg;
}


function pin(on: StopOnRoute, visits: StopVisits | undefined, onOpen: () => void): HTMLButtonElement {
  const s = on.stop;
  const label = `${s.name}${s.ref ? ` #${s.ref}` : ''}, ${s.city} ${s.state}${visits ? ', favorite: you filled up here' : ''}`;
  const btn = h(
    'button',
    { type: 'button', class: `stop-pin stop-${s.brand}${visits ? ' is-fav' : ''}`, 'aria-label': label, title: label },
    h('span', { class: 'stop-badge' }, s.brand === 'pilot' ? 'P' : 'FJ'),
  );
  if (visits) btn.append(heart());
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    onOpen();
  });
  return btn;
}

function card(on: StopOnRoute, visits: StopVisits | undefined, store: Store): HTMLElement {
  const s = on.stop;
  const units = store.get().units;
  const where = [s.street, [s.city, s.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  const off = on.offM < 150 ? 'on the route' : `${formatDistance(on.offM, units)} off the route`;
  const body = h(
    'div',
    { class: 'stop-popup' },
    h('div', { class: 'stop-popup-title' }, `${s.name}${s.ref ? ` #${s.ref}` : ''}`),
    where ? h('div', { class: 'stop-popup-addr' }, where) : null,
    h('div', { class: 'stop-popup-route' }, `${formatDistance(on.alongM, units)} from the start, ${off}`),
  );
  if (visits) {
    body.append(
      h(
        'div',
        { class: 'stop-popup-fav' },
        heart(),
        `Favorite: filled up here ${visits.count === 1 ? 'once' : `${visits.count} times`}, last ${whenLabel(visits.last)}`,
      ),
    );
  }
  return body;
}

export interface StopsLayerDeps {
  fillups?: FillupStore;
  load?: StopsLoader;
}

export function mountStopsLayer(map: maplibregl.Map, store: Store, deps: StopsLayerDeps = {}): void {
  const fillups = deps.fillups ?? sharedFillups();
  const load = deps.load ?? createStopsLoader();
  const markers: maplibregl.Marker[] = [];
  let popup: maplibregl.Popup | null = null;
  let all: TruckStop[] | null = null;
  let failed = false;
  let gen = 0;

  const clear = () => {
    for (const m of markers) m.remove();
    markers.length = 0;
    popup?.remove();
    popup = null;
  };

  const draw = () => {
    const s = store.get();
    const route = s.routes[s.activeRouteIndex];
    clear();
    if (!route || !all) return;
    const along = stopsAlongRoute(route.coordinates, all, TRUCK_STOPS.corridorM);
    if (!along.length) return;
    const visits = visitedStops(all, fillups.all(), TRUCK_STOPS.fillupMatchM);
    // favorites drawn last, so they sit on top where pins overlap
    const ordered = [...along].sort((a, b) => Number(visits.has(stopKey(a.stop))) - Number(visits.has(stopKey(b.stop))));
    for (const on of ordered) {
      const v = visits.get(stopKey(on.stop));
      const open = () => {
        popup?.remove();
        popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '280px', offset: 18 })
          .setLngLat(on.stop.lngLat)
          .setDOMContent(card(on, v, store))
          .addTo(map);
      };
      markers.push(new maplibregl.Marker({ element: pin(on, v, open) }).setLngLat(on.stop.lngLat).addTo(map));
    }
  };

  const update = () => {
    const s = store.get();
    if (!s.routes[s.activeRouteIndex]) return clear();
    if (all) return draw();
    const my = ++gen;
    load().then(
      (stops) => {
        all = stops;
        if (my === gen) draw();
      },
      () => {
        if (failed) return;
        failed = true; // once per session: the route itself is fine without the pins
        toast('Pilot / Flying J stops could not be loaded', { type: 'error' });
      },
    );
  };

  store.subscribe(['routes', 'activeRouteIndex', 'units'], update);
  fillups.subscribe(() => {
    if (all) draw();
  });
  update();
}
