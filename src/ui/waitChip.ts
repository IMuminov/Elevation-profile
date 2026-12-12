import { h } from './dom';
import { icon } from './icons';

/** A small warning-coloured chip (clock + words) for a figure that is not final yet, e.g. "1 load waiting for fuel". */
export function waitChip(text: string): HTMLElement {
  return h('span', { class: 'ns-wait-chip' }, icon('clock', 15), h('span', null, text));
}
