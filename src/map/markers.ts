import * as maplibregl from 'maplibre-gl';
import { formatCoords, reverseGeocode } from '../geocode/photon';
import type { Store, WaypointSlots } from '../state/store';
import { makeWaypoint, setSlot } from '../state/waypoints';
import type { LngLat, Waypoint } from '../types';
import { h } from '../ui/dom';
import { pickMode } from './inspectPopup';

type Role = 'start' | 'via' | 'end';

interface Entry {
  role: Role;
  index: number;
  wp: Waypoint;
}

function entries(slots: WaypointSlots): Entry[] {
  const out: Entry[] = [];
  if (slots.start) out.push({ role: 'start', index: 0, wp: slots.start });
  slots.via.forEach((wp, index) => wp && out.push({ role: 'via', index, wp }));
  if (slots.end) out.push({ role: 'end', index: 0, wp: slots.end });
  return out;
}

export function mountMarkers(map: maplibregl.Map, store: Store): void {
  const markers = new Map<string, maplibregl.Marker>();

  const labelFor = (e: Entry) => (e.role === 'start' ? 'A' : e.role === 'end' ? 'B' : String(e.index + 1));

  const sync = () => {
    const list = entries(store.get().slots);
    const keep = new Set(list.map((e) => `${e.role}${e.index}:${e.wp.id}`));
    for (const [k, m] of markers) {
      if (!keep.has(k)) {
        m.remove();
        markers.delete(k);
      }
    }
    for (const e of list) {
      const key = `${e.role}${e.index}:${e.wp.id}`;
      const existing = markers.get(key);
      if (existing) {
        existing.setLngLat(e.wp.lngLat);
        continue;
      }
      const el = h(
        'div',
        { class: `wp-marker wp-${e.role}`, title: e.wp.label, 'aria-label': `${e.role} point` },
        labelFor(e),
      );
      const marker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat(e.wp.lngLat)
        .addTo(map);
      marker.on('dragend', () => {
        const ll = marker.getLngLat();
        const lngLat: LngLat = [ll.lng, ll.lat];
        const wp = makeWaypoint(lngLat, formatCoords(lngLat));
        setSlot(store, e.role, e.index, wp);
        void reverseGeocode(lngLat).then((label) => {
          const slots = store.get().slots;
          const cur = e.role === 'via' ? slots.via[e.index] : slots[e.role];
          if (cur && cur.id === wp.id) setSlot(store, e.role, e.index, { ...cur, label });
        });
      });
      markers.set(key, marker);
    }
  };
  store.subscribe(['slots'], sync);
  sync();

  // Pick-on-map mode
  const canvas = map.getCanvas();
  const endPick = () => {
    store.set({ pickTarget: null });
  };
  store.subscribe(['pickTarget'], (s) => {
    pickMode.active = s.pickTarget !== null;
    canvas.style.cursor = s.pickTarget ? 'crosshair' : '';
  });
  map.on('click', (ev) => {
    const target = store.get().pickTarget;
    if (!target) return;
    const lngLat: LngLat = [ev.lngLat.lng, ev.lngLat.lat];
    const wp = makeWaypoint(lngLat, formatCoords(lngLat));
    setSlot(store, target.role, target.index, wp);
    endPick();
    void reverseGeocode(lngLat).then((label) => {
      const slots = store.get().slots;
      const cur = target.role === 'via' ? slots.via[target.index] : slots[target.role];
      if (cur && cur.id === wp.id) setSlot(store, target.role, target.index, { ...cur, label });
    });
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && store.get().pickTarget) endPick();
  });
}
