// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dotStrip } from '../../../src/chart/dotStrip';
import { dumbbellChart } from '../../../src/chart/dumbbells';
import { lineChart } from '../../../src/chart/lineChart';

const fmt = (n: number): string => `$${n.toFixed(2)}`;

describe('dotStrip', () => {
  const dots = [{ id: 'a', name: 'A', value: 2.5 }, { id: 'b', name: 'B', value: 1.5 }, { id: 'c', name: 'C', value: 2 }];
  it('one focusable dot per load, named with its value and its distance to the reference; dots under it are marked', () => {
    const el = dotStrip({ title: 'Rate', dots, reference: { name: 'Break-even', value: 1.8 }, format: fmt, empty: 'none' });
    const d = [...el.querySelectorAll<HTMLElement>('.viz-dot')];
    expect(d.map((x) => x.getAttribute('aria-label'))).toEqual([
      'A: $2.50, $0.70 over break-even', 'B: $1.50, $0.30 under break-even', 'C: $2.00, $0.20 over break-even',
    ]);
    expect(d.map((x) => x.tabIndex)).toEqual([0, 0, 0]);
    expect(d.map((x) => x.dataset.under ?? '')).toEqual(['', 'true', '']);
    // the weakest, the strongest and the last are labelled
    expect([...el.querySelectorAll('.viz-dot-val')].map((x) => x.textContent)).toEqual(['$2.50', '$1.50', '$2.00']);
    expect(el.querySelectorAll('.viz-grid').length).toBeGreaterThan(0);
    expect(el.querySelector('.viz-ref-key')!.textContent).toBe('Break-even $1.80');
    expect(el.querySelector('.viz-ref')).not.toBeNull();
    expect(el.querySelector('.sr-only')!.textContent).toContain('1 of 3 under break-even');
  });
  it('fewer than two dots: a sentence, not a plot', () => {
    const el = dotStrip({ title: 'Rate', dots: dots.slice(0, 1), reference: null, format: fmt, empty: 'Two loads are needed.' });
    expect(el.querySelector('.viz-dot')).toBeNull();
    expect(el.querySelector('.viz-empty')!.textContent).toBe('Two loads are needed.');
  });
});

describe('lineChart', () => {
  const pts = [{ id: 'a', x: 0, y: 6.2, name: 'A' }, { id: 'b', x: 10, y: 5.1, name: 'B' }, { id: 'c', x: 30, y: 6.8, name: 'C' }, { id: 'd', x: 40, y: 6.0, name: 'D' }];
  it('one path through the points, a focusable mark per point; the last, lowest and highest are labelled', () => {
    const el = lineChart({ title: 'MPG', points: pts, reference: { name: 'Typical', value: 6.5 }, format: (n) => n.toFixed(1), empty: 'none' });
    expect(el.querySelector('path')!.getAttribute('d')!.split(/[ML]/).filter(Boolean)).toHaveLength(4);
    const m = [...el.querySelectorAll<HTMLElement>('.viz-pt')];
    expect(m.map((x) => x.getAttribute('aria-label'))).toEqual(['A: 6.2', 'B: 5.1', 'C: 6.8', 'D: 6.0']);
    expect(m[3]!.dataset.last).toBe('true');
    expect([...el.querySelectorAll('.viz-pt-val')].map((x) => x.textContent)).toEqual(['5.1', '6.8', '6.0']);
    expect(el.querySelector('.viz-ref-key')!.textContent).toBe('Typical 6.5');
    // x by time: the first at 12 % (clear of the axis labels), the last at 96 %
    expect(m[0]!.style.left).toBe('12%');
    expect(m[3]!.style.left).toBe('96%');
  });
  it('fewer than two points: a sentence', () => {
    const el = lineChart({ title: 'MPG', points: pts.slice(0, 1), reference: null, format: String, empty: 'Need two.' });
    expect(el.querySelector('svg')).toBeNull();
    expect(el.querySelector('.viz-empty')!.textContent).toBe('Need two.');
  });
});

describe('dumbbellChart', () => {
  const rows = [
    { id: 'a', name: 'Dec 8', value: 3.4, reference: 3.9, end: '$50 saved', tone: 'ok' as const },
    { id: 'b', name: 'Dec 5', value: 3.5, reference: 3.6, end: '$10 saved', tone: 'ok' as const },
  ];
  it('a second line under the name is read out too', () => {
    const el = dumbbellChart({ title: 'Price', rows: rows.map((r) => ({ ...r, sub: 'Tulsa' })), keys: ['Paid', 'Pump'], format: fmt, empty: 'none' });
    expect(el.querySelector('.viz-db-row')!.getAttribute('aria-label')).toBe('Dec 8, Tulsa: paid $3.40, pump $3.90, $50 saved');
    expect(el.querySelector('.viz-db-sub')!.textContent).toBe('Tulsa');
  });
  it('a row per fill-up with both prices on one scale and the saving at the end, all in its name', () => {
    const el = dumbbellChart({ title: 'Price', rows, keys: ['Paid', 'Pump'], format: fmt, empty: 'none', note: 'Saved $60' });
    const r = [...el.querySelectorAll<HTMLElement>('.viz-db-row')];
    expect(r.map((x) => x.getAttribute('aria-label'))).toEqual(['Dec 8: paid $3.40, pump $3.90, $50 saved', 'Dec 5: paid $3.50, pump $3.60, $10 saved']);
    const left = (x: HTMLElement, c: string): number => parseFloat(x.querySelector<HTMLElement>(c)!.style.left);
    // one shared scale: the cheapest price paid is furthest left, the dearest pump furthest right
    expect(left(r[0]!, '.is-value')).toBeLessThan(left(r[1]!, '.is-value'));
    expect(left(r[0]!, '.is-ref')).toBeGreaterThan(left(r[1]!, '.is-ref'));
    expect(el.querySelector('.viz-note')!.textContent).toBe('Saved $60');
    // one axis of round prices under the tracks
    expect([...el.querySelectorAll('.viz-db-tick')].map((t) => t.textContent)).toEqual(['$3.40', '$3.60', '$3.80']);
  });
  it('fewer than two rows: a sentence', () => {
    const el = dumbbellChart({ title: 'Price', rows: rows.slice(0, 1), keys: ['Paid', 'Pump'], format: fmt, empty: 'Need two.' });
    expect(el.querySelector('.viz-db-row')).toBeNull();
    expect(el.querySelector('.viz-empty')!.textContent).toBe('Need two.');
  });
});
