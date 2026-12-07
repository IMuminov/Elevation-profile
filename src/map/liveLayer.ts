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
    if (!s.progress || s.liveMode === 'off') return;
    if (!force && (!s.followMode || Date.now() < pausedUntil)) return;
    const starting = initialFollow;
    initialFollow = false;
    map.easeTo({
      ...(starting ? { zoom: 16 } : {}),
      center: s.progress.offRoute && s.position ? s.position.lngLat : s.progress.snapped,
      bearing: heading() ?? map.getBearing(),
      pitch: s.terrain.enabled3d ? 60 : 0,
      // Keep the vehicle below center to show more of the road ahead.
      offset: [0, map.getContainer().clientHeight * 0.25],
      // Preserve the user's selected zoom on every GPS update.
      duration: 900,
    });
  };

  const update = () => {
    const s = store.get();
    const src = map.getSource('me') as GeoJSONSource;
    const acc = map.getSource('me-accuracy') as GeoJSONSource;
    if (s.liveMode === 'off' || !s.position) {
      src.setData(EMPTY);
      acc.setData(EMPTY);
      refreshBtn();
      return;
    }
    const off = !s.progress || s.progress.offRoute;
    const at = off ? s.position.lngLat : s.progress!.snapped;
    const h0 = heading();
    const f: Feature<Point> = {
      type: 'Feature',
      properties: { heading: h0 ?? -1, offRoute: off },
      geometry: { type: 'Point', coordinates: at },
    };
    src.setData(f);
    const mppZ0 = 78271.517 * Math.cos((at[1] * Math.PI) / 180);
    acc.setData({
      ...f,
      properties: { ...f.properties, r0: Math.max(s.position.accuracy, 1) / mppZ0 },
    });
  };
  store.subscribe(['position', 'progress', 'liveMode'], update);
  store.subscribe(['progress'], () => follow());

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
  store.subscribe(['liveMode'], () => {
    initialFollow = true;
    pausedUntil = 0;
    refreshBtn();
    follow();
  });
}
