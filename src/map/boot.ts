// Everything the Map page needs, in one lazy chunk: MapLibre, the map's controls and layers. main.ts loads it the first
// time the Map is shown, so an app that opens on Today does not download MapLibre or any tiles.
import type { ProfileSync } from './profileSync';
import type { Store } from '../state/store';
import type { TollStore } from '../tolls/state';
import type { StyleSpecification } from 'maplibre-gl';
import { createMap, type BasemapState } from './createMap';
import { GradeSignControl } from './gradeSignControl';
import { mountInspectPopup } from './inspectPopup';
import { MapButtons } from './mapButtons';
import { mountLiveLayer } from './liveLayer';
import { mountMarkers } from './markers';
import { mountProfileSync } from './profileSync';
import { mountRouteLayer } from './routeLayer';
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
    map.addControl(new MapButtons(store), 'top-right');
    map.addControl(new GradeSignControl(store), 'top-right'); // under the map's buttons: clear of the side panel on iPad and the sheet on phones
    mountInspectPopup(map);
    mountMarkers(map, store);
    mountRouteLayer(map, store); // draws the latest routes once, then follows the store
    mountTollLayer(map, store, tolls);
    mountTripTrackLayer(map); // a recorded day (Trips → Recorded → Show on map)
    const sync = mountProfileSync(map, store);
    mountLiveLayer(map, store, uiRoot);
    d.onReady(sync);
  });
  return handle;
}
