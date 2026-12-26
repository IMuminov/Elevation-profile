import { speedOf, swipeAxis } from './motionMath';

export interface SwipeEnd { dx: number; dy: number; ms: number; v: number }
export interface SideSwipe {
  /** A finger is down at `x` px from the element's left edge: is it this swipe's? */
  start(target: Element, x: number): boolean;
  /** It moves sideways: -1 to the right, 1 to the left. False leaves it to others. */
  begin(dir: -1 | 1): boolean;
  move(dx: number): void;
  end(e: SwipeEnd): void;
  /** Taken away (a second finger, the system). */
  cancel(): void;
}

/** A start here is the element's own gesture (a chart's cursor, a text field). */
const OWN = 'input, textarea, select, [contenteditable], [data-no-swipe]';

export function ownsTouch(from: Element, root: HTMLElement): boolean {
  if (from.closest(OWN)) return true;
  for (let n: Element | null = from; n && n !== root; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1) {
      const o = getComputedStyle(n).overflowX;
      if (o === 'auto' || o === 'scroll') return true;
    }
  }
  return false;
}

/**
 * One finger moving sideways over `el`, step by step, so the page can go with it. Touch only (a mouse drag selects
 * text). Scrolling up and down is untouched; once the finger is seen to go sideways the move is kept from the browser.
 * The move and the end are read on the touched element itself: the page may redraw during the swipe, and a touch keeps
 * its first target even once that is out of the page.
 */
export function trackSideSwipe(el: HTMLElement, s: SideSwipe): void {
  el.addEventListener('touchstart', (e) => {
    const target = e.target instanceof HTMLElement || e.target instanceof SVGElement ? e.target : null;
    if (e.defaultPrevented || e.touches.length !== 1 || !target) return;
    const t = e.touches[0]!;
    if (!s.start(target, t.clientX - el.getBoundingClientRect().left)) return;
    const x0 = t.clientX, y0 = t.clientY, t0 = e.timeStamp;
    let samples = [{ x: x0, t: t0 }];
    let x = x0, y = y0, on = false, slack = 0;
    const move = (ev: Event): void => {
      const m = ev as TouchEvent;
      if (m.touches.length !== 1) return stop();
      x = m.touches[0]!.clientX; y = m.touches[0]!.clientY;
      samples = [...samples.slice(-12), { x, t: m.timeStamp }];
      if (!on) {
        const axis = swipeAxis(x - x0, y - y0);
        if (axis === null) return;
        // the browser scrolls already (not cancelable), or the finger goes down the page
        if (axis === 'down' || !m.cancelable || !s.begin(x < x0 ? 1 : -1)) return done();
        on = true;
        slack = x - x0; // the page starts from rest, not with a jump
      }
      if (m.cancelable) m.preventDefault();
      s.move(x - x0 - slack);
    };
    const end = (ev: Event): void => {
      done();
      if (on) s.end({ dx: x - x0, dy: y - y0, ms: ev.timeStamp - t0, v: speedOf(samples, ev.timeStamp) });
    };
    const stop = (): void => { done(); if (on) s.cancel(); };
    const done = (): void => {
      target.removeEventListener('touchmove', move);
      target.removeEventListener('touchend', end);
      target.removeEventListener('touchcancel', stop);
    };
    target.addEventListener('touchmove', move, { passive: false });
    target.addEventListener('touchend', end, { passive: true });
    target.addEventListener('touchcancel', stop, { passive: true });
  }, { passive: true });
}
