import { describe, expect, it } from 'vitest';
import { barShares, depthOfState, isEdgeSwipeBack, pageSwipeStep, popsFor, pushState, readSegment, shouldDismissSheet, writeSegment } from '../../../src/ui/nativeLogic';

describe('pageSwipeStep', () => {
  it('right to left is the next one, left to right the previous one', () => {
    expect(pageSwipeStep(-100, 10, 200)).toBe(1);
    expect(pageSwipeStep(100, -10, 200)).toBe(-1);
  });
  it('ignores short, slow and mostly vertical drags', () => {
    expect(pageSwipeStep(-59, 0, 200)).toBe(0);
    expect(pageSwipeStep(-100, 0, 801)).toBe(0);
    expect(pageSwipeStep(-100, 60, 200)).toBe(0);
    expect(pageSwipeStep(100, 50, 200)).toBe(-1);
  });
});

describe('isEdgeSwipeBack', () => {
  it('needs a start within 24 px of the edge and more than 80 px across', () => {
    expect(isEdgeSwipeBack(10, 120, 10)).toBe(true);
    expect(isEdgeSwipeBack(24, 120, 10)).toBe(false);
    expect(isEdgeSwipeBack(10, 80, 0)).toBe(false);
    expect(isEdgeSwipeBack(10, 81, 0)).toBe(true);
  });
  it('rejects a mostly vertical drag and a leftward one', () => {
    expect(isEdgeSwipeBack(5, 90, 200)).toBe(false);
    expect(isEdgeSwipeBack(5, -120, 0)).toBe(false);
  });
});

describe('shouldDismissSheet', () => {
  it('closes past 80 px or on a fast flick', () => {
    expect(shouldDismissSheet(100, 0)).toBe(true);
    expect(shouldDismissSheet(30, 0.9)).toBe(true);
    expect(shouldDismissSheet(30, 0.1)).toBe(false);
    expect(shouldDismissSheet(-50, 2)).toBe(false);
  });
});

describe('stack history', () => {
  it('pops down to the history entry the browser went to, never up', () => {
    expect(popsFor(3, 2)).toBe(1);
    expect(popsFor(3, 0)).toBe(3);
    expect(popsFor(1, 1)).toBe(0);
    expect(popsFor(1, 4)).toBe(0); // forward: nothing to re-create
  });
  it('reads the depth of this stack from a history state, else 0', () => {
    expect(depthOfState({ epStack: 's1', depth: 2 }, 's1')).toBe(2);
    expect(depthOfState({ epStack: 's2', depth: 2 }, 's1')).toBe(0);
    expect(depthOfState(null, 's1')).toBe(0);
    expect(depthOfState('x', 's1')).toBe(0);
  });
});

describe('barShares', () => {
  it('splits 100 % by value and ignores negatives and NaN', () => {
    expect(barShares([50, 25, 25])).toEqual([50, 25, 25]);
    expect(barShares([10, -5, Number.NaN, 10])).toEqual([50, 0, 0, 50]);
  });
  it('gives zeros when nothing is positive', () => expect(barShares([0, -1])).toEqual([0, 0]));
});

describe('segment persistence', () => {
  const mem = (init: Record<string, string> = {}) => {
    const d = { ...init };
    return { getItem: (k: string) => d[k] ?? null, setItem: (k: string, v: string) => { d[k] = v; }, d };
  };
  it('round-trips a value under the prefixed key', () => {
    const s = mem();
    writeSegment(s, 'fuel', 'days');
    expect(readSegment(s, 'fuel', ['now', 'fillups', 'days'], 'now')).toBe('days');
  });
  it('falls back for an unknown value, no storage, or a throwing store', () => {
    expect(readSegment(mem({ 'ep:seg:fuel': 'zzz' }), 'fuel', ['now', 'days'], 'now')).toBe('now');
    expect(readSegment(null, 'fuel', ['now'], 'now')).toBe('now');
    expect(readSegment({ getItem: () => { throw new Error('denied'); } }, 'fuel', ['now'], 'now')).toBe('now');
    expect(() => writeSegment({ setItem: () => { throw new Error('full'); } }, 'k', 'v')).not.toThrow();
  });
});

describe('pushState: a stack inside another stack\'s screen', () => {
  it('keeps the outer depth, so going back in the inner stack leaves the outer screen open', () => {
    const outer = pushState(null, 'outer', 1);
    const outer2 = pushState(outer, 'outer', 2);
    const inner1 = pushState(outer2, 'inner', 1);
    const inner2 = pushState(inner1, 'inner', 2);
    expect(inner2.stacks).toEqual({ outer: 2, inner: 2 });
    // back from inner depth 2 to 1: the outer stack still reads 2
    expect(depthOfState(inner1, 'outer')).toBe(2);
    expect(depthOfState(inner1, 'inner')).toBe(1);
    // back to before the inner stack's first push: the inner stack is at 0, the outer at 2
    expect(depthOfState(outer2, 'inner')).toBe(0);
    expect(depthOfState(outer2, 'outer')).toBe(2);
    expect(pushState({ other: true }, 's', 1)).toEqual({ epStack: 's', depth: 1, stacks: { s: 1 } });
  });
});
