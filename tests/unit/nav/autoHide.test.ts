import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoHide, type MenuState } from '../../../src/nav/autoHide';

const make = (keepOpen?: () => boolean) => {
  const seen: MenuState[] = [];
  return { seen, fold: createAutoHide({ idleMs: 3000, afterScrollMs: 2000, stopMs: 250, onChange: (s) => seen.push(s), keepOpen }) };
};

describe('folding menu', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('folds 3 seconds after the app opens', () => {
    const { fold } = make();
    vi.advanceTimersByTime(2999);
    expect(fold.state()).toBe('open');
    vi.advanceTimersByTime(1);
    expect(fold.state()).toBe('closed');
  });

  it('stays folded while scrolling, comes back when it stops, folds 2 seconds later', () => {
    const { fold, seen } = make();
    fold.press();
    fold.move();
    vi.advanceTimersByTime(10_000); // finger still down
    expect(fold.state()).toBe('closed');
    fold.release();
    vi.advanceTimersByTime(200);
    fold.glide(); // momentum
    vi.advanceTimersByTime(249);
    expect(fold.state()).toBe('closed');
    vi.advanceTimersByTime(1);
    expect(fold.state()).toBe('open');
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual(['closed', 'open', 'closed']);
  });

  it('a tap or a scroll of the app’s own does not bring it back', () => {
    const { fold } = make();
    vi.advanceTimersByTime(3000);
    fold.press();
    fold.release();
    fold.glide();
    vi.advanceTimersByTime(5000);
    expect(fold.state()).toBe('closed');
  });

  it('the button opens it for 3 seconds, and it stays while it must', () => {
    let keep = false;
    const { fold } = make(() => keep);
    vi.advanceTimersByTime(3000);
    fold.open();
    keep = true;
    vi.advanceTimersByTime(9000);
    expect(fold.state()).toBe('open');
    keep = false;
    vi.advanceTimersByTime(3000);
    expect(fold.state()).toBe('closed');
  });
});
