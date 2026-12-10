// The panel of the current map mode. The four cards are built once and only shown/hidden here; the box itself is moved
// by layout.ts (phone: into the elevation sheet, rail: into the side panel under the menu).
import type { MapMode, Store } from '../state/store';
import { h } from './dom';

export type ModeCards = Record<MapMode, HTMLElement[]>;

export function createModeBox(store: Store, cards: ModeCards): HTMLElement {
  const sections = (Object.keys(cards) as MapMode[]).map((m) => ({ m, el: h('div', { class: 'mode-card', 'data-mode': m }, ...cards[m]) }));
  const box = h('div', { class: 'mode-box' }, ...sections.map((s) => s.el));
  const sync = () => {
    const cur = store.get().mapMode;
    for (const s of sections) s.el.hidden = s.m !== cur;
    document.getElementById('app')?.setAttribute('data-map-mode', cur);
  };
  store.subscribe(['mapMode'], sync);
  sync();
  return box;
}
