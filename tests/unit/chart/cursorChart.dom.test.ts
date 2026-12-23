// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { cursorChart, nearestIndex, valueDomain, type CursorPoint } from '../../../src/chart/cursorChart';

const p = (ts: number, y: number | null, trend: number | null = null, odd = false): CursorPoint => ({ ts, y, trend, odd, text: `point ${ts}` });

describe('cursorChart', () => {
  it('a flat price keeps the smallest span; an odd value does not stretch the scale', () => {
    const [lo, hi] = valueDomain([p(1, 3.5), p(2, 3.51)], 0.2);
    expect(hi - lo).toBeCloseTo(0.2);
    expect(valueDomain([p(1, 6), p(2, 7), p(3, 40, null, true)], 1)[1]).toBeLessThan(8);
  });
  it('nearestIndex', () => { expect(nearestIndex([10, 50, 90], 65)).toBe(1); expect(nearestIndex([10, 50, 90], 99)).toBe(2); });
  it('is a slider on the newest point; the arrow keys ask the owner to move, never past the ends', () => {
    const onMove = vi.fn();
    const c = cursorChart({ label: 'Price', points: [p(0, 3), p(50, null), p(100, 4)], axis: [], x: (t) => t, minSpan: 0.2, format: String, onMove });
    const plot = c.el.querySelector<HTMLElement>('[role="slider"]')!;
    const key = (k: string) => plot.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    expect(plot.getAttribute('aria-valuetext')).toBe('point 100');
    key('ArrowRight');
    expect(onMove).not.toHaveBeenCalled();
    key('ArrowLeft');
    expect(onMove).toHaveBeenCalledWith(1);
    c.set(1);
    expect(plot.getAttribute('aria-valuenow')).toBe('2');
    expect(c.el.querySelector<HTMLElement>('.cc-ring')!.hidden).toBe(true); // nothing measured there
    expect(c.el.querySelectorAll('.cc-dot')).toHaveLength(2);
  });
});
