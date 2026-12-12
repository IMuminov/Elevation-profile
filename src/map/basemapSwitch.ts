// Map · Satellite · Topo in the terrain options (src/map/terrainControls.ts). It sets the look of the view on screen:
// the normal map's `terrain.basemap`, or the immersive view's own `terrain.immersiveBasemap`.
import { BASEMAPS, type Basemap, type Store } from '../state/store';
import { h } from '../ui/dom';
import { effectiveBasemap } from './basemapMode';

export const BASEMAP_LABELS: Record<Basemap, string> = { map: 'Map', satellite: 'Satellite', topo: 'Topo' };

export function createBasemapSwitch(store: Store): { el: HTMLElement; unsub: () => void } {
  const buttons = BASEMAPS.map((m) =>
    h('button', { type: 'button', class: 'bm-btn', 'data-basemap': m, 'aria-pressed': 'false', onclick: () => {
      const s = store.get();
      store.set({ terrain: { ...s.terrain, ...(s.immersive ? { immersiveBasemap: m } : { basemap: m }) } });
    } }, BASEMAP_LABELS[m]),
  );
  const el = h('div', { class: 'bm-switch', role: 'group', 'aria-label': 'Map style' }, ...buttons);
  const sync = () => {
    const cur = effectiveBasemap(store.get());
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.basemap === cur));
  };
  const unsub = store.subscribe(['terrain', 'immersive'], sync);
  sync();
  return { el, unsub };
}
