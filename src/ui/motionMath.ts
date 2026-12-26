import { MOTION, NATIVE } from '../config';
import { pageSwipeStep } from './nativeLogic';

/** The arithmetic of the moves (springs, rubber band, where a let-go swipe goes). Pure, so it is unit-tested. */

/**
 * A critically damped spring from `from` to `to`, started at `velocity` (px/ms, the finger's), one value per frame.
 * It never passes its end: a page that did would show a gap at its side.
 */
export function springPath(from: number, to: number, velocity = 0): number[] {
  const w = (2 * Math.PI) / (MOTION.response * 1000);
  const a = from - to;
  const b = velocity + w * a;
  const out = [from];
  if (a === 0) return [from, to];
  for (let t = MOTION.frameMs; t < MOTION.maxMs; t += MOTION.frameMs) {
    const d = (a + b * t) * Math.exp(-w * t);
    if (Math.abs(d) < MOTION.restPx || Math.sign(d) !== Math.sign(a)) break;
    out.push(to + d);
  }
  out.push(to);
  return out;
}

export const pathMs = (path: readonly number[]): number => (path.length - 1) * MOTION.frameMs;

/** How far a pull of `x` px past the end shows, in a view `size` px wide. */
export function rubberBand(x: number, size: number): number {
  if (size <= 0) return 0;
  return Math.sign(x) * (1 - 1 / ((Math.abs(x) * MOTION.rubber) / size + 1)) * size;
}

/** A let-go swipe goes on when the slide, carried on at the finger's speed, would end past half the width. */
export function carriesOver(x: number, velocity: number, size: number): boolean {
  return size > 0 && x + velocity * MOTION.projectMs > size / 2;
}

/** The finger's speed (px/ms) over the last moments before `now`; 0 after it stood still. */
export function speedOf(samples: readonly { x: number; t: number }[], now: number): number {
  const recent = samples.filter((s) => now - s.t <= MOTION.speedMs);
  const a = recent[0], b = recent[recent.length - 1];
  return !a || !b || b.t <= a.t ? 0 : (b.x - a.x) / (b.t - a.t);
}

/** Whether a finger that moved (dx, dy) swipes sideways, moves down the page, or cannot be told yet. */
export function swipeAxis(dx: number, dy: number): 'side' | 'down' | null {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax >= MOTION.lockPx && ax > MOTION.lockRatio * ay) return 'side';
  return ay >= MOTION.lockPx ? 'down' : null;
}

/** The page a let-go swipe turns to: a quick flick (the finger still moving), or a slide past half; none when the finger was on its way back. */
export function pageTurn(m: { dx: number; dy: number; ms: number; v: number }, size: number): -1 | 0 | 1 {
  const dir = m.dx < 0 ? 1 : -1;
  if (m.v !== 0 && Math.sign(m.v) === dir && Math.abs(m.v) > NATIVE.swipeBackOffSpeed) return 0;
  const quick = m.v * -dir > NATIVE.swipeBackOffSpeed && pageSwipeStep(m.dx, m.dy, m.ms) === dir;
  return quick || carriesOver(Math.abs(m.dx), m.v * -dir, size) ? dir : 0;
}
