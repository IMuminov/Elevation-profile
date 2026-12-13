// One figure tile (label over value) of a `.ns-tiles` row: Today's week, the Weeks tiles.
import { h } from './dom';

export const tile = (label: string, value: string): HTMLElement => h('div', { class: 'ns-tile' }, h('span', { class: 'ns-tile-l' }, label), h('span', { class: 'ns-tile-v' }, value));
