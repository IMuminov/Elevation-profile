// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { averageOf, columnChart } from '../../../src/chart/columns';
import { waterfallChart } from '../../../src/chart/waterfall';
import type { WaterfallRow } from '../../../src/money/waterfall';
import { svg } from '../../../src/ui/dom';

const fmt = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n))}`;

describe('columnChart', () => {
  const cols = [
    { id: 'a', value: 100, name: 'A', tick: 'Nov 30' },
    { id: 'b', value: null, name: 'B', tick: 'Dec 7' },
    { id: 'c', value: -50, name: 'C', tick: 'Dec 14' },
  ];
  it('one focusable button per column, named with its value; the selected one is current and in the tab order', () => {
    const el = columnChart({ columns: cols, selected: 'a', title: 'Net', format: fmt, onActivate: () => {} });
    const b = [...el.querySelectorAll('button')];
    expect(b.map((x) => x.getAttribute('aria-label'))).toEqual(['A: $100', 'B: not known yet', 'C: -$50']);
    expect(b.map((x) => x.tabIndex)).toEqual([0, -1, -1]);
    expect(b[0]!.getAttribute('aria-current')).toBe('true');
    expect(b[2]!.querySelector('.viz-col-bar')!.getAttribute('data-neg')).toBe('true');
    expect(b[1]!.querySelector('.viz-col-none')).not.toBeNull();
    expect(el.querySelector('.viz-ref')).not.toBeNull();
    expect(el.querySelector('.viz-ref-key')!.textContent).toBe('Avg $25');
  });
  it('arrow keys move focus, and select when asked; a click activates', () => {
    const on = vi.fn();
    const el = columnChart({ columns: cols, selected: 'a', title: 'Net', format: fmt, onActivate: on, selectOnArrow: true });
    document.body.append(el);
    const b = [...el.querySelectorAll('button')];
    b[0]!.focus();
    b[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.activeElement).toBe(b[1]);
    expect(on).toHaveBeenLastCalledWith('b');
    b[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(on).toHaveBeenLastCalledWith('c');
    b[0]!.click();
    expect(on).toHaveBeenLastCalledWith('a');
    el.remove();
  });
  it('spare slots keep the columns narrow and at the right', () => {
    const el = columnChart({ columns: cols.slice(0, 2), title: 'Net', format: fmt, onActivate: () => {}, slots: 8 });
    const b = [...el.querySelectorAll<HTMLElement>('button')];
    expect(b.map((x) => [x.style.left, x.style.width])).toEqual([['75%', '12.5%'], ['87.5%', '12.5%']]);
  });
  it('averageOf skips the unknown', () => {
    expect(averageOf([10, null, 20])).toBe(15);
    expect(averageOf([null])).toBeNull();
  });
});

describe('waterfallChart', () => {
  const rows: WaterfallRow[] = [
    { id: 'gross', label: 'Gross', kind: 'start', usd: 1000.4 },
    { id: 'cut', label: 'Company', kind: 'cost', usd: 333.4 },
    { id: 'fuel', label: 'Fuel + DEF', kind: 'cost', usd: 333.4 },
    { id: 'tolls', label: 'Tolls', kind: 'cost', usd: 0 },
    { id: 'net', label: 'Net', kind: 'total', usd: 333.6 },
  ];
  it('prints every row; whole dollars add up to the printed net; a $0 row has no bar', () => {
    const el = waterfallChart({ rows, format: fmt, whole: true });
    const amts = [...el.querySelectorAll('.viz-wf-amt')].map((a) => a.textContent);
    expect(amts.at(-1)).toBe('$334');
    const val = (t: string): number => (t.startsWith('−') ? -1 : 1) * Number(t.replace(/[^0-9]/g, ''));
    expect(amts.slice(0, -1).reduce((t, a) => t + val(a!), 0)).toBe(334);
    expect(amts[3]).toBe('$0');
    expect(el.querySelectorAll('.viz-wf-row')[3]!.querySelector('.viz-wf-bar')).toBeNull();
    expect(el.querySelector('.viz-wf-amt[data-tone="ok"]')).not.toBeNull();
  });
  it('a missing amount says why, and draws no bar', () => {
    const el = waterfallChart({ rows: [rows[0]!, { id: 'fuel', label: 'Fuel', kind: 'cost', usd: null, missing: 'pending' }, { id: 'net', label: 'Net', kind: 'total', usd: null, missing: 'pending' }], format: fmt });
    expect([...el.querySelectorAll('.viz-wf-amt')].map((a) => a.textContent)).toEqual(['$1000', 'pending', 'pending']);
    expect(el.querySelectorAll('.viz-wf-bar')).toHaveLength(1);
  });
});

describe('svg', () => {
  it('makes SVG elements with attributes', () => {
    const el = svg('svg', { viewBox: '0 0 10 10', hidden: false }, svg('line', { x1: 0, 'stroke-dasharray': '4 3' }));
    expect(el.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(el.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(el.firstElementChild!.getAttribute('stroke-dasharray')).toBe('4 3');
  });
});
