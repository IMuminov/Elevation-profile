// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { dotStrip } from '../../../src/chart/dotStrip';
import { lineChart } from '../../../src/chart/lineChart';
import { chartTooltip, nearestIndex } from '../../../src/chart/tooltip';

/** A pointer event of a kind (jsdom's PointerEvent may not carry pointerType from its init). */
function pointer(type: string, pointerType: 'mouse' | 'touch' | 'pen', clientX = 0): Event {
  const e = new MouseEvent(type, { bubbles: type !== 'pointerenter' && type !== 'pointerleave', clientX });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  return e;
}

function setup(): { host: HTMLElement; a: HTMLElement; b: HTMLElement; outside: HTMLElement; tip: ReturnType<typeof chartTooltip> } {
  const host = document.createElement('div');
  const a = document.createElement('span'), b = document.createElement('span'), outside = document.createElement('button');
  a.tabIndex = 0; b.tabIndex = 0;
  host.append(a, b);
  document.body.append(host, outside);
  const tip = chartTooltip(host);
  tip.bind(a, 'A: $1');
  tip.bind(b, () => 'B: $2');
  return { host, a, b, outside, tip };
}

afterEach(() => { document.body.replaceChildren(); });

describe('chartTooltip', () => {
  it('mouse: shows on hover, hides on leave', () => {
    const { a, tip } = setup();
    a.dispatchEvent(pointer('pointerenter', 'mouse'));
    expect(tip.el.hidden).toBe(false);
    expect(tip.el.textContent).toBe('A: $1');
    a.dispatchEvent(pointer('pointerleave', 'mouse'));
    expect(tip.el.hidden).toBe(true);
  });

  it('touch: a tap shows it and it stays through the pointerleave that ends the tap', () => {
    const { a, tip } = setup();
    a.dispatchEvent(pointer('pointerdown', 'touch'));
    a.focus(); // a tap focuses the mark too
    a.dispatchEvent(pointer('pointerleave', 'touch'));
    expect(tip.el.hidden).toBe(false);
    expect(tip.el.textContent).toBe('A: $1');
    expect(a.dataset.hot).toBe('true');
  });

  it('touch: a tap on another mark moves it; a tap elsewhere or Escape takes it down', () => {
    const { a, b, outside, tip } = setup();
    a.dispatchEvent(pointer('pointerdown', 'pen'));
    b.dispatchEvent(pointer('pointerdown', 'touch'));
    expect(tip.el.textContent).toBe('B: $2');
    expect(a.dataset.hot).toBeUndefined();
    outside.dispatchEvent(pointer('pointerdown', 'touch'));
    expect(tip.el.hidden).toBe(true);
    b.dispatchEvent(pointer('pointerdown', 'touch'));
    expect(tip.el.hidden).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(tip.el.hidden).toBe(true);
  });

  it('keyboard: shows on focus, follows focus, hides on blur and on Escape', () => {
    const { a, b, outside, tip } = setup();
    a.focus();
    expect(tip.el.textContent).toBe('A: $1');
    b.focus();
    expect(tip.el.hidden).toBe(false);
    expect(tip.el.textContent).toBe('B: $2');
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tip.el.hidden).toBe(true);
    a.focus();
    outside.focus();
    expect(tip.el.hidden).toBe(true);
  });
});

describe('nearestIndex', () => {
  it('the nearest value; the first of a tie; -1 for none', () => {
    expect(nearestIndex([10, 20, 30], 24)).toBe(1);
    expect(nearestIndex([10, 20, 30], 26)).toBe(2);
    expect(nearestIndex([10, 20], 15)).toBe(0);
    expect(nearestIndex([], 5)).toBe(-1);
  });
});

describe('one hit layer for close marks (G3, G4)', () => {
  // 16 dots on a 360 px plot sit ~18 px apart: their 44 px boxes overlap, so the plot picks the nearest across
  const dots = Array.from({ length: 16 }, (_, i) => ({ id: `d${i}`, name: `L${i}`, value: 1 + (i % 4) / 10 }));
  const layout = (plot: HTMLElement): void => {
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 120, right: 360, bottom: 120, x: 0, y: 0, toJSON: () => ({}) });
  };

  it('dot strip: a tap anywhere picks the one dot nearest across and keeps its tooltip; every dot stays focusable', () => {
    const el = dotStrip({ title: 'Rate', dots, reference: null, format: (n) => `$${n.toFixed(2)}`, empty: 'none' });
    document.body.append(el);
    const plot = el.querySelector<HTMLElement>('.viz-dots-plot')!;
    layout(plot);
    const marks = [...el.querySelectorAll<HTMLElement>('.viz-dot')];
    expect(marks.every((m) => m.tabIndex === 0)).toBe(true);
    // the 6th dot's centre: 12 % + (5.5 / 16) × 88 % of 360 px
    const x6 = ((12 + (5.5 / 16) * 88) / 100) * 360;
    plot.dispatchEvent(pointer('pointerdown', 'touch', x6 + 4));
    const tip = el.querySelector<HTMLElement>('.viz-tip')!;
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe(marks[5]!.getAttribute('aria-label'));
    expect(marks[5]!.dataset.hot).toBe('true');
    plot.dispatchEvent(pointer('pointerleave', 'touch'));
    expect(tip.hidden).toBe(false);
    // the mouse: hover follows the nearest dot
    document.dispatchEvent(pointer('pointerdown', 'mouse'));
    plot.dispatchEvent(pointer('pointermove', 'mouse', x6 + 20));
    expect(tip.textContent).toBe(marks[6]!.getAttribute('aria-label'));
    plot.dispatchEvent(pointer('pointerleave', 'mouse'));
    expect(tip.hidden).toBe(true);
    // the keyboard reaches each dot
    marks[2]!.focus();
    expect(tip.textContent).toBe(marks[2]!.getAttribute('aria-label'));
  });

  it('line chart: the same, by the points\' x', () => {
    const pts = Array.from({ length: 16 }, (_, i) => ({ id: `p${i}`, x: i, y: 6 + (i % 3) / 10, name: `P${i}` }));
    const el = lineChart({ title: 'MPG', points: pts, reference: null, format: (n) => n.toFixed(1), empty: 'none' });
    document.body.append(el);
    const plot = el.querySelector<HTMLElement>('.viz-line-plot')!;
    layout(plot);
    const marks = [...el.querySelectorAll<HTMLElement>('.viz-pt')];
    plot.dispatchEvent(pointer('pointerdown', 'touch', (parseFloat(marks[9]!.style.left) / 100) * 360 - 3));
    expect(el.querySelector('.viz-tip')!.textContent).toBe('P9: 6.0');
  });
});
