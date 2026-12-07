import { EXAGGERATION_MAX, EXAGGERATION_MIN, EXAGGERATION_STEP } from '../config';
import type { IControl, Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { applyTerrainSettings } from './layers';

export class TerrainControl implements IControl {
  private container: HTMLElement | null = null;
  private unsub: (() => void) | null = null;

  constructor(private readonly store: Store) {}

  onAdd(map: MlMap): HTMLElement {
    const store = this.store;
    const t0 = store.get().terrain;

    const btn3d = h(
      'button',
      {
        type: 'button',
        class: 'terrain-btn',
        'aria-pressed': String(t0.enabled3d),
        title: 'Toggle 3D terrain',
      },
      '3D',
    );
    btn3d.addEventListener('click', () => {
      const t = store.get().terrain;
      if (!t.enabled3d) {
        store.set({ terrain: { ...t, enabled3d: true } });
        map.easeTo({ pitch: 60, duration: 800 });
      } else {
        map.easeTo({ pitch: 0, duration: 600 });
        map.once('moveend', () => store.set({ terrain: { ...store.get().terrain, enabled3d: false } }));
      }
    });

    const update = (patch: Partial<ReturnType<Store['get']>['terrain']>) =>
      store.set({ terrain: { ...store.get().terrain, ...patch } });

    const exag = h('input', {
      type: 'range',
      min: String(EXAGGERATION_MIN),
      max: String(EXAGGERATION_MAX),
      step: String(EXAGGERATION_STEP),
      value: String(t0.exaggeration),
      id: 'terrain-exag',
    });
    exag.addEventListener('input', () => update({ exaggeration: Number(exag.value) }));
    const tint = h('input', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.05',
      value: String(t0.tintOpacity),
      id: 'terrain-tint',
    });
    tint.addEventListener('input', () => update({ tintOpacity: Number(tint.value) }));
    const shade = h('input', { type: 'checkbox', id: 'terrain-shade' });
    shade.checked = t0.hillshade;
    shade.addEventListener('change', () => update({ hillshade: shade.checked }));

    const popover = h(
      'div',
      { class: 'terrain-popover', hidden: true },
      h('label', { for: 'terrain-exag' }, 'Exaggeration', exag),
      h('label', { for: 'terrain-tint' }, 'Color tint', tint),
      h('label', { for: 'terrain-shade', class: 'row' }, shade, ' Hillshade'),
    );
    const btnCfg = h(
      'button',
      { type: 'button', class: 'terrain-btn', 'aria-expanded': 'false', title: 'Terrain settings' },
      '⚙︎ Terrain',
    );
    btnCfg.addEventListener('click', () => {
      const open = popover.hidden;
      popover.hidden = !open;
      btnCfg.setAttribute('aria-expanded', String(open));
    });

    this.container = h('div', { class: 'maplibregl-ctrl terrain-ctrl' }, btn3d, btnCfg, popover);
    this.unsub = store.subscribe(['terrain'], (s) => {
      btn3d.setAttribute('aria-pressed', String(s.terrain.enabled3d));
      applyTerrainSettings(map, s.terrain);
    });
    return this.container;
  }

  onRemove(): void {
    this.unsub?.();
    this.container?.remove();
  }
}
