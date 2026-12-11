// A recorded day's GPS track (Trip Logger), coloured by speed. Its own source, separate from the planned route.
import type { FeatureCollection } from 'geojson';
import type { ExpressionSpecification, GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { TRIP } from '../config';
import { onShownDay, shownDay } from '../trip/shown';
import { trackBounds, trackFeatures } from '../trip/track';
import type { RecordedDay } from '../trip/types';
import { currentTheme, PALETTES } from './style';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Line colour by the piece's mean speed (mph), from TRIP.trackSpeedStopsMph. */
export function speedColor(): ExpressionSpecification {
  return ['interpolate', ['linear'], ['get', 'mph'], ...TRIP.trackSpeedStopsMph.flatMap(([mph, c]) => [mph, c])] as unknown as ExpressionSpecification;
}

export function mountTripTrackLayer(map: MlMap): void {
  const ensure = (): void => {
    if (map.getSource('trip-track')) return;
    map.addSource('trip-track', { type: 'geojson', data: EMPTY });
    // above the planned route, under the labels
    const before = (map.getStyle().layers ?? []).find((l) => l.type === 'symbol')?.id;
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
    map.addLayer({ id: 'trip-track-casing', type: 'line', source: 'trip-track', layout, paint: { 'line-color': PALETTES[currentTheme()].route.casing, 'line-width': 7 } }, before);
    map.addLayer({ id: 'trip-track', type: 'line', source: 'trip-track', layout, paint: { 'line-color': speedColor(), 'line-width': 4.5 } }, before);
  };
  const draw = (day: RecordedDay | null): void => {
    ensure();
    (map.getSource('trip-track') as GeoJSONSource).setData(day ? trackFeatures(day.points) : EMPTY);
    const b = day ? trackBounds(day.points) : null;
    if (b) map.fitBounds(b, { padding: 48, duration: 900, maxZoom: 15 });
  };
  onShownDay(draw);
  window.addEventListener('ep:theme', () => {
    if (map.getLayer('trip-track-casing')) map.setPaintProperty('trip-track-casing', 'line-color', PALETTES[currentTheme()].route.casing);
  });
  draw(shownDay());
}
