import { describe, expect, it } from 'vitest';
import { columnRect, columnsThatFit, columnWindow, labelledIndexes, paddedDomain, roundToTotal, spanExtent, waterfallSpans } from '../../../src/chart/chartLayout';

describe('waterfallSpans', () => {
  it('runs from the start down through the costs; the total starts from 0', () => {
    const w = waterfallSpans(3400, [-408, -515, null, -880]);
    expect(w.start).toEqual({ from: 0, to: 3400 });
    expect(w.steps).toEqual([{ from: 3400, to: 2992 }, { from: 2992, to: 2477 }, null, { from: 2477, to: 1597 }]);
    expect(w.total).toEqual({ from: 0, to: 1597 });
  });
  it('a loss ends below zero, and the extent holds it', () => {
    const w = waterfallSpans(500, [-60, -600]);
    expect(w.total.to).toBe(-160);
    expect(spanExtent([w.start, ...w.steps, w.total])).toEqual([-160, 500]);
    expect(spanExtent([null])).toEqual([0, 0]);
  });
});

describe('columnRect', () => {
  it('positive columns stand on the zero line, negative ones hang from it', () => {
    expect(columnRect(50, 100, 0, 100)).toEqual({ top: 50, height: 50, negative: false });
    expect(columnRect(-50, 100, -100, 100)).toEqual({ top: 50, height: 25, negative: true });
    expect(columnRect(100, 100, -100, 100)).toEqual({ top: 0, height: 50, negative: false });
  });
  it('a tiny value is still visible; a missing one is null; zero is flat', () => {
    expect(columnRect(0.01, 100, 0, 1000)!.height).toBe(2);
    expect(columnRect(0, 100, 0, 1000)!.height).toBe(0);
    expect(columnRect(null, 100, 0, 1000)).toBeNull();
  });
});

describe('columnsThatFit / columnWindow', () => {
  it('as many 44 px columns as fit, within bounds', () => {
    expect(columnsThatFit(358, 44, 4, 12)).toBe(8);
    expect(columnsThatFit(1000, 44, 4, 12)).toBe(12);
    expect(columnsThatFit(100, 44, 4, 12)).toBe(4);
    expect(columnsThatFit(0, 44, 4, 12)).toBe(4);
  });
  it('the newest n, unless the selected one is older: then the window ends at it', () => {
    expect(columnWindow(20, 0, 8)).toEqual([0, 7]);
    expect(columnWindow(20, 7, 8)).toEqual([0, 7]);
    expect(columnWindow(20, 10, 8)).toEqual([3, 10]);
    expect(columnWindow(3, 0, 8)).toEqual([0, 2]);
    expect(columnWindow(0, 0, 8)).toEqual([0, -1]);
  });
});

describe('roundToTotal', () => {
  it('rounded parts add up to the rounded total', () => {
    const parts = [1000.4, -333.4, -333.4, null];
    const out = roundToTotal(parts, 333.6);
    expect(out[3]).toBeNull();
    expect(out.reduce<number>((t, p) => t + (p ?? 0), 0)).toBe(334);
    out.forEach((p, i) => { if (p !== null) expect(Math.abs(p - parts[i]!)).toBeLessThan(1); });
  });
  it('leaves parts alone when they already add up', () => expect(roundToTotal([10, -3], 7)).toEqual([10, -3]));
});

describe('paddedDomain', () => {
  it('pads the extent of values and references', () => {
    expect(paddedDomain([2, 4], [6], 0.25)).toEqual([1, 7]);
    expect(paddedDomain([5], [], 0.2)).toEqual([4, 6]);
    expect(paddedDomain([0])).toEqual([-1, 1]);
    expect(paddedDomain([], [null])).toBeNull();
  });
});

describe('labelledIndexes', () => {
  it('the lowest, the highest when asked, and the last', () => {
    expect(labelledIndexes([3, 1, 5, 2])).toEqual([1, 3]);
    expect(labelledIndexes([3, 1, 5, 2], { highest: true })).toEqual([1, 2, 3]);
    expect(labelledIndexes([4])).toEqual([0]);
    expect(labelledIndexes([])).toEqual([]);
  });
});
