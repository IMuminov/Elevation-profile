// The map's own buttons, under zoom and compass: one flips Map ⇄ Satellite (its icon and name are the look it switches to,
// an icon so the group is as wide as zoom and full screen),
// the other turns 3D terrain on and off. Nothing else to set: the Map look's colours and shading are fixed (MAP_LOOK).
import type { IControl, Map as MlMap } from 'maplibre-gl';
import { MAP_TILT } from '../config';
import type { Basemap, Store } from '../state/store';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { applyTerrainSettings } from './layers';

export const LOOK_LABELS: Record<Basemap, string> = { map: 'Map', satellite: 'Satellite' };
const other = (b: Basemap): Basemap => (b === 'map' ? 'satellite' : 'map');

export class MapButtons implements IControl {
  private container: HTMLElement | null = null;
  private unsub: (() => void) | null = null;

  constructor(private readonly store: Store) {}

  onAdd(map: MlMap): HTMLElement {
    const store = this.store;
    const look = h('button', { type: 'button', class: 'terrain-btn map-look' });
    look.addEventListener('click', () => {
      const t = store.get().terrain;
      store.set({ terrain: { ...t, basemap: other(t.basemap) } });
    });
    const btn3d = h('button', { type: 'button', class: 'terrain-btn terrain-3d', title: '3D terrain' }, '3D');
    btn3d.addEventListener('click', () => {
      const t = store.get().terrain;
      if (!t.enabled3d) {
        store.set({ terrain: { ...t, enabled3d: true } });
        map.easeTo({ pitch: MAP_TILT, duration: 800 });
      } else {
        // listen first: with reduced motion the map is there at once, within easeTo
        map.once('moveend', () => store.set({ terrain: { ...store.get().terrain, enabled3d: false } }));
        map.easeTo({ pitch: 0, duration: 600 });
      }
    });
    const sync = () => {
      const t = store.get().terrain;
      const to = other(t.basemap);
      const next = LOOK_LABELS[to];
      look.replaceChildren(icon(to === 'satellite' ? 'satellite' : 'foldedMap', 22), h('span', { class: 'sr-only' }, next));
      look.title = `Switch to ${next}`;
      look.setAttribute('aria-label', `Switch to ${next}`);
      look.setAttribute('aria-pressed', String(t.basemap === 'satellite'));
      btn3d.setAttribute('aria-pressed', String(t.enabled3d));
    };
    sync();
    this.unsub = store.subscribe(['terrain'], (s) => {
      sync();
      applyTerrainSettings(map, s.terrain);
    });
    this.container = h('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group terrain-ctrl' }, look, btn3d);
    return this.container;
  }

  onRemove(): void {
    this.unsub?.();
    this.container?.remove();
  }
}
