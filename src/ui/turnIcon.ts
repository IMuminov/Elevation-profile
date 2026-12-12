// Turn arrows for the next-turn sign: white strokes on the sign's green, 24×24. Left turns are the right ones mirrored
// (the U-turn is drawn turning left, as in the US, and mirrored for a right U-turn).
import type { TurnKind } from '../types';
import { svg } from './dom';

type Shape = 'straight' | 'slight' | 'turn' | 'sharp' | 'uturn' | 'roundabout' | 'arrive' | 'ferry';
const PATHS: Record<Shape, string[]> = {
  straight: ['M12 21V4', 'M6.5 9.5 12 4l5.5 5.5'],
  slight: ['M8 21v-6.6a3 3 0 0 1 .9-2.1L17.5 4', 'M10.5 4h7v7'],
  turn: ['M7 21v-8a3 3 0 0 1 3-3h10', 'M15.5 5.5 20 10l-4.5 4.5'],
  sharp: ['M8 3v9.6a2 2 0 0 0 .9 1.7L18 20', 'M18 13.5V20h-6.5'],
  uturn: ['M16 21V9.5a4.5 4.5 0 0 0-9 0V16', 'M3 12l4 4 4-4'],
  roundabout: ['M12 21v-6.5', 'M8.5 10.5a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0', 'M15 8l5-5', 'M15 3h5v5'],
  arrive: ['M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z', 'M10 9.8a2 2 0 1 0 4 0 2 2 0 1 0-4 0'],
  ferry: ['M3 16h18l-2.5 5h-13z', 'M6 16V10h12v6', 'M12 10V4'],
};
const ICON: Record<TurnKind, [Shape, boolean]> = {
  'slight-right': ['slight', false], right: ['turn', false], 'sharp-right': ['sharp', false], 'uturn-left': ['uturn', false],
  'uturn-right': ['uturn', true], 'sharp-left': ['sharp', true], left: ['turn', true], 'slight-left': ['slight', true],
  'ramp-straight': ['straight', false], 'ramp-right': ['slight', false], 'ramp-left': ['slight', true],
  'exit-right': ['slight', false], 'exit-left': ['slight', true], 'keep-right': ['slight', false], 'keep-left': ['slight', true],
  merge: ['straight', false], 'merge-right': ['slight', false], 'merge-left': ['slight', true], roundabout: ['roundabout', false],
  ferry: ['ferry', false], arrive: ['arrive', false], 'arrive-right': ['arrive', false], 'arrive-left': ['arrive', false],
};

/** The arrow for a turn, or a plain "go straight" arrow when there is none to show. */
export function turnIcon(kind: TurnKind | null): SVGSVGElement {
  const [shape, mirror] = kind ? ICON[kind] : (['straight', false] as const);
  return svg('svg', { viewBox: '0 0 24 24', class: 'nt-icon', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    svg('g', { transform: mirror ? 'translate(24 0) scale(-1 1)' : null }, ...PATHS[shape].map((d) => svg('path', { d }))));
}
