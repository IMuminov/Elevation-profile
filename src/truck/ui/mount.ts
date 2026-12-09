import '../../styles/truck.css';
import type { Store } from '../../state/store';
import { startTruckLive } from '../live/liveController';
import { createSettingsStore, type SettingsStore } from '../state/truckSettings';
import { createTruckStore } from '../state/truckStore';
import { createRouteWorker } from '../worker/createWorker';
import { SimulationClient } from '../worker/simulationClient';
import type { Forecast } from './forecast';
import { createTruckPage } from './page';

export interface TruckApp {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Read-only access for the Finance fuel estimate: the same forecast and settings the Truck page uses. */
  forecast: Forecast;
  settings: SettingsStore;
}

let instance: TruckApp | null = null;

/**
 * Loaded on demand (dynamic import). Owns the truck store, the live estimator (reads the position the existing GPS
 * controller writes; no second watcher), the worker client and the page. The page is only hidden when closed, so the
 * map, route, GPS and trip estimates all survive switching views.
 */
export function mountTruck(app: HTMLElement, store: Store, onClosed: () => void): TruckApp {
  if (instance) return instance;
  const truck = createTruckStore();
  const settings = createSettingsStore(typeof localStorage === 'undefined' ? null : localStorage);
  const client = new SimulationClient(createRouteWorker);
  startTruckLive({ store, truck });
  let openNow = false;
  const page = createTruckPage({ store, truck, settings, client, onClose: () => api.close() });
  app.append(page.el);
  const api: TruckApp = {
    open() {
      openNow = true;
      app.classList.add('truck-open');
      page.open();
    },
    close() {
      if (!openNow) return;
      openNow = false;
      app.classList.remove('truck-open');
      page.close();
      window.dispatchEvent(new Event('ep:layout'));
      onClosed();
    },
    isOpen: () => openNow,
    forecast: page.forecast,
    settings,
  };
  instance = api;
  return api;
}

/** Start only the background live tracking (for a trip that was being tracked when the app was closed). */
export function resumeTruckTracking(app: HTMLElement, store: Store): void {
  mountTruck(app, store, () => {});
}
