// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { divergingSpan } from '../../../src/chart/chartLayout';
import { divergingBars } from '../../../src/chart/divergingBars';

describe('divergingSpan', () => {
  it('a saving grows left from the middle, an extra right; the largest reaches the end', () => {
    expect(divergingSpan(-4, 4)).toEqual({ left: 0, width: 50 });
    expect(divergingSpan(2, 4)).toEqual({ left: 50, width: 25 });
    expect(divergingSpan(-1, 4)).toEqual({ left: 37.5, width: 12.5 });
  });
  it('zero, no scale or a non-number draw nothing; a tiny value is still visible', () => {
    expect(divergingSpan(0, 4)).toEqual({ left: 50, width: 0 });
    expect(divergingSpan(1, 0)).toEqual({ left: 50, width: 0 });
    expect(divergingSpan(Number.NaN, 4)).toEqual({ left: 50, width: 0 });
    expect(divergingSpan(0.001, 100).width).toBe(0.6);
    expect(divergingSpan(-0.001, 100)).toEqual({ left: 49.4, width: 0.6 });
  });
});

describe('divergingBars', () => {
  const rows = [
    { id: 'terrain', name: 'Terrain', value: 3.2, end: '+3.2 gal' },
    { id: 'wind', name: 'Wind', value: -1.6, end: '−1.6 gal' },
    { id: 'idle', name: 'Idle', value: 0, end: '0.0 gal' },
  ];
  const opts = { title: 'Causes', rows, sides: ['Saved', 'Extra'] as const, speak: (g: number) => `${g.toFixed(1)} gallons`, empty: 'none' };
  it('one focusable row per cause, named with its direction and amount; bars on the right side of zero', () => {
    const el = divergingBars(opts);
    const li = [...el.querySelectorAll<HTMLElement>('.viz-dv-row[tabindex]')];
    expect(li.map((x) => x.getAttribute('aria-label'))).toEqual(['Terrain: extra 3.2 gallons', 'Wind: saved 1.6 gallons', 'Idle: no change']);
    const bars = [...el.querySelectorAll<HTMLElement>('.viz-dv-bar')];
    expect(bars.map((b) => b.dataset.sign)).toEqual(['pos', 'neg']);
    expect(bars[0]!.style.left).toBe('50%');
    expect(bars[0]!.style.width).toBe('50%');
    expect(bars[1]!.style.left).toBe('25%');
    expect(el.querySelectorAll('.viz-dv-end')[0]!.textContent).toBe('+3.2 gal');
  });
  it('no rows → the empty sentence, no list', () => {
    const el = divergingBars({ ...opts, rows: [] });
    expect(el.querySelector('.viz-empty')!.textContent).toBe('none');
    expect(el.querySelector('ul')).toBeNull();
  });
});
