import type { IControl, Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import { EXAGGERATION_MAX, EXAGGERATION_MIN, EXAGGERATION_STEP, MAP_TILT } from '../config';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { applyTheme, setTheme } from '../util/theme';
import { isReliefLook } from './lookPaint';
import { effectiveBasemap } from './basemapMode';
import { createBasemapSwitch } from './basemapSwitch';
import { applyTerrainSettings } from './layers';
import { createTiltSlider } from './tiltSlider';

export class TerrainControl implements IControl {
  private container: HTMLElement | null = null;
  private unsub: (() => void) | null = null;
  private offDoc: (() => void) | null = null;

  constructor(private readonly store: Store) {}

  onAdd(map: MlMap): HTMLElement {
    const store = this.store;
    const t0 = store.get().terrain;

    const btn3d = h(
      'button',
      {
        type: 'button',
        class: 'terrain-btn terrain-3d',
        'aria-pressed': String(t0.enabled3d),
        title: 'Toggle 3D terrain',
      },
      '3D',
    );
    btn3d.addEventListener('click', () => {
      const t = store.get().terrain;
      if (!t.enabled3d) {
        store.set({ terrain: { ...t, enabled3d: true } });
        map.easeTo({ pitch: MAP_TILT, duration: 800 });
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

    const exagVal = h('output', { class: 'tp-val', for: 'terrain-exag' });
    const tintVal = h('output', { class: 'tp-val', for: 'terrain-tint' });
    const showVals = (t: ReturnType<Store['get']>['terrain']) => {
      exagVal.textContent = `${Math.round(t.exaggeration * 10) / 10}×`; // 1.5×, 3×
      tintVal.textContent = `${Math.round(t.tintOpacity * 100)}%`;
    };
    showVals(t0);

    const basemapSwitch = createBasemapSwitch(store);
    // tilting above 0° turns 3D terrain on, as the 3D button does
    const tiltSlider = createTiltSlider(map, 'terrain-tilt', (p) => { if (p > 0 && !store.get().terrain.enabled3d) update({ enabled3d: true }); });
    const restrictions = h('input', { type: 'checkbox', id: 'idot-layer' });
    restrictions.checked = true;
    restrictions.addEventListener('change', () =>
      map.setLayoutProperty('idot-restrictions', 'visibility', restrictions.checked ? 'visible' : 'none'));
    const popover = h(
      'div',
      { class: 'terrain-popover', hidden: true },
      h('div', { class: 'tp-title' }, 'Map style'),
      basemapSwitch.el,
      h('div', { class: 'tp-title' }, 'Terrain'),
      tiltSlider.el,
      h('label', { for: 'terrain-exag' }, h('span', { class: 'tp-row' }, 'Exaggeration', exagVal), exag),
      h('label', { for: 'terrain-tint' }, h('span', { class: 'tp-row' }, 'Color tint', tintVal), tint),
      h('label', { for: 'terrain-shade', class: 'row' }, shade, 'Hillshade'),
      h('label', { for: 'idot-layer', class: 'row' }, restrictions, 'Illinois DOT truck restrictions'),
    );
    const btnCfg = h(
      'button',
      {
        type: 'button',
        class: 'terrain-btn terrain-cfg',
        'aria-expanded': 'false',
        'aria-label': 'Terrain options',
        title: 'Terrain options',
      },
      icon('layers', 18),
    );
    btnCfg.addEventListener('click', () => {
      const open = popover.hidden;
      popover.hidden = !open;
      btnCfg.setAttribute('aria-expanded', String(open));
    });

    const onDocDown = (e: PointerEvent) => {
      if (!popover.hidden && this.container && !this.container.contains(e.target as Node)) {
        popover.hidden = true;
        btnCfg.setAttribute('aria-expanded', 'false');
      }
    };
    document.addEventListener('pointerdown', onDocDown);
    this.offDoc = () => document.removeEventListener('pointerdown', onDocDown);

    const root = document.documentElement;
    applyTheme();
    const themeBtn = h('button', { type: 'button', class: 'terrain-btn theme-toggle' });
    const refreshTheme = () => {
      const dark = root.dataset.theme === 'dark';
      themeBtn.textContent = dark ? '☀' : '☾';
      themeBtn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
      themeBtn.setAttribute('aria-label', themeBtn.title);
      themeBtn.setAttribute('aria-pressed', String(dark));
    };
    refreshTheme();
    themeBtn.addEventListener('click', () => {
      setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'); // also the browser bar colour, and tells the map to repaint
      refreshTheme();
    });
    this.container = h('div', { class: 'maplibregl-ctrl maplibregl-ctrl-group terrain-ctrl' }, btn3d, btnCfg, themeBtn, popover);
    const unsubTerrain = store.subscribe(['terrain', 'immersive'], (s) => {
      btn3d.setAttribute('aria-pressed', String(s.terrain.enabled3d));
      exag.value = String(s.terrain.exaggeration);
      showVals(s.terrain);
      const mode = effectiveBasemap(s);
      tint.disabled = mode !== 'map'; // the colour tint is only drawn on the Map look
      shade.disabled = mode === 'satellite' || isReliefLook(mode); // photos have real shadows; relief looks are the shading
      applyTerrainSettings(map, s.terrain, mode, s.immersive);
    });
    const mode0 = effectiveBasemap(store.get());
    tint.disabled = mode0 !== 'map';
    shade.disabled = mode0 === 'satellite' || isReliefLook(mode0);
    this.unsub = () => { unsubTerrain(); basemapSwitch.unsub(); tiltSlider.off(); };
    return this.container;
  }

  onRemove(): void {
    this.unsub?.();
    this.offDoc?.();
    this.container?.remove();
  }
}
