// Map · Shaded · Swiss · Atlas · Satellite · Topo in the terrain options (src/map/terrainControls.ts). It sets the look of the view on screen:
// the normal map's `terrain.basemap`, or the immersive view's own `terrain.immersiveBasemap`.
import { BASEMAPS, type Basemap, type Store } from '../state/store';
import { h } from '../ui/dom';
import { effectiveBasemap } from './basemapMode';

export const BASEMAP_LABELS: Record<Basemap, string> = { map: 'Map', shaded: 'Shaded', swiss: 'Swiss', atlas: 'Atlas', satellite: 'Satellite', topo: 'Topo' };
const BASEMAP_HELP: Record<Basemap, string> = {
  map: 'The road map with height colours, shading and contour lines',
  shaded: 'The road map with strong shading: ridges and valleys stand out',
  swiss: 'The road map with soft, even shading, in the Swiss mapmakers\' style',
  atlas: 'Classic atlas colours by height: green lowlands, brown hills, white peaks',
  satellite: 'Aerial photos (USGS)',
  topo: 'The USGS topographic map',
};

export function createBasemapSwitch(store: Store): { el: HTMLElement; unsub: () => void } {
  const buttons = BASEMAPS.map((m) =>
    h('button', { type: 'button', class: 'bm-btn', 'data-basemap': m, 'aria-pressed': 'false', title: BASEMAP_HELP[m], onclick: () => {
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
