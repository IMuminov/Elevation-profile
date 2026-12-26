import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoHide, type MenuState } from '../../../src/nav/autoHide';

const make = (keepOpen?: () => boolean) => {
  const seen: MenuState[] = [];
  return { seen, fold: createAutoHide({ idleMs: 3000, afterScrollMs: 2000, stopMs: 250, onChange: (s) => seen.push(s), keepOpen }) };
};

describe('shrinking menu', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shrinks 3 seconds after the app opens', () => {
    const { fold } = make();
    vi.advanceTimersByTime(2999);
    expect(fold.state()).toBe('full');
    vi.advanceTimersByTime(1);
    expect(fold.state()).toBe('small');
  });

  it('stays small while scrolling, grows when it stops, shrinks 2 seconds later', () => {
    const { fold, seen } = make();
    fold.press();
    fold.move();
    vi.advanceTimersByTime(10_000); // finger still down
    expect(fold.state()).toBe('small');
    fold.release();
    vi.advanceTimersByTime(200);
    fold.glide(); // momentum
    vi.advanceTimersByTime(249);
    expect(fold.state()).toBe('small');
    vi.advanceTimersByTime(1);
    expect(fold.state()).toBe('full');
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual(['small', 'full', 'small']);
  });

  it('a tap or a scroll of the app’s own elsewhere does not make it grow', () => {
    const { fold } = make();
    vi.advanceTimersByTime(3000);
    fold.press();
    fold.release();
    fold.glide();
    vi.advanceTimersByTime(5000);
    expect(fold.state()).toBe('small');
  });

  it('coming to it makes it full size for 3 seconds, and it stays while it must', () => {
    let keep = false;
    const { fold } = make(() => keep);
    vi.advanceTimersByTime(3000);
    fold.grow();
    keep = true;
    vi.advanceTimersByTime(9000);
    expect(fold.state()).toBe('full');
    keep = false;
    vi.advanceTimersByTime(3000);
    expect(fold.state()).toBe('small');
  });

  it('grows under a finger and does not shrink until 3 seconds after it lifts', () => {
    const { fold } = make();
    vi.advanceTimersByTime(3000);
    fold.press();
    fold.grow();
    vi.advanceTimersByTime(9000);
    expect(fold.state()).toBe('full');
    fold.release();
    vi.advanceTimersByTime(2999);
    expect(fold.state()).toBe('full');
    vi.advanceTimersByTime(1);
    expect(fold.state()).toBe('small');
  });
});
