import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { buildGradeGradient } from '../profile/gradeGradient';
import type { Store } from '../state/store';
import type { LngLat, Profile, Segment } from '../types';
import { bbox, bearing } from '../util/geo';
import { rafThrottle } from '../util/debounce';
import { indexAtDistance, nearestPointOnPolyline, pointAtDistance } from '../util/polyline';
import { ensureRouteLayers } from './routeLayer';

const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

export interface ProfileSync {
  flyToDistance(d: number): void;
  fitSection(seg: Segment): void;
}

export function mountProfileSync(map: MlMap, store: Store): ProfileSync {
  ensureRouteLayers(map);
  map.addSource('hover-point', { type: 'geojson', data: EMPTY_FC });
  map.addLayer({
    id: 'hover-point',
    type: 'circle',
    source: 'hover-point',
    paint: {
      'circle-radius': 7,
      'circle-color': '#ffffff',
      'circle-stroke-color': '#263238',
      'circle-stroke-width': 3,
    },
  });

  let pts: LngLat[] = [];
  let ds: Float64Array = new Float64Array(0);
  let current: Profile | null = null;

  const applyProfile = () => {
    const p = store.get().profile;
    if (p === current) return;
    current = p;
    const src = map.getSource('route') as GeoJSONSource | undefined;
    if (!src) return;
    if (!p) {
      pts = [];
      ds = new Float64Array(0);
      map.setPaintProperty('route-line', 'line-gradient', undefined);
      map.setPaintProperty('route-line', 'line-color', '#1565c0');
      return;
    }
    pts = p.points.map((q) => [q.lng, q.lat] as LngLat);
    ds = Float64Array.from(p.points, (q) => q.d);
    const feature: Feature<LineString> = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: pts },
    };
    src.setData(feature);
    map.setPaintProperty('route-line', 'line-gradient', buildGradeGradient(p.points) as never);
  };
  store.subscribe(['profile'], applyProfile);

  // Re-applying route geometry (routeLayer) happens before the profile exists; if the profile is already
  // there when this is mounted, apply immediately.
  applyProfile();

  const hoverSrc = () => map.getSource('hover-point') as GeoJSONSource;
  store.subscribe(['hoverDistance'], (s) => {
    const d = s.hoverDistance;
    if (d == null || pts.length === 0) {
      hoverSrc().setData(EMPTY_FC);
      return;
    }
    const f: Feature<Point> = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: pointAtDistance(ds, pts, d) },
    };
    hoverSrc().setData(f);
  });

  const setHoverFromMap = rafThrottle((lng: number, lat: number) => {
    if (pts.length < 2) return;
    const r = nearestPointOnPolyline(pts, [lng, lat]);
    const a = ds[r.index]!;
    const b = ds[Math.min(r.index + 1, ds.length - 1)]!;
    store.set({ hoverDistance: a + (b - a) * r.t });
  });
  map.on('mousemove', 'route-line', (e) => setHoverFromMap(e.lngLat.lng, e.lngLat.lat));
  map.on('mouseleave', 'route-line', () => store.set({ hoverDistance: null }));

  return {
    flyToDistance(d) {
      if (pts.length === 0) return;
      const center = pointAtDistance(ds, pts, d);
      const i = indexAtDistance(ds, d);
      const a = pts[Math.min(i, pts.length - 2)]!;
      const b = pts[Math.min(i + 1, pts.length - 1)]!;
      const t = store.get().terrain;
      map.flyTo({
        center,
        zoom: Math.max(map.getZoom(), 11),
        pitch: t.enabled3d ? 60 : 0,
        bearing: bearing(a, b),
      });
    },
    fitSection(seg) {
      if (pts.length === 0) return;
      const i0 = indexAtDistance(ds, seg.startD);
      const i1 = Math.max(i0 + 1, indexAtDistance(ds, seg.endD));
      const slice = pts.slice(i0, i1 + 1);
      if (slice.length < 2) return;
      const panel = document.querySelector('.profile-panel')?.getBoundingClientRect();
      map.fitBounds(bbox(slice), {
        padding: { top: 80, bottom: (panel?.height ?? 0) + 40, left: 40, right: 70 },
        maxZoom: 13,
        duration: 800,
      });
    },
  };
}
