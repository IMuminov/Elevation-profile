import * as maplibregl from 'maplibre-gl';
import { sampleElevation } from '../elevation/sampler';
import { tileCache } from '../elevation/tileCache';
import type { LngLat } from '../types';
import { LONG_PRESS_CLICK_GUARD_MS } from '../config';
import { h } from '../ui/dom';
import { onMapLongPress } from './longPress';
import { formatElevation } from '../util/units';

export type WaypointRole = 'start' | 'end';
export interface SetWaypointDetail {
  role: WaypointRole;
  lngLat: LngLat;
}

/** Hook for later phases: while true, map clicks do not open the inspect popup. */
export const pickMode = { active: false };

export function mountInspectPopup(map: maplibregl.Map): void {
  let popup: maplibregl.Popup | null = null;
  // Releasing a long press is followed by a click (and, on touch, emulated mouse events) that must not
  // close the popup it just opened; any later tap on the map does close it.
  let held = false;
  let releasedAt = -Infinity;
  const release = () => {
    if (held) releasedAt = performance.now();
    held = false;
  };
  map.on('mouseup', release);
  map.on('touchend', release);
  map.on('click', () => {
    if (performance.now() - releasedAt > LONG_PRESS_CLICK_GUARD_MS) popup?.remove();
  });
  onMapLongPress(map, (e, onRelease) => {
    if (pickMode.active) return;
    // recognised on release: the pointer is already up, so the guard starts now
    if (onRelease) releasedAt = performance.now();
    else held = true;
    const lngLat: LngLat = [e.lngLat.lng, e.lngLat.lat];
    popup?.remove();
    const elev = h('div', { class: 'inspect-elev' }, 'Elevation: …');
    const emit = (role: WaypointRole) => {
      window.dispatchEvent(
        new CustomEvent<SetWaypointDetail>('ep:set-waypoint', { detail: { role, lngLat } }),
      );
      popup?.remove();
    };
    const body = h(
      'div',
      { class: 'inspect-popup' },
      elev,
      h('div', { class: 'inspect-coords' }, `${lngLat[1].toFixed(5)}, ${lngLat[0].toFixed(5)}`),
      h(
        'div',
        { class: 'inspect-actions' },
        h('button', { type: 'button', onclick: () => emit('start') }, 'Route from here'),
        h('button', { type: 'button', onclick: () => emit('end') }, 'Route to here'),
      ),
    );
    popup = new maplibregl.Popup({ closeButton: true, closeOnClick: false, maxWidth: '260px' })
      .setLngLat(e.lngLat)
      .setDOMContent(body)
      .addTo(map);
    const z = Math.max(8, Math.min(13, Math.round(map.getZoom())));
    sampleElevation(lngLat, z, tileCache).then(
      (m) => {
        elev.textContent = Number.isNaN(m)
          ? 'Elevation: unavailable'
          : `Elevation: ${formatElevation(m, 'imperial')} / ${formatElevation(m, 'metric')}`;
      },
      () => {
        elev.textContent = 'Elevation: unavailable';
      },
    );
  });
}
