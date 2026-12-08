import type * as maplibregl from 'maplibre-gl';
import {
  LONG_PRESS_CLICK_SUPPRESS_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
  LONG_PRESS_MS,
} from '../config';

/**
 * Calls `cb` when the user presses and holds on the map without moving or multi-touching.
 * The click the browser emits when the hold is released is swallowed, so it neither closes
 * what `cb` opened nor acts as a tap.
 */
export function onMapLongPress(
  map: maplibregl.Map,
  /** `onRelease`: recognised as the finger/button was lifted (the timer was overdue), not while still held */
  cb: (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent, onRelease: boolean) => void,
): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number; at: number; e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent } | null = null;
  let fired = false;

  // Capture phase on window runs before MapLibre's own click handling.
  window.addEventListener(
    'click',
    (ev) => {
      if (!fired) return;
      fired = false;
      ev.stopPropagation();
      ev.preventDefault();
    },
    true,
  );
  const fire = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent, onRelease = false) => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    start = null;
    fired = true;
    cb(e, onRelease);
  };
  const released = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    // A busy page runs the release before an overdue timer (input beats timers): judge by the time actually held.
    if (timer !== null && start && e.originalEvent.timeStamp - start.at >= LONG_PRESS_MS) fire(start.e, true);
    else cancel();
    if (fired) setTimeout(() => (fired = false), LONG_PRESS_CLICK_SUPPRESS_MS);
  };

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    start = null;
  };
  const begin = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    cancel();
    fired = false;
    if ('touches' in e.originalEvent && e.originalEvent.touches.length > 1) return;
    if ('button' in e.originalEvent && e.originalEvent.button !== 0) return;
    start = { x: e.point.x, y: e.point.y, at: e.originalEvent.timeStamp, e };
    timer = setTimeout(() => fire(e), LONG_PRESS_MS);
  };
  const moved = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    if (!start) return;
    if (Math.hypot(e.point.x - start.x, e.point.y - start.y) > LONG_PRESS_MOVE_TOLERANCE_PX) cancel();
  };

  map.on('mousedown', begin);
  map.on('touchstart', begin);
  map.on('mousemove', moved);
  map.on('touchmove', moved);
  map.on('mouseup', released);
  map.on('touchend', released);
  // Stop the browser's own long-press menu from appearing over the popup.
  map.getCanvasContainer().addEventListener('contextmenu', (ev) => {
    if (fired) ev.preventDefault();
  });
  for (const ev of [
    'touchcancel',
    'dragstart',
    'zoomstart',
    'rotatestart',
    'pitchstart',
  ] as const) {
    map.on(ev, cancel);
  }
}
