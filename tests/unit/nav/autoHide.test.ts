import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoHide, type MenuState } from '../../../src/nav/autoHide';

const make = (keepOpen?: () => boolean) => {
  const seen: MenuState[] = [];
  return { seen, fold: createAutoHide({ idleMs: 3000, settleMs: 350, onChange: (s) => seen.push(s), keepOpen }) };
};

describe('folding menu', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('folds after 3 seconds alone', () => {
    const { fold } = make();
    vi.advanceTimersByTime(2999);
    expect(fold.state()).toBe('open');
    vi.advanceTimersByTime(1);
    expect(fold.state()).toBe('closed');
  });

  it('a touch brings it back, and it takes taps only after the finger lifts', () => {
    const { fold, seen } = make();
    vi.advanceTimersByTime(3000);
    fold.press();
    vi.advanceTimersByTime(10_000); // held: neither settles nor folds
    expect(fold.state()).toBe('peek');
    fold.release();
    vi.advanceTimersByTime(350);
    expect(fold.state()).toBe('open');
    vi.advanceTimersByTime(2650);
    expect(seen).toEqual(['closed', 'peek', 'open', 'closed']);
  });

  it('every touch restarts the 3 seconds', () => {
    const { fold } = make();
    vi.advanceTimersByTime(2000);
    fold.press();
    fold.release();
    vi.advanceTimersByTime(2999);
    expect(fold.state()).toBe('open');
  });

  it('a mouse move wakes it; the button opens it at once', () => {
    const { fold } = make();
    vi.advanceTimersByTime(3000);
    fold.nudge();
    expect(fold.state()).toBe('peek');
    vi.advanceTimersByTime(350);
    expect(fold.state()).toBe('open');
    vi.advanceTimersByTime(3000);
    fold.open();
    expect(fold.state()).toBe('open');
  });

  it('does not fold while it must stay open', () => {
    let keep = true;
    const { fold } = make(() => keep);
    vi.advanceTimersByTime(9000);
    expect(fold.state()).toBe('open');
    keep = false;
    vi.advanceTimersByTime(3000);
    expect(fold.state()).toBe('closed');
  });
});
