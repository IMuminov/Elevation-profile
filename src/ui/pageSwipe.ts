import { NATIVE } from '../config';
import { pageSwipeStep } from './nativeLogic';

export interface PageSwipeOptions {
  /** Whether a swipe turns the page now (the view shown, nothing on top). */
  enabled?(): boolean;
  /** -1: the finger went left to right (the previous one); 1: right to left (the next one). */
  turn(step: -1 | 1): void;
}

/** A start here is the element's own gesture (a chart's cursor, a text field). */
const OWN = 'input, textarea, select, [contenteditable], [data-no-swipe]';

function scrollsSideways(from: Element, root: HTMLElement): boolean {
  for (let n: Element | null = from; n && n !== root; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1) {
      const o = getComputedStyle(n).overflowX;
      if (o === 'auto' || o === 'scroll') return true;
    }
  }
  return false;
}

/**
 * A one-finger side swipe across `el` turns the page, as on a phone's own screens. Touch only (a mouse drag selects
 * text). A start within the left edge is left to the stack's back swipe; a start on a row that scrolls sideways or on
 * a chart's cursor is left to them. Vertical scrolling is untouched; a clearly sideways move is kept from the
 * browser's own swipe navigation. The move and the end are read on the touched element itself: the page may redraw
 * during the swipe, and a touch keeps its first target even once that is out of the page.
 */
export function attachPageSwipe(el: HTMLElement, opts: PageSwipeOptions): void {
  el.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || (opts.enabled && !opts.enabled())) return;
    const target = e.target instanceof HTMLElement || e.target instanceof SVGElement ? e.target : null;
    if (!target || target.closest(OWN) || scrollsSideways(target, el)) return;
    const t = e.touches[0]!;
    if (t.clientX - el.getBoundingClientRect().left < NATIVE.edgeSwipeStartPx) return;
    const x0 = t.clientX, y0 = t.clientY, t0 = e.timeStamp;
    let x = x0, y = y0;
    const move = (ev: Event): void => {
      const m = ev as TouchEvent;
      if (m.touches.length !== 1) return done();
      x = m.touches[0]!.clientX; y = m.touches[0]!.clientY;
      const dx = Math.abs(x - x0);
      if (m.cancelable && dx > 10 && dx > NATIVE.pageSwipeRatio * Math.abs(y - y0)) m.preventDefault();
    };
    const end = (ev: Event): void => {
      done();
      const step = pageSwipeStep(x - x0, y - y0, ev.timeStamp - t0);
      if (step !== 0 && (!opts.enabled || opts.enabled())) opts.turn(step);
    };
    const done = (): void => {
      target.removeEventListener('touchmove', move);
      target.removeEventListener('touchend', end);
      target.removeEventListener('touchcancel', done);
    };
    target.addEventListener('touchmove', move, { passive: false });
    target.addEventListener('touchend', end, { passive: true });
    target.addEventListener('touchcancel', done, { passive: true });
  }, { passive: true });
}
