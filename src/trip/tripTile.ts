// One labelled figure in the Trips view: label, value, optional note, and where the number comes from.
import { h } from '../ui/dom';

export function tile(label: string, value: string, kind: 'measured' | 'estimated', source: string, note?: string): HTMLElement {
  return h('div', { class: 'tr-tile' },
    h('span', { class: 'tr-tile-label' }, label),
    h('span', { class: 'tr-tile-value' }, value),
    note ? h('span', { class: 'tr-tile-note' }, note) : null,
    h('span', { class: 'tr-tile-src' }, h('b', { class: `tr-tag tr-${kind}` }, kind === 'measured' ? 'Measured' : 'Estimated'), ` ${source}`));
}
