import type { Feature, FeatureCollection, Point } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { FOLLOW_AHEAD_FRACTION, FOLLOW_PAUSE_MS, LIVE_DRAW_FRAME_MS, MAP_TILT } from '../config';
import type { Store } from '../state/store';
import { blendFix, followOffsetY, mapOnScreen, sameFix, travelHeading, type VisualFix } from './travel';
import { h } from '../ui/dom';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

function arrowImage(): ImageData {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1565c0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(size / 2, 4);
  ctx.lineTo(size - 16, size / 2 + 6);
  ctx.lineTo(size / 2, size / 2 - 2);
  ctx.lineTo(16, size / 2 + 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

export function mountLiveLayer(map: MlMap, store: Store, parent: HTMLElement): void {
  map.addSource('me-accuracy', { type: 'geojson', data: EMPTY });
  map.addSource('me', { type: 'geojson', data: EMPTY });
  map.addImage('me-arrow', arrowImage(), { pixelRatio: 2 });
  // a basemap swap (setStyle) drops images added at runtime; add it back on demand
  map.on('styleimagemissing', (e: { id: string }) => {
    if (e.id === 'me-arrow' && !map.hasImage('me-arrow')) map.addImage('me-arrow', arrowImage(), { pixelRatio: 2 });
  });
  map.addLayer({
    id: 'me-accuracy',
    type: 'circle',
    source: 'me-accuracy',
    paint: {
      'circle-radius': [
        'interpolate',
        ['exponential', 2],
        ['zoom'],
        0,
        ['get', 'r0'],
        22,
        ['*', ['get', 'r0'], 4194304],
      ],
      'circle-color': ['case', ['get', 'offRoute'], '#757575', '#1565c0'],
      'circle-opacity': 0.15,
      'circle-pitch-alignment': 'map',
    },
  });
  map.addLayer({
    id: 'me',
    type: 'circle',
    source: 'me',
    paint: {
      'circle-radius': 9,
      'circle-color': ['case', ['get', 'offRoute'], '#757575', '#1565c0'],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 3,
    },
  });
  map.addLayer({
    id: 'me-heading',
    type: 'symbol',
    source: 'me',
    filter: ['>=', ['get', 'heading'], 0],
    layout: {
      'icon-image': 'me-arrow',
      'icon-size': 0.5,
      'icon-rotate': ['get', 'heading'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });

  let pausedUntil = 0;
  let initialFollow = true;
  const recenterBtn = h(
    'button',
    { type: 'button', class: 'recenter-btn', hidden: true, 'aria-label': 'Re-center on my position' },
    '⌖ Re-center',
  );
  parent.append(recenterBtn);
  const refreshBtn = () => {
    const s = store.get();
    recenterBtn.hidden = !(s.liveMode !== 'off' && Date.now() < pausedUntil);
  };

  const heading = (): number | null => travelHeading(store.get());
  const app = map.getContainer().closest<HTMLElement>('#app');
  const onScreen = (): boolean =>
    mapOnScreen(app?.dataset.tab, !!app?.classList.contains('graph-focus'), document.visibilityState !== 'hidden');
  const pitch = (): number => (store.get().terrain.enabled3d ? MAP_TILT : 0); // 3D: drive at MAP_TILT
  const offset = (): [number, number] =>
    [0, followOffsetY(map.getContainer().clientHeight, map.getPadding(), FOLLOW_AHEAD_FRACTION)];

  /** A one-off glide to the truck: the start of a drive, Re-center, follow switched back on. */
  const follow = (force = false) => {
    const s = store.get();
    if (!s.position || s.liveMode === 'off' || !onScreen()) return;
    if (!force && (!s.followMode || Date.now() < pausedUntil)) return;
    const starting = initialFollow;
    initialFollow = false;
    const center = s.progress && !s.progress.offRoute ? s.progress.snapped : s.position.lngLat;
    if (starting) {
      // Complete initial zoom immediately so subsequent GPS updates cannot interrupt it.
      map.jumpTo({ center, zoom: 16, bearing: heading() ?? map.getBearing(), pitch: pitch() });
    }
    // Preserve the user's selected zoom; keep the vehicle below the centre of the part of the map you can see.
    map.easeTo({ center, bearing: heading() ?? map.getBearing(), pitch: pitch(), offset: offset(), duration: 900 });
  };

  /**
   * While following, the camera moves with the drawn truck in the same steps (LIVE_DRAW_FRAME_MS apart), each one
   * redraw of the map. A camera glide per GPS update kept the map redrawing every frame for the whole drive.
   */
  const camera = (v: VisualFix) => {
    const s = store.get();
    if (initialFollow || s.liveMode === 'off' || !s.followMode || Date.now() < pausedUntil) return;
    map.easeTo({ center: v.at, bearing: v.heading >= 0 ? v.heading : map.getBearing(), pitch: pitch(), offset: offset(), duration: 0 });
  };

  // Animate only the displayed position; route progress remains based on real fixes.
  let displayed: VisualFix | null = null;
  let target: VisualFix | null = null;
  let timer = 0;
  let lastFix = 0;
  /** Something changed while the map was off screen: draw it when the map shows again. */
  let stale = false;
  const stopTimer = () => {
    window.clearTimeout(timer);
    timer = 0;
  };
  const paint = (v: VisualFix) => {
    const f: Feature<Point> = {
      type: 'Feature',
      properties: { heading: v.heading, offRoute: v.off },
      geometry: { type: 'Point', coordinates: v.at },
    };
    (map.getSource('me') as GeoJSONSource).setData(f);
    const mpp = 78271.517 * Math.cos(v.at[1] * Math.PI / 180);
    (map.getSource('me-accuracy') as GeoJSONSource).setData({
      ...f, properties: { ...f.properties, r0: Math.max(v.accuracy, 1) / mpp },
    });
  };
  const draw = (v: VisualFix) => {
    stale = false;
    paint(v);
    camera(v);
  };
  const update = () => {
    const s = store.get();
    const src = map.getSource('me') as GeoJSONSource;
    const acc = map.getSource('me-accuracy') as GeoJSONSource;
    if (s.liveMode === 'off' || !s.position) {
      stopTimer();
      displayed = target = null;
      lastFix = 0;
      stale = false;
      src.setData(EMPTY);
      acc.setData(EMPTY);
      refreshBtn();
      return;
    }
    const off = !s.progress || s.progress.offRoute;
    const at = off ? s.position.lngLat : s.progress!.snapped;
    const next: VisualFix = { at: [at[0], at[1]], heading: heading() ?? -1, off, accuracy: s.position.accuracy };
    if (sameFix(target, next)) return;
    const now = performance.now();
    const duration = lastFix ? Math.max(250, Math.min(1100, (now - lastFix) * 0.9)) : 900;
    // Position and progress can arrive in the same tick; don't treat that as a new GPS cadence.
    if (now - lastFix > 100) lastFix = now;
    target = next;
    stopTimer();
    if (!displayed || !onScreen()) {
      // nothing to glide from, or nobody sees it: jump (an off-screen map is not redrawn at all)
      displayed = next;
      if (onScreen()) draw(next);
      else stale = true;
      return;
    }
    const from = displayed;
    const step = () => {
      timer = 0;
      if (!onScreen()) {
        displayed = next;
        stale = true;
        return;
      }
      const t = Math.min(1, Math.max(0, (performance.now() - now) / duration));
      displayed = blendFix(from, next, t);
      draw(displayed);
      if (t < 1) timer = window.setTimeout(step, LIVE_DRAW_FRAME_MS);
    };
    step();
  };
  store.subscribe(['position', 'progress', 'liveMode'], update);
  // the map can start after driving began (it opens with the Map page): show the position at once, not at the next fix
  update();
  // the first fix of a drive zooms in to the truck; after that the camera moves with the drawn truck (camera())
  store.subscribe(['position', 'progress'], () => { if (initialFollow) follow(); });
  // back on screen (Map page, chart closed, app in front): draw what changed meanwhile
  const shown = () => {
    if (!onScreen()) return;
    if (stale && displayed) draw(displayed);
    if (initialFollow) follow(); // a drive that started while the map was away: zoom in to the truck now
  };
  window.addEventListener('ep:tab', shown);
  window.addEventListener('ep:layout', shown);
  document.addEventListener('visibilitychange', shown);
  map.on('resize', shown); // the chart closed over the map on a phone

  map.on('movestart', (e) => {
    if ((e as { originalEvent?: unknown }).originalEvent && store.get().liveMode !== 'off') {
      pausedUntil = Date.now() + FOLLOW_PAUSE_MS;
      refreshBtn();
      setTimeout(refreshBtn, FOLLOW_PAUSE_MS + 50);
    }
  });
  recenterBtn.addEventListener('click', () => {
    pausedUntil = 0;
    store.set({ followMode: true });
    refreshBtn();
    follow(true);
  });
  // follow switched back on: back to the position at once, not at the next fix
  store.subscribe(['followMode'], (s) => {
    if (!s.followMode) return;
    pausedUntil = 0;
    refreshBtn();
    follow(true);
  });
  store.subscribe(['liveMode'], () => {
    initialFollow = true;
    pausedUntil = 0;
    refreshBtn();
    follow();
  });
}
