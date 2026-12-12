import type { Feature, FeatureCollection, Point } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { FOLLOW_PAUSE_MS } from '../config';
import type { Store } from '../state/store';
import { bearing } from '../util/geo';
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

  const heading = (): number | null => {
    const s = store.get();
    if (s.position?.heading != null) return s.position.heading;
    const pts = s.profile?.points;
    const i = s.progress?.segmentIndex;
    if (!pts || i == null) return null;
    const a = pts[i];
    const b = pts[Math.min(i + 1, pts.length - 1)];
    return a && b ? bearing([a.lng, a.lat], [b.lng, b.lat]) : null;
  };

  const follow = (force = false) => {
    const s = store.get();
    if (!s.position || s.liveMode === 'off') return;
    if (!force && (!s.followMode || Date.now() < pausedUntil)) return;
    const starting = initialFollow;
    initialFollow = false;
    const center = s.progress && !s.progress.offRoute ? s.progress.snapped : s.position.lngLat;
    // the immersive view keeps the tilt the driver chose; the normal view drives at 60° in 3D
    const pitch = s.immersive ? map.getPitch() : s.terrain.enabled3d ? 60 : 0;
    if (starting) {
      // Complete initial zoom immediately so subsequent GPS updates cannot interrupt it.
      map.jumpTo({ center, zoom: 16, bearing: heading() ?? map.getBearing(), pitch });
    }
    map.easeTo({
      center,
      bearing: heading() ?? map.getBearing(),
      pitch,
      // Keep the vehicle below center to show more of the road ahead.
      offset: [0, map.getContainer().clientHeight * 0.25],
      // Preserve the user's selected zoom on every GPS update.
      duration: 900,
    });
  };

  // Animate only the displayed position; route progress remains based on real fixes.
  type VisualFix = { at: [number, number]; heading: number; off: boolean; accuracy: number };
  let displayed: VisualFix | null = null;
  let target: VisualFix | null = null;
  let frame = 0;
  let lastFix = 0;
  let lastPaint = 0;
  const angleDelta = (a: number, b: number) => ((b - a + 540) % 360) - 180;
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
  const update = () => {
    const s = store.get();
    const src = map.getSource('me') as GeoJSONSource;
    const acc = map.getSource('me-accuracy') as GeoJSONSource;
    if (s.liveMode === 'off' || !s.position) {
      cancelAnimationFrame(frame);
      frame = 0;
      displayed = target = null;
      lastFix = 0;
      src.setData(EMPTY);
      acc.setData(EMPTY);
      refreshBtn();
      return;
    }
    const off = !s.progress || s.progress.offRoute;
    const at = off ? s.position.lngLat : s.progress!.snapped;
    const next: VisualFix = { at: [at[0], at[1]], heading: heading() ?? -1, off, accuracy: s.position.accuracy };
    if (target && target.at[0] === next.at[0] && target.at[1] === next.at[1] &&
        target.heading === next.heading && target.off === next.off && target.accuracy === next.accuracy) return;
    const now = performance.now();
    const duration = lastFix ? Math.max(250, Math.min(1100, (now - lastFix) * 0.9)) : 900;
    // Position and progress can arrive in the same tick; don't treat that as a new GPS cadence.
    if (now - lastFix > 100) lastFix = now;
    target = next;
    cancelAnimationFrame(frame);
    if (!displayed) {
      displayed = next;
      paint(next);
      return;
    }
    const from = displayed;
    const animate = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - now) / duration));
      const lng = from.at[0] + angleDelta(from.at[0], next.at[0]) * t;
      displayed = {
        ...next,
        at: [lng, from.at[1] + (next.at[1] - from.at[1]) * t],
        heading: from.heading < 0 || next.heading < 0 ? next.heading :
          (from.heading + angleDelta(from.heading, next.heading) * t + 360) % 360,
      };
      // Limit GeoJSON worker updates to about 30 fps on mobile Safari.
      if (time - lastPaint >= 30 || t === 1) {
        paint(displayed);
        lastPaint = time;
      }
      frame = t < 1 ? requestAnimationFrame(animate) : 0;
    };
    frame = requestAnimationFrame(animate);
  };
  store.subscribe(['position', 'progress', 'liveMode'], update);
  // the map can start after driving began (it opens with the Map page): show the position at once, not at the next fix
  update();
  store.subscribe(['position', 'progress'], () => follow());

  map.on('movestart', (e) => {
    // immersive: zoom, tilt and turn while following; only dragging the map stops it (below), until "Follow" again
    if (store.get().immersive) return;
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
  map.on('dragstart', () => {
    if (store.get().immersive && store.get().followMode) store.set({ followMode: false });
  });
  // "Follow" in the immersive view: back to the position at once, not at the next fix
  store.subscribe(['followMode'], (s) => {
    if (!s.followMode) return;
    pausedUntil = 0;
    refreshBtn();
    follow(true);
  });
  // the normal view's 10 s pause starts over when the immersive view ends
  store.subscribe(['immersive'], (s) => {
    if (!s.immersive && s.liveMode !== 'off' && !s.followMode) store.set({ followMode: true });
  });
  store.subscribe(['liveMode'], () => {
    initialFollow = true;
    pausedUntil = 0;
    refreshBtn();
    follow();
  });
}
