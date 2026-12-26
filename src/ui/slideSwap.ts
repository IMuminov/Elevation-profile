import { MOTION } from '../config';
import { h } from './dom';
import { canAnimate, fade, reducedMotion, shiftOf, slide, type Mover } from './motion';

/** 1: the new content comes from the right (the next one), -1: from the left, 0: it dissolves in place. */
export type SwapStep = -1 | 0 | 1;

export const sideways = (el: HTMLElement, offset = 0): Mover => ({ el, at: (x) => ({ transform: `translateX(${x + offset}px)` }) });

/** How far a page slides: the width of the screen part it scrolls in. */
export function swipeWidth(host: HTMLElement): number {
  return host.closest<HTMLElement>('.ns-layer-body, .ns-stack-base')?.clientWidth || host.clientWidth;
}

/** A picture-only copy of `host`'s frame, laid exactly over it (`top`, `left`: moved from it). It takes no touches. */
export function ghostOf(host: HTMLElement, nodes: readonly Node[], top: number, left = 0): HTMLElement {
  const g = h('div', { class: host.className, 'aria-hidden': 'true' }, ...nodes);
  Object.assign(g.dataset, host.dataset, { ghost: 'true' });
  g.setAttribute('inert', '');
  Object.assign(g.style, { position: 'absolute', margin: '0', pointerEvents: 'none', top: `${host.offsetTop + top}px`, left: `${host.offsetLeft + left}px`, width: `${host.offsetWidth}px` });
  return g;
}

const running = new WeakMap<HTMLElement, () => void>();

/** Ends the move `host` is in, at its end. */
export function settle(host: HTMLElement): void {
  running.get(host)?.();
}

/**
 * Changes what `host` shows (`change` redraws it) with a move: the old content slides away on one side while the new
 * one comes in from the other. `at`: a finger let go there, at that speed. The new content is the real one from the
 * first moment, so a tap or another swipe never waits for the move; the old one is only a picture on its way out.
 */
export function slideSwap(host: HTMLElement, step: SwapStep, change: () => void, at?: { x: number; v: number }): void {
  // under another screen nobody sees it; and Chromium keeps what moves while it is covered (`inert`) deaf to taps
  // afterwards, when the cover is taken off half way through the move
  if (!canAnimate(host) || host.closest('[inert]')) { settle(host); change(); return; }
  const x = at?.x ?? shiftOf(host);
  settle(host);
  if (reducedMotion()) {
    change();
    fade(host, 1, MOTION.reducedMs);
    return;
  }
  const old = [...host.childNodes];
  const before = host.getBoundingClientRect().top;
  change();
  const gone = old.filter((n) => n.parentNode !== host);
  if (!gone.length || !host.parentElement) return;
  const ghost = ghostOf(host, gone, before - host.getBoundingClientRect().top);
  host.after(ghost);
  const over = (): void => { running.delete(host); ghost.remove(); };
  const stop = step === 0
    ? fade(ghost, 0, MOTION.fadeMs, over)
    : slide([sideways(ghost), sideways(host, step * swipeWidth(host))], x, -step * swipeWidth(host), at?.v ?? 0, over);
  running.set(host, () => { stop(); over(); });
}
