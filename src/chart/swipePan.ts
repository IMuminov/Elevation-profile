import {
  CHART_FLING_MIN_PX_PER_MS,
  CHART_FLING_TAU_MS,
  CHART_SCRUB_HOLD_MS,
  CHART_SWIPE_SLOP_PX,
} from '../config';
import { decayVelocity, panWindow } from './chartMath';

/**
 * Touch and trackpad gestures on the main profile chart.
 *
 * Normal mode: a horizontal finger drag scrubs the cursor (as before).
 * Swipe mode (elevation expanded) with a zoomed-in range: a one-finger horizontal swipe pans the visible range,
 * the profile following the finger, and a quick release keeps it gliding. Press and hold, then drag, scrubs the
 * cursor instead. With the whole route in view there is nothing to pan, so a drag scrubs. A horizontal trackpad
 * scroll pans too.
 */
export interface SwipeTarget {
  /** the plot overlay that receives the touches */
  over: HTMLElement;
  /** swipe-to-pan is on (the chart is expanded) */
  enabled(): boolean;
  /** visible range in meters */
  getWindow(): [number, number];
  setWindow(startM: number, endM: number): void;
  /** route length in meters */
  total(): number;
  /** put the chart cursor at x (px from the overlay's left edge) */
  scrubTo(x: number): void;
  /** a finger came down on the chart */
  onTouch?(): void;
}

export interface SwipeHandle {
  /** stop a running fling */
  stop(): void;
}

type Mode = 'pending' | 'pan' | 'scrub' | 'none';

export function attachSwipe(t: SwipeTarget): SwipeHandle {
  const { over } = t;
  let mode: Mode = 'none';
  let start = { x: 0, y: 0 };
  let lastX = 0;
  let samples: { x: number; t: number }[] = [];
  let hold: ReturnType<typeof setTimeout> | undefined;
  let raf = 0;

  const localX = (clientX: number) => {
    const r = over.getBoundingClientRect();
    return Math.min(Math.max(clientX - r.left, 0), r.width);
  };
  const canPan = () => {
    if (!t.enabled()) return false;
    const [s, e] = t.getWindow();
    return e - s < t.total() - 1;
  };
  /** pan by dx px; false when the range could not move (route start/end reached) */
  const panBy = (dx: number): boolean => {
    const [s, e] = t.getWindow();
    const [a, b] = panWindow(s, e, dx, over.clientWidth, t.total());
    if (Math.abs(a - s) < 1e-6) return false;
    t.setWindow(a, b);
    return true;
  };
  const clearHold = () => {
    if (hold !== undefined) clearTimeout(hold);
    hold = undefined;
  };
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const fling = (v0: number) => {
    let v = v0;
    let prev = performance.now();
    const step = (now: number) => {
      const dt = Math.min(64, now - prev);
      prev = now;
      if (!panBy(v * dt)) return stop();
      v = decayVelocity(v, dt, CHART_FLING_TAU_MS);
      if (Math.abs(v) < CHART_FLING_MIN_PX_PER_MS) return stop();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  over.addEventListener(
    'touchstart',
    (e) => {
      stop();
      clearHold();
      const p = e.touches[0];
      if (!p || e.touches.length > 1) {
        mode = 'none';
        return;
      }
      start = { x: p.clientX, y: p.clientY };
      lastX = p.clientX;
      samples = [{ x: p.clientX, t: e.timeStamp }];
      t.onTouch?.();
      t.scrubTo(localX(p.clientX));
      if (canPan()) {
        mode = 'pending';
        hold = setTimeout(() => {
          if (mode === 'pending') mode = 'scrub';
        }, CHART_SCRUB_HOLD_MS);
      } else mode = 'scrub';
    },
    { passive: true },
  );

  over.addEventListener(
    'touchmove',
    (e) => {
      const p = e.touches[0];
      if (!p || mode === 'none') return;
      const dx = p.clientX - start.x;
      const dy = p.clientY - start.y;
      if (mode === 'pending') {
        if (Math.hypot(dx, dy) < CHART_SWIPE_SLOP_PX) return;
        clearHold();
        mode = Math.abs(dx) >= Math.abs(dy) ? 'pan' : 'none';
        if (mode === 'none') return;
      }
      if (mode === 'scrub') {
        // horizontal drags scrub; a vertical one is left to the page
        if (Math.abs(dx) < Math.abs(dy)) return;
        if (e.cancelable) e.preventDefault();
        t.scrubTo(localX(p.clientX));
        return;
      }
      // pan: the profile follows the finger
      if (e.cancelable) e.preventDefault();
      panBy(p.clientX - lastX);
      lastX = p.clientX;
      samples.push({ x: p.clientX, t: e.timeStamp });
      while (samples.length > 2 && e.timeStamp - samples[0]!.t > 100) samples.shift();
      t.scrubTo(localX(p.clientX));
    },
    { passive: false },
  );

  const end = (e: TouchEvent) => {
    clearHold();
    if (mode === 'pan') {
      const a = samples[0];
      const b = samples.at(-1);
      // a finger that rested before lifting does not fling
      if (a && b && b.t > a.t && e.timeStamp - b.t < 50) {
        const v = (b.x - a.x) / (b.t - a.t);
        if (Math.abs(v) >= CHART_FLING_MIN_PX_PER_MS * 4) fling(v);
      }
    }
    mode = 'none';
  };
  over.addEventListener('touchend', end);
  over.addEventListener('touchcancel', end);

  // trackpad / horizontal wheel
  over.addEventListener(
    'wheel',
    (e) => {
      if (!canPan() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      stop();
      panBy(-e.deltaX * (e.deltaMode === 1 ? 16 : 1));
    },
    { passive: false },
  );

  return { stop };
}
