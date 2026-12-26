import { describe, expect, it } from 'vitest';
import { MOTION } from '../../../src/config';
import { carriesOver, pageTurn, pathMs, rubberBand, speedOf, springPath, swipeAxis } from '../../../src/ui/motionMath';

describe('springPath', () => {
  it('starts and ends exactly, only ever nearer its end, in a time that is seen but not waited for', () => {
    const p = springPath(390, 0);
    expect(p[0]).toBe(390);
    expect(p.at(-1)).toBe(0);
    for (let i = 1; i < p.length; i++) expect(p[i]!).toBeLessThanOrEqual(p[i - 1]!);
    expect(pathMs(p)).toBeGreaterThan(350);
    expect(pathMs(p)).toBeLessThanOrEqual(MOTION.maxMs);
    // 90 % of the way within a quarter of a second
    expect(p[Math.round(250 / MOTION.frameMs)]!).toBeLessThan(39);
  });
  it('carries on at the finger\'s speed, and never passes its end however fast', () => {
    const slow = springPath(200, 0), fast = springPath(200, 0, -3);
    expect(fast[2]!).toBeLessThan(slow[2]!);
    expect(Math.min(...fast)).toBeGreaterThanOrEqual(0);
    expect(fast.at(-1)).toBe(0);
  });
  it('a throw the other way goes a little further before it turns', () => {
    expect(Math.max(...springPath(100, 0, 2))).toBeGreaterThan(100);
  });
});

describe('the finger', () => {
  it('pulls less and less past the end, both ways, never a whole screen', () => {
    expect(rubberBand(0, 390)).toBe(0);
    expect(rubberBand(100, 390)).toBeCloseTo(48.2, 0);
    expect(rubberBand(-100, 390)).toBeCloseTo(-rubberBand(100, 390));
    expect(rubberBand(10_000, 390)).toBeLessThan(390);
  });
  it('is sideways or down only once it is clear', () => {
    expect(swipeAxis(4, 2)).toBeNull();
    expect(swipeAxis(12, 3)).toBe('side');
    expect(swipeAxis(-12, 3)).toBe('side');
    expect(swipeAxis(9, 11)).toBe('down');
    expect(swipeAxis(12, 11)).toBe('down');
  });
  it('has the speed of its last moments, none after standing still', () => {
    const s = [{ x: 0, t: 0 }, { x: 10, t: 50 }, { x: 60, t: 100 }];
    expect(speedOf(s, 120)).toBeCloseTo(1);
    expect(speedOf(s, 400)).toBe(0);
  });
  it('goes on past half the width, or when thrown', () => {
    expect(carriesOver(200, 0, 390)).toBe(true);
    expect(carriesOver(100, 0, 390)).toBe(false);
    expect(carriesOver(100, 1, 390)).toBe(true);
    expect(carriesOver(200, -1, 390)).toBe(false);
  });
  it('turns the page on a flick or a long slow slide, and not when it was on its way back', () => {
    expect(pageTurn({ dx: -80, dy: 5, ms: 200, v: -0.5 }, 390)).toBe(1);
    expect(pageTurn({ dx: 80, dy: 5, ms: 200, v: 0.5 }, 390)).toBe(-1);
    expect(pageTurn({ dx: -80, dy: 5, ms: 500, v: 0 }, 390)).toBe(0); // short, then held still
    expect(pageTurn({ dx: -250, dy: 5, ms: 3000, v: 0 }, 390)).toBe(1);
    expect(pageTurn({ dx: -100, dy: 5, ms: 3000, v: 0 }, 390)).toBe(0);
    expect(pageTurn({ dx: -250, dy: 5, ms: 3000, v: 0.6 }, 390)).toBe(0);
  });
});
