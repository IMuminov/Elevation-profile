import type { Feature, FeatureCollection, Point } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { FOLLOW_PAUSE_MS } from '../config';
import type { Store } from '../state/store';
import { bearing } from '../util/geo';
import { h } from '../ui/dom';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

// Lightweight shaded vector sprite, nose pointing north. No external model download.
function truckImage(): ImageData {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const poly = (points: number[][], fill: string) => {
    ctx.beginPath();
    points.forEach(([x,y], i) => i ? ctx.lineTo(x!,y!) : ctx.moveTo(x!,y!));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  // 73-foot combination, with a 53-foot box trailer and aerodynamic sleeper.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(55, 10, 22, 112);
  for (const y of [24, 40, 99, 108]) {
    ctx.fillStyle = '#20252b';
    ctx.fillRect(53, y, 5, 7);
    ctx.fillRect(70, y, 5, 7);
  }
  poly([[56,39],[72,39],[76,44],[76,121],[56,121]], '#64748b');
  poly([[54,37],[71,37],[71,116],[54,116]], '#e2e8f0');
  poly([[54,37],[71,37],[76,44],[59,44]], '#f8fafc');
  poly([[71,37],[76,44],[76,121],[71,116]], '#94a3b8');
  poly([[54,116],[71,116],[76,121],[59,121]], '#475569');
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(55,115,3,3); ctx.fillRect(68,115,3,3);
  poly([[54,34],[54,17],[57,9],[68,9],[72,17],[72,34]], '#2563eb');
  poly([[72,17],[76,22],[76,37],[72,34]], '#1e3a8a');
  poly([[57,9],[68,9],[71,16],[55,16]], '#60a5fa');
  poly([[55,17],[71,17],[70,22],[56,22]], '#172b42');
  poly([[55,24],[71,24],[71,34],[55,34]], '#3b82f6');
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(56,10,3,2); ctx.fillRect(66,10,3,2);
  return ctx.getImageData(0, 0, size, size);
}

export function mountLiveLayer(map: MlMap, store: Store, parent: HTMLElement): void {
  map.addSource('me-accuracy', { type: 'geojson', data: EMPTY });
  map.addSource('me', { type: 'geojson', data: EMPTY });
  map.addImage('me-truck', truckImage(), { pixelRatio: 2 });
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
    id: 'me-heading',
    type: 'symbol',
    source: 'me',
    layout: {
      'icon-image': 'me-truck',
      // Approximate physical scale at street zoom, with a readable minimum and compact maximum.
      'icon-size': ['interpolate', ['exponential', 2], ['zoom'], 10, 0.28, 15, 0.28, 16, 0.35, 17, 0.7, 18, 1.0, 22, 1.0],
      'icon-rotate': ['case', ['>=', ['get', 'heading'], 0], ['get', 'heading'], 0],
      'icon-pitch-alignment': 'map',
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
