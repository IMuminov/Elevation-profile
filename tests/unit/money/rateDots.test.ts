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
  it('Σ costs ÷ Σ miles of the loads with fuel known, not each week\'s break-even weighted by all its miles', () => {
    // week A: $100 of costs over 100 fuel miles (break-even $1) but 300 loaded miles (200 waiting for fuel);
    // week B: $400 over 200 fuel miles ($2), all its 200 miles with fuel
    const weeks = [
      { breakEvenCostsUsd: 100, breakEvenMiles: 100, miles: 300 },
      { breakEvenCostsUsd: 400, breakEvenMiles: 200, miles: 200 },
    ];
    expect(combinedBreakEven(weeks)).toBeCloseTo(500 / 300, 9);
    // the old weighting by all loaded miles would give (1 × 300 + 2 × 200) / 500 = 1.4
    expect(combinedBreakEven(weeks)).not.toBeCloseTo(1.4, 3);
  });
  it('a week without a break-even of its own adds nothing; none at all is null', () => {
    expect(combinedBreakEven([{ breakEvenCostsUsd: 300, breakEvenMiles: 100 }, { breakEvenCostsUsd: null, breakEvenMiles: 0 }, { breakEvenCostsUsd: 50, breakEvenMiles: 0 }])).toBeCloseTo(3, 9);
    expect(combinedBreakEven([{ breakEvenCostsUsd: 3, breakEvenMiles: 0 }])).toBeNull();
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
