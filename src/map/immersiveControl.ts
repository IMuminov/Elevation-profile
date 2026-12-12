// Immersive view of the Map page: everything but the map goes away (planner, view chips, sheet or chart, stats strip,
// page bar, 3D / night / full-screen buttons, grade sign, legend), so the terrain around the driver fills the screen.
// What stays: zoom, compass, the terrain options (layers), and this control: Exit, Follow / My location, Tilt, Drone;
// the tilt slider along the top (hidden by the Tilt button) and the drone panel at the bottom (src/map/immersiveBar.ts,
// droneController.ts).
// The state is `store.immersive` (not saved); src/ui/layout.ts and src/styles/immersive.css do the hiding.
import * as maplibregl from 'maplibre-gl';
import type { IControl, Map as MlMap } from 'maplibre-gl';
import { IMMERSIVE } from '../config';
import { geoErrorMessage } from '../live/geolocation';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { enterNativeFullscreen, exitNativeFullscreen, nativeOn } from '../ui/fullscreen';
import { icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { mountDrone } from './droneController';
import { createImmersiveBar } from './immersiveBar';

export class ImmersiveControl implements IControl {
  private container: HTMLElement | null = null;
  private cleanup: Array<() => void> = [];

  constructor(private readonly store: Store) {}

  onAdd(map: MlMap): HTMLElement {
    const store = this.store;
    const root = document.documentElement;
    let had3d = store.get().terrain.enabled3d;
    let askedNative = false;
    let meMarker: maplibregl.Marker | null = null;

    const toggle = h('button', { type: 'button', class: 'imm-toggle' });
    const followBtn = h('button', { type: 'button', class: 'imm-follow', 'aria-pressed': 'false' });
    const droneBtn = h('button', { type: 'button', class: 'imm-drone-btn', 'aria-expanded': 'false', 'aria-controls': 'imm-drone' }, icon('drone', 20));
    const tiltBtn = h('button', { type: 'button', class: 'imm-tilt-btn', 'aria-controls': 'imm-tiltbar', title: 'Tilt slider', 'aria-label': 'Tilt slider' }, icon('tilt', 20));
    const tools = h('div', { class: 'maplibregl-ctrl-group imm-tools', hidden: true }, followBtn, tiltBtn, droneBtn);
    this.container = h(
      'div',
      { class: 'maplibregl-ctrl imm-ctrl' },
      h('div', { class: 'maplibregl-ctrl-group' }, toggle),
      tools,
    );

    const set3d = (on: boolean) => {
      const t = store.get().terrain;
      if (t.enabled3d !== on) store.set({ terrain: { ...t, enabled3d: on } });
    };

    const drone = mountDrone(map, store);
    const bar = createImmersiveBar(map, store, drone, set3d);
    (document.getElementById('app') ?? map.getContainer()).append(bar.tiltEl, bar.el);
    const syncTilt = () => tiltBtn.setAttribute('aria-pressed', String(bar.tiltShown()));
    tiltBtn.addEventListener('click', () => { bar.setTilt(!bar.tiltShown()); syncTilt(); });
    syncTilt();

    // layout.ts sets the map's padding on the next frame, and a padding change stops a running camera animation
    const afterLayout = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

    const enter = () => {
      if (store.get().immersive) return;
      had3d = store.get().terrain.enabled3d;
      store.set({ immersive: true });
      set3d(true);
      if (map.getPitch() < 5) afterLayout(() => map.easeTo({ pitch: IMMERSIVE.enterPitch, duration: IMMERSIVE.cameraMs }));
      askedNative = !nativeOn();
      if (askedNative) enterNativeFullscreen();
    };
    const exit = () => {
      if (!store.get().immersive) return;
      store.set({ immersive: false }); // lands a flying drone (droneController.ts)
      bar.setPanel(false);
      meMarker?.remove();
      meMarker = null;
      if (askedNative) exitNativeFullscreen();
      askedNative = false;
      if (!had3d) {
        // the map was flat before: flatten it, then turn 3D off (as the 3D button does)
        afterLayout(() => {
          map.easeTo({ pitch: 0, duration: IMMERSIVE.cameraMs });
          map.once('moveend', () => { if (!store.get().immersive) set3d(false); });
        });
      }
    };
    toggle.addEventListener('click', () => (store.get().immersive ? exit() : enter()));

    // ---- My location / Follow ----------------------------------------------------------------------------
    const locate = () => {
      if (!('geolocation' in navigator)) {
        toast('Geolocation is not available on this device', { type: 'error' });
        return;
      }
      followBtn.setAttribute('aria-busy', 'true');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          followBtn.removeAttribute('aria-busy');
          if (!store.get().immersive) return;
          const at: [number, number] = [pos.coords.longitude, pos.coords.latitude];
          meMarker ??= new maplibregl.Marker({ element: h('div', { class: 'imm-me', 'aria-hidden': 'true' }) });
          meMarker.setLngLat(at).addTo(map);
          map.flyTo({
            center: at,
            zoom: Math.max(map.getZoom(), IMMERSIVE.locateZoom),
            pitch: map.getPitch(),
            duration: IMMERSIVE.cameraMs * 2,
          });
        },
        (err) => {
          followBtn.removeAttribute('aria-busy');
          toast(geoErrorMessage(err.code), { type: 'error', timeoutMs: 6000 });
        },
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: IMMERSIVE.locateTimeoutMs },
      );
    };
    followBtn.addEventListener('click', () => {
      const s = store.get();
      if (s.liveMode === 'off') locate();
      else store.set({ followMode: !s.followMode });
    });

    // ---- Drone ---------------------------------------------------------------------------------------------
    droneBtn.addEventListener('click', () => {
      const open = !bar.panelOpen();
      bar.setPanel(open);
      syncDrone();
    });
    const syncDrone = () => {
      const flying = store.get().drone !== null;
      const label = flying ? 'Drone camera (flying)' : 'Drone camera';
      droneBtn.setAttribute('aria-label', label);
      droneBtn.title = label;
      droneBtn.setAttribute('aria-expanded', String(bar.panelOpen()));
      droneBtn.setAttribute('aria-pressed', String(flying));
    };
    this.cleanup.push(store.subscribe(['drone'], syncDrone));

    // ---- state → buttons and page ------------------------------------------------------------------------
    const sync = () => {
      const s = store.get();
      const on = s.immersive;
      const label = on ? 'Exit immersive view' : 'Immersive view';
      toggle.replaceChildren(icon(on ? 'shrink' : 'immersive', 20));
      toggle.setAttribute('aria-label', label);
      toggle.setAttribute('aria-pressed', String(on));
      toggle.title = label;
      tools.hidden = !on;
      const live = s.liveMode !== 'off';
      const following = live && s.followMode;
      const fLabel = live ? (following ? 'Stop following my position' : 'Follow my position') : 'Show my location';
      followBtn.replaceChildren(icon(live ? 'navArrow' : 'locate', 20));
      followBtn.setAttribute('aria-label', fLabel);
      followBtn.setAttribute('aria-pressed', String(following));
      followBtn.title = fLabel;
      if (on) root.dataset.immersive = '';
      else delete root.dataset.immersive;
      syncDrone();
    };
    this.cleanup.push(store.subscribe(['immersive', 'liveMode', 'followMode'], sync));
    sync();

    // ---- ways out --------------------------------------------------------------------------------------------
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !store.get().immersive) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [role="dialog"]')) return;
      exit();
    };
    // leaving the Map page, or the browser's own full-screen exit (Esc, back swipe), ends the view
    const onTab = (e: Event) => { if ((e as CustomEvent<unknown>).detail !== 'map') exit(); };
    const onNative = () => { if (askedNative && !nativeOn() && store.get().immersive) { askedNative = false; exit(); } };
    const onAsk = () => enter(); // the chart's button (src/ui/profilePanel.ts)
    window.addEventListener('ep:immersive', onAsk);
    window.addEventListener('keydown', onKey);
    window.addEventListener('ep:tab', onTab);
    document.addEventListener('fullscreenchange', onNative);
    document.addEventListener('webkitfullscreenchange', onNative);
    this.cleanup.push(() => {
      window.removeEventListener('ep:immersive', onAsk);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('ep:tab', onTab);
      document.removeEventListener('fullscreenchange', onNative);
      document.removeEventListener('webkitfullscreenchange', onNative);
      bar.off();
      bar.el.remove();
    });
    return this.container;
  }

  onRemove(): void {
    for (const f of this.cleanup) f();
    this.cleanup = [];
    this.container?.remove();
    this.container = null;
  }
}
