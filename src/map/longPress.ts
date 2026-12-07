import type * as maplibregl from 'maplibre-gl';
import { LONG_PRESS_MOVE_TOLERANCE_PX, LONG_PRESS_MS } from '../config';

/** Calls `cb` when the user presses and holds on the map without moving or multi-touching. */
export function onMapLongPress(
  map: maplibregl.Map,
  cb: (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => void,
): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number } | null = null;

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    start = null;
  };
  const begin = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    cancel();
    if ('touches' in e.originalEvent && e.originalEvent.touches.length > 1) return;
    if ('button' in e.originalEvent && e.originalEvent.button !== 0) return;
    start = { x: e.point.x, y: e.point.y };
    timer = setTimeout(() => {
      timer = null;
      cb(e);
    }, LONG_PRESS_MS);
  };
  const moved = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    if (!start) return;
    if (Math.hypot(e.point.x - start.x, e.point.y - start.y) > LONG_PRESS_MOVE_TOLERANCE_PX) cancel();
  };

  map.on('mousedown', begin);
  map.on('touchstart', begin);
  map.on('mousemove', moved);
  map.on('touchmove', moved);
  for (const ev of [
    'mouseup',
    'touchend',
    'touchcancel',
    'dragstart',
    'zoomstart',
    'rotatestart',
    'pitchstart',
  ] as const) {
    map.on(ev, cancel);
  }
}
