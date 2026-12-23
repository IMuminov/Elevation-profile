// The two gauges of the driver's view: hours since the last stop, and the speed. The green mark is what is usual.
import { svg } from '../../ui/dom';
import { needle } from './cabMath';

export interface Dial { el: SVGSVGElement; set(value: number, text: string): void }

const R = 58, C = 62;
const polar = (deg: number, r: number): [number, number] => [C + Math.cos((deg * Math.PI) / 180) * r, C + Math.sin((deg * Math.PI) / 180) * r];
const tick = (deg: number, r0: number, r1: number, cls: string): SVGLineElement => {
  const [x1, y1] = polar(deg, r0), [x2, y2] = polar(deg, r1);
  return svg('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), class: cls });
};

export function createDial(max: number, step: number, usual: number | null): Dial {
  const marks: SVGElement[] = [];
  for (let x = 0; x <= max; x += step) {
    const a = needle(x, max), [tx, ty] = polar(a, R - 23);
    marks.push(tick(a, R - 6, R - 13, 'dr-d-tick'), svg('text', { x: tx.toFixed(1), y: (ty + 4).toFixed(1), class: 'dr-d-num' }, String(x)));
  }
  if (usual !== null && usual <= max) marks.push(tick(needle(usual, max), R + 1, R - 14, 'dr-d-usual'));
  const hand = svg('path', { d: `M${C - 7} ${C - 2.5}L${C + R - 17} ${C - 1}V${C + 1}L${C - 7} ${C + 2.5}Z`, class: 'dr-d-hand' });
  const text = svg('text', { x: C, y: C + R - 11, class: 'dr-d-value' });
  const el = svg('svg', { class: 'dr-dial', width: 124, height: 124, viewBox: '0 0 124 124', 'aria-hidden': 'true' },
    svg('circle', { cx: C, cy: C, r: R, class: 'dr-d-face' }), ...marks, hand, svg('circle', { cx: C, cy: C, r: 6, class: 'dr-d-hub' }), text);
  return { el, set(value, t) { hand.setAttribute('transform', `rotate(${needle(value, max).toFixed(1)} ${C} ${C})`); text.textContent = t; } };
}
