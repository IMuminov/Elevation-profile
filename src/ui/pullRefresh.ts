import { PULL_REFRESH } from '../config';
import { h } from './dom';
import { icon } from './icons';

/** How far the indicator travels for a finger that has moved `dy` px down: follows the finger, then gets heavier up to `maxPx`. */
export function pullOffset(dy: number, max: number = PULL_REFRESH.maxPx): number {
  if (!(dy > 0)) return 0;
  return max * (1 - Math.exp(-dy / max));
}

/** A start here is the element's own gesture (a chart's cursor, a text field, a map). */
const OWN = 'input, textarea, select, [contenteditable], [data-no-swipe], canvas, .maplibregl-map';

/** Is something between the touched element and the page itself scrolled down (so the pull belongs to it)? */
function scrolledInside(from: Element, root: HTMLElement): boolean {
  for (let n: Element | null = from; n && n !== root; n = n.parentElement) if (n.scrollTop > 0) return true;
  return false;
}

/**
 * Pull to refresh for a scrolling page: with the page at its top, a one-finger drag down shows a round indicator that
 * follows the finger; letting go past the threshold runs `onRefresh` (a spinner shows until it ends, at least
 * `minSpinMs`). Touch only. Mostly sideways drags (the page swipe) and drags that start inside something scrolled down
 * are left alone. `host` is the (positioned) element the indicator is drawn in.
 */
export function attachPullToRefresh(scroller: HTMLElement, host: HTMLElement, onRefresh: () => Promise<void>): void {
  const ring = h('span', { class: 'ns-ptr-ring' }, icon('refresh', 22));
  const el = h('div', { class: 'ns-ptr', 'aria-hidden': 'true', hidden: true }, ring);
  const live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  host.append(el, live);
  let busy = false;

  const place = (px: number, spin = false): void => {
    el.hidden = px <= 0 && !spin;
    el.style.transform = `translate(-50%, ${px - 44}px)`;
    ring.style.transform = spin ? '' : `rotate(${(px / PULL_REFRESH.thresholdPx) * 270}deg)`;
    el.classList.toggle('ns-ptr-spin', spin);
    el.classList.toggle('ns-ptr-ready', !spin && px >= PULL_REFRESH.thresholdPx);
  };

  scroller.addEventListener('touchstart', (e) => {
    if (busy || e.touches.length !== 1 || scroller.scrollTop > 0 || scroller.hasAttribute('inert')) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest(OWN) || scrolledInside(target, scroller)) return;
    const t = e.touches[0]!;
    const x0 = t.clientX, y0 = t.clientY;
    let pulling = false;
    let off = 0;
    const move = (ev: Event): void => {
      const m = (ev as TouchEvent).touches[0];
      if (!m) return;
      const dx = m.clientX - x0, dy = m.clientY - y0;
      if (!pulling) {
        if (dy < 0 || Math.abs(dx) > Math.abs(dy) * 0.8) { if (Math.abs(dx) > PULL_REFRESH.startPx || dy < -PULL_REFRESH.startPx) stop(); return; }
        if (dy < PULL_REFRESH.startPx || scroller.scrollTop > 0) return;
        pulling = true;
      }
      if (ev.cancelable) ev.preventDefault(); // the page is at its top: nothing to scroll, and no browser pull on top of ours
      off = pullOffset(dy - PULL_REFRESH.startPx);
      place(off);
    };
    const stop = (): void => {
      scroller.removeEventListener('touchmove', move);
      scroller.removeEventListener('touchend', end);
      scroller.removeEventListener('touchcancel', cancel);
    };
    const cancel = (): void => { stop(); if (pulling) place(0); };
    const end = (): void => {
      stop();
      if (!pulling) return;
      if (off < PULL_REFRESH.thresholdPx) { place(0); return; }
      busy = true;
      place(PULL_REFRESH.thresholdPx * 0.8, true);
      live.textContent = 'Refreshing…';
      const t0 = Date.now();
      void onRefresh().catch(() => undefined).then(() => new Promise<void>((r) => setTimeout(r, Math.max(0, PULL_REFRESH.minSpinMs - (Date.now() - t0))))).then(() => {
        busy = false;
        place(0);
        live.textContent = '';
      });
    };
    scroller.addEventListener('touchmove', move, { passive: false });
    scroller.addEventListener('touchend', end);
    scroller.addEventListener('touchcancel', cancel);
  }, { passive: true });
}
