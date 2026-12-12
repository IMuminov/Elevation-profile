// Everything the Map page needs, in one lazy chunk: MapLibre, the map's controls and layers. main.ts loads it the first
// time the Map is shown, so an app that opens on Today does not download MapLibre or any tiles.
import { DEFERRED_EXTRAS_MS } from '../config';
import type { ProfileSync } from './profileSync';
import type { Store } from '../state/store';
import type { TollStore } from '../tolls/state';
import type { StyleSpecification } from 'maplibre-gl';
import { createMap, type BasemapState } from './createMap';
import { GradeSignControl } from './gradeSignControl';
import { ImmersiveControl } from './immersiveControl';
import { mountInspectPopup } from './inspectPopup';
import { allowTerrain3d } from './layers';
import { applyBasemapMode, effectiveBasemap } from './basemapMode';
import { mountCameraLift } from './cameraLift';
import { mountTilePreload } from './tilePreload';
import { mountLegend } from './legend';
import { mountLiveLayer } from './liveLayer';
import { mountMarkers } from './markers';
import { mountProfileSync } from './profileSync';
import { mountRouteLayer } from './routeLayer';
import { TerrainControl } from './terrainControls';
import { mountTollLayer } from './tollLayer';
import { mountTripTrackLayer } from './tripTrackLayer';

export interface MapBootDeps {
  container: HTMLElement;
  uiRoot: HTMLElement;
  store: Store;
  tolls: TollStore;
  onBasemap: (s: BasemapState) => void;
  /** Called once the app's layers and controls are on the map. */
  onReady: (sync: ProfileSync) => void;
  /** The basemap style, fetched while this chunk was downloading. */
  style?: Promise<StyleSpecification>;
}

export type { BasemapState };

export function bootMap(d: MapBootDeps): ReturnType<typeof createMap> {
  const { store, uiRoot, tolls } = d;
  const handle = createMap(d.container, store, d.onBasemap, d.style);
  const { map } = handle;
  void handle.loaded.then(() => {
    mountCameraLift(map); // tilts near 90° keep the camera in the air
    mountTilePreload(map, store); // the immersive view's photos and terrain, fetched ahead
    map.addControl(new ImmersiveControl(store), 'top-right'); // above the terrain buttons: Exit stays at the top
    map.addControl(new TerrainControl(store), 'top-right');
    map.addControl(new GradeSignControl(store), 'top-right'); // under the map's buttons: clear of the side panel on iPad and the sheet on phones
    mountLegend(map, store, uiRoot);
    mountInspectPopup(map);
    mountMarkers(map, store);
    mountRouteLayer(map, store); // draws the latest routes once, then follows the store
    mountTollLayer(map, store, tolls);
    mountTripTrackLayer(map); // a recorded day (Trips → Recorded → Show on map)
    const sync = mountProfileSync(map, store);
    mountLiveLayer(map, store, uiRoot);
    d.onReady(sync);
    // optional extras (3D terrain, contours) wait until the route is drawn / the map has settled
    let extras = false;
    const startExtras = () => {
      if (extras) return;
      extras = true;
      allowTerrain3d(map, store.get().terrain, effectiveBasemap(store.get()), store.get().immersive);
      // contours (and maplibre-contour) are their own chunk: only fetched when the extras start
      import('./contours')
        .then((c) => {
          c.mountContours(map, store);
          applyBasemapMode(map, effectiveBasemap(store.get()), store.get().terrain, store.get().immersive); // contours only on the Map look
        })
        .catch((err: unknown) => console.warn('Contours unavailable', err));
    };
    const maybeExtras = () => {
      if (extras || store.get().routeStatus === 'loading') return;
      window.setTimeout(startExtras, DEFERRED_EXTRAS_MS);
    };
    map.once('idle', () => {
      maybeExtras();
      store.subscribe(['routeStatus'], maybeExtras);
    });
  });
  return handle;
}
