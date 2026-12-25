// Today's weight button, under Picked up / Delivered (owner, 2026-12-25): opens the Scale weight sheet for the live load.
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';

/** A key that changes when the button would. */
export const weightKey = (load: Load | null): string => (load ? `${load.id}|${load.scaleLbs ?? ''}` : '');

export function weightButton(load: Load): HTMLElement {
  const saved = load.scaleLbs ? `Weight · ${load.scaleLbs.toLocaleString('en-US')} lb` : 'Add weight';
  const b: HTMLElement = h('button', { type: 'button', class: 'td-pill td-weight', 'data-fkey': `weight:${load.id}`, onclick: () => { void import('./weightSheet').then((m) => m.openWeightSheet({ load, opener: b })); } },
    icon('scale', 18), h('span', null, saved), h('span', { class: 'sr-only' }, ` · ${routeTitle(load)}`));
  return b;
}
