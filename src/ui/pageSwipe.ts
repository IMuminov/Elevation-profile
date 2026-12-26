import { NATIVE } from '../config';
import { canAnimate, hold, letGo, lift, lower, reducedMotion, slide, type Mover } from './motion';
import { pageTurn, rubberBand } from './motionMath';
import { ownsTouch, trackSideSwipe } from './sideSwipe';
import { ghostOf, settle, sideways, slideSwap, swipeWidth } from './slideSwap';

export interface PageSwipeOptions {
  /** What slides: its children are the page shown. */
  host: HTMLElement;
  /** Whether a swipe turns the page now (the view shown, nothing on top). */
  enabled?(): boolean;
  /** The page next to this one, drawn, to show beside it under the finger; null at the end (the page only gives a little). */
  peek(step: -1 | 1): HTMLElement | null;
  /** Shows that page. -1: the finger went left to right (the previous one); 1: right to left (the next one). `drawn` is what `peek` gave. */
  turn(step: -1 | 1, drawn: HTMLElement): void;
  /** There is no page on that side: say so. */
  atEnd(step: -1 | 1): void;
  /** `turn` goes to the top of the page: the neighbour is shown from its top as well. */
  toTop?: boolean;
}

/**
 * A one-finger side swipe across `el` turns the page, as on a phone's own screens: the page goes with the finger, its
 * neighbour comes in beside it, and letting go slides on or back at the finger's speed. A start within the left edge is
 * left to the stack's back swipe; a start on a row that scrolls sideways or on a chart's cursor is left to them.
 */
export function attachPageSwipe(el: HTMLElement, o: PageSwipeOptions): void {
  el.dataset.pager = 'true';
  const { host } = o;
  let dir: -1 | 1 = 1, x = 0, drawn: HTMLElement | null = null, pane: HTMLElement | null = null;
  let movers: Mover[] = [];
  let held = false;
  let stop: () => void = () => undefined;
  const drop = (): void => { letGo(movers); if (held) lower(movers); held = false; pane?.remove(); pane = null; movers = []; };
  const back = (v: number): void => {
    if (!canAnimate(host) || reducedMotion()) return drop();
    const m = movers;
    letGo(m);
    if (held) { lower(m); held = false; }
    stop = slide(m, x, 0, v, drop);
  };
  trackSideSwipe(el, {
    start: (target, left) => left >= NATIVE.edgeSwipeStartPx && !ownsTouch(target, el) && (!o.enabled || o.enabled()),
    begin(d) {
      if (o.enabled && !o.enabled()) return false;
      stop();
      drop();
      settle(host);
      dir = d; x = 0;
      drawn = o.peek(d);
      movers = [sideways(host)];
      if (drawn && canAnimate(host) && !reducedMotion()) {
        const w = swipeWidth(host);
        const scroller = host.closest('.ns-layer-body, .ns-stack-base');
        pane = ghostOf(host, [drawn], o.toTop ? (scroller?.scrollTop ?? 0) : 0);
        host.after(pane);
        movers.push(sideways(pane, d * w));
      }
      if (!reducedMotion()) { lift(movers); held = true; }
      return true;
    },
    move(dx) {
      if (reducedMotion()) return;
      const w = swipeWidth(host);
      // the way it started; the other way (no page drawn there) and past the last page it only gives
      const free = drawn !== null && Math.sign(dx) === -dir;
      x = free ? Math.max(-w, Math.min(w, dx)) : rubberBand(dx, w);
      hold(movers, x);
    },
    end(e) {
      const step = pageTurn(e, swipeWidth(host));
      const next = drawn;
      drawn = null;
      if (step !== dir || (o.enabled && !o.enabled())) return back(e.v);
      if (!next) { o.atEnd(dir); return back(e.v); }
      drop();
      slideSwap(host, dir, () => o.turn(dir, next), { x, v: e.v });
    },
    cancel() { drawn = null; back(0); },
  });
}
