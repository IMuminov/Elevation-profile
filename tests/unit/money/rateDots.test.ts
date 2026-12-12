import { describe, expect, it } from 'vitest';
import { combinedBreakEven, rateDots, weeksCountedIn } from '../../../src/money/rateDots';

describe('rateDots', () => {
  it('gross after the cut per loaded mile; loads with no rate or no miles have no dot', () => {
    const d = rateDots([
      { id: 'a', name: 'A', money: { grossUsd: 2000, cutUsd: 200, loadedMiles: 900 } },
      { id: 'b', name: 'B', money: { grossUsd: null, cutUsd: null, loadedMiles: 500 } },
      { id: 'c', name: 'C', money: { grossUsd: 1000, cutUsd: 100, loadedMiles: null } },
      { id: 'd', name: 'D', money: { grossUsd: 1000, cutUsd: 100, loadedMiles: 0 } },
    ]);
    expect(d).toEqual([{ id: 'a', name: 'A', perMile: 2, miles: 900 }]);
  });
});

describe('combinedBreakEven', () => {
  it('weights each week by its miles and skips weeks without one', () => {
    expect(combinedBreakEven([{ breakEvenPerMile: 1, miles: 100 }, { breakEvenPerMile: 2, miles: 300 }, { breakEvenPerMile: null, miles: 500 }])).toBeCloseTo(1.75, 9);
    expect(combinedBreakEven([{ breakEvenPerMile: 3, miles: 0 }])).toBeNull();
    expect(combinedBreakEven([])).toBeNull();
  });
});

describe('weeksCountedIn', () => {
  it("a week counts in its Thursday's month", () => {
    // Nov 30 (Thu Dec 3) → December; Oct 26 (Thu Oct 29) → October; Nov 23 → November
    expect(weeksCountedIn('2026-12', ['2026-12-07', '2026-11-30', '2026-11-23', '2026-10-26'])).toEqual(['2026-12-07', '2026-11-30']);
    expect(weeksCountedIn('2026-11', ['2026-11-30', '2026-11-23'])).toEqual(['2026-11-23']);
  });
});
