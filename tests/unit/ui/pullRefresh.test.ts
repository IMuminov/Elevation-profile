import { describe, expect, it } from 'vitest';
import { PULL_REFRESH } from '../../../src/config';
import { pullOffset } from '../../../src/ui/pullRefresh';

describe('pullOffset', () => {
  it('is nothing for no pull or a pull upwards', () => {
    expect(pullOffset(0)).toBe(0);
    expect(pullOffset(-30)).toBe(0);
    expect(pullOffset(Number.NaN)).toBe(0);
  });
  it('follows the finger at first, gets heavier, never passes the maximum', () => {
    expect(pullOffset(10)).toBeGreaterThan(9);
    expect(pullOffset(100)).toBeLessThan(100);
    expect(pullOffset(100)).toBeGreaterThan(pullOffset(50));
    expect(pullOffset(10_000)).toBeLessThanOrEqual(PULL_REFRESH.maxPx);
  });
  it('can reach the refresh threshold with a normal pull', () => {
    expect(pullOffset(120)).toBeGreaterThan(PULL_REFRESH.thresholdPx);
    expect(pullOffset(40)).toBeLessThan(PULL_REFRESH.thresholdPx);
  });
});
