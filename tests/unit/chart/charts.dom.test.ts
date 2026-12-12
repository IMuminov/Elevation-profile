// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { averageOf, columnChart } from '../../../src/chart/columns';
import { printedAmounts, waterfallChart } from '../../../src/chart/waterfall';
import { CHARTS } from '../../../src/config';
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
  it('the columns share the width; the slot width is capped by CSS (few weeks sit together, centred), the gap is config', () => {
    const el = columnChart({ columns: cols.slice(0, 2), title: 'Net', format: fmt, onActivate: () => {} });
    const b = [...el.querySelectorAll<HTMLElement>('button')];
    expect(b.map((x) => [x.style.left, x.style.width])).toEqual([['0%', '50%'], ['50%', '50%']]);
    expect(el.style.getPropertyValue('--viz-slots')).toBe('2');
    expect(el.style.getPropertyValue('--viz-slot-max')).toBe(`${CHARTS.columnSlotMaxPx}px`);
    expect(el.style.getPropertyValue('--viz-gap')).toBe(`${CHARTS.gapPx}px`);
    expect(el.querySelector('.viz-cols-body')).not.toBeNull();
  });
  it('fewer than two columns: a sentence, not a single column', () => {
    const el = columnChart({ columns: cols.slice(0, 1), title: 'Net', format: fmt, onActivate: () => {}, empty: 'Two weeks are needed.' });
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('.viz-empty')!.textContent).toBe('Two weeks are needed.');
    expect(el.querySelector('.viz-title')!.textContent).toBe('Net');
  });
  it('a given average (a week split across two months counts once) replaces the columns\' own', () => {
    const el = columnChart({ columns: cols, title: 'Net', format: fmt, onActivate: () => {}, average: { value: 40, count: 2 } });
    expect(el.querySelector('.viz-ref-key')!.textContent).toBe('Avg $40');
    expect(el.querySelector('.sr-only')!.textContent).toBe(' Average $40 over 2 weeks.');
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
    const el = waterfallChart({ rows, format: fmt, step: 1 });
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

describe('waterfallChart, more', () => {
  const cents = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;
  const val = (t: string): number => (t.startsWith('−') ? -1 : 1) * Number(t.replace(/[^0-9.]/g, ''));
  it('cents: the printed rows add up to the printed net exactly', () => {
    const r: WaterfallRow[] = [
      { id: 'gross', label: 'Gross', kind: 'start', usd: 10.006 },
      { id: 'cut', label: 'Company', kind: 'cost', usd: 3.334 },
      { id: 'fuel', label: 'Fuel', kind: 'cost', usd: 3.334 },
      { id: 'net', label: 'Net', kind: 'total', usd: 3.338 },
    ];
    // each rounded alone: $10.01 − $3.33 − $3.33 = $3.35, a cent off the printed $3.34
    expect(printedAmounts(r).map((v) => Math.round(v! * 100))).toEqual([1001, -333, -333, 334]);
    const c = printedAmounts(r, 0.01).map((v) => Math.round(v! * 100));
    expect(c[0]! + c[1]! + c[2]!).toBe(c[3]);
    expect(c[3]).toBe(334);
    // each moves by at most a cent from its own rounding
    c.forEach((v, i) => expect(Math.abs(v - [1001, -333, -333, 334][i]!)).toBeLessThanOrEqual(1));
    const el = waterfallChart({ rows: r, format: cents, step: 0.01 });
    const amts = [...el.querySelectorAll('.viz-wf-amt')].map((a) => a.textContent!);
    expect(Math.round(amts.slice(0, -1).reduce((t, a) => t + val(a), 0) * 100)).toBe(Math.round(val(amts.at(-1)!) * 100));
  });
  it('every row is focusable and named with its amount and what it leaves', () => {
    const el = waterfallChart({ rows: [
      { id: 'gross', label: 'Gross', kind: 'start', usd: 1000 },
      { id: 'cut', label: 'Company', kind: 'cost', usd: 120 },
      { id: 'net', label: 'Net', kind: 'total', usd: 880 },
    ], format: fmt, step: 1 });
    document.body.append(el);
    const li = [...el.querySelectorAll<HTMLElement>('.viz-wf-row')];
    expect(li.map((x) => x.tabIndex)).toEqual([0, 0, 0]);
    expect(li.map((x) => x.getAttribute('aria-label'))).toEqual(['Gross: $1000', 'Company: − $120 · leaves $880', 'Net: $880']);
    li[1]!.focus();
    expect(el.querySelector<HTMLElement>('.viz-tip')!.hidden).toBe(false);
    expect(el.querySelector('.viz-tip')!.textContent).toBe('Company − $120 · leaves $880');
    expect(el.style.getPropertyValue('--viz-wf-bar')).toBe(`${CHARTS.waterfallBarPx}px`);
    el.remove();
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
