import { MOTION } from '../config';
import { pathMs, springPath } from './motionMath';

/** Runs the moves (Web Animations: the browser's compositor moves the picture, the page's code stays free). */

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The element is on screen and the browser can animate it. */
export const canAnimate = (el: Element): boolean => typeof el.animate === 'function' && el.getClientRects().length > 0;

/** Where the element is now, sideways (px), in the middle of a move too: a new move starts from there. */
export function shiftOf(el: Element): number {
  const t = typeof getComputedStyle === 'function' ? getComputedStyle(el).transform : '';
  if (!t || t === 'none' || typeof DOMMatrixReadOnly === 'undefined') return 0;
  return new DOMMatrixReadOnly(t).m41;
}

export interface Mover {
  el: HTMLElement;
  /** The look when the slide is at `x`. */
  at(x: number): Keyframe;
}

let going = 0;
/** While anything moves the glass drops its bent edge (glass.css): bending it again for every picture costs too much. */
export function moving(on: boolean): void {
  going = Math.max(0, going + (on ? 1 : -1));
  document.documentElement.toggleAttribute('data-moving', going > 0);
}

/** Has the browser keep the movers as ready pictures, so a finger moves them without painting them again each time. */
export function lift(movers: readonly Mover[]): void {
  for (const m of movers) m.el.style.setProperty('will-change', Object.keys(m.at(0)).join(', '));
  moving(true);
}
export function lower(movers: readonly Mover[]): void {
  for (const m of movers) m.el.style.removeProperty('will-change');
  moving(false);
}

/** Puts every mover where it belongs at `x`, for a finger that holds it. */
export function hold(movers: readonly Mover[], x: number): void {
  for (const m of movers) for (const [k, v] of Object.entries(m.at(x))) m.el.style.setProperty(k, String(v));
}
export function letGo(movers: readonly Mover[]): void {
  for (const m of movers) for (const k of Object.keys(m.at(0))) m.el.style.removeProperty(k);
}

let moves = 0;
/**
 * Has the browser work out the element's own style again, before and after a move. Chromium keeps the style an animated
 * element had, and with it an old `inert` from its parents: a page that was covered by a screen, uncovered and then
 * moved again stayed deaf to taps for good (motion.spec.ts, "still takes taps").
 */
const restyle = (el: Element): void => { if (el instanceof HTMLElement) el.style.setProperty('--moves', String(++moves)); };

/** Starts one element's move. */
function animate(el: HTMLElement, frames: Keyframe[], o: KeyframeAnimationOptions): Animation {
  restyle(el);
  return el.animate(frames, { fill: 'both', ...o });
}

/** `done` once, at the end of the move, even when the browser does not say so (a page put in the background). */
function finish(els: readonly HTMLElement[], run: readonly Animation[], ms: number, done: () => void): () => void {
  let over = false;
  const end = (): void => { if (over) return; over = true; window.clearTimeout(timer); done(); for (const a of run) a.cancel(); els.forEach(restyle); };
  const timer = window.setTimeout(end, ms + 100);
  if (run[0]) run[0].onfinish = end;
  return () => { over = true; window.clearTimeout(timer); for (const a of run) a.cancel(); els.forEach(restyle); };
}

/** Slides the movers together from `from` to `to` on the spring. The returned function stops it where it is. */
export function slide(movers: readonly Mover[], from: number, to: number, velocity: number, done: () => void): () => void {
  const path = springPath(from, to, velocity);
  const ms = pathMs(path);
  lift(movers);
  const run = movers.map((m) => animate(m.el, path.map((x) => m.at(x)), { duration: ms, easing: 'linear' }));
  let down = false;
  const stop = finish(movers.map((m) => m.el), run, ms, () => { lower(movers); down = true; done(); });
  return () => { stop(); if (!down) { down = true; lower(movers); } };
}

/** A dissolve: in, or out. */
export function fade(el: HTMLElement, to: 0 | 1, ms: number, done: () => void = () => undefined): () => void {
  return finish([el], [animate(el, [{ opacity: 1 - to }, { opacity: to }], { duration: ms, easing: 'ease-in-out' })], ms, done);
}

const opening = new WeakMap<HTMLElement, () => void>();

/** Opens or closes a section (`hidden`) by its height; what is under it moves along. */
export function reveal(el: HTMLElement, show: boolean): void {
  if (el.hidden === !show && !opening.has(el)) return;
  const now = el.hidden ? 0 : el.getBoundingClientRect().height;
  opening.get(el)?.();
  opening.delete(el);
  el.hidden = false;
  if (!canAnimate(el)) { el.hidden = !show; return; }
  if (reducedMotion()) {
    if (show) fade(el, 1, MOTION.reducedMs);
    else el.hidden = true;
    return;
  }
  const full = el.getBoundingClientRect().height;
  const cs = getComputedStyle(el);
  const shut = { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0, overflow: 'hidden' };
  const wide = { height: `${full}px`, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1, overflow: 'hidden' };
  // turned round half way: from the height it has
  const start = now > 0 && now < full ? { ...wide, height: `${now}px`, opacity: now / full } : show ? shut : wide;
  const run = [animate(el, [{ ...start, boxSizing: 'border-box' }, { ...(show ? wide : shut), boxSizing: 'border-box' }], { duration: MOTION.revealMs, easing: 'cubic-bezier(.32, .72, 0, 1)' })];
  opening.set(el, finish([el], run, MOTION.revealMs, () => { opening.delete(el); el.hidden = !show; }));
}
