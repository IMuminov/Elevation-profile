import '../../styles/truck.css';
import { createFuelPage, type FuelNow, type FuelPageDeps } from '../../fuel/page';
import type { Store } from '../../state/store';
import { startTruckLive } from '../live/liveController';
import { sharedSettings } from '../state/sharedSettings';
import type { SettingsStore } from '../state/truckSettings';
import { createTruckStore } from '../state/truckStore';
import { createRouteWorker } from '../worker/createWorker';
import { SimulationClient } from '../worker/simulationClient';
import type { Forecast } from './forecast';


export interface TruckApp {
  open(): void;
  close(): void;
  isOpen(): boolean;
  /** Read-only access for the loads' fuel estimates: the same forecast and settings the Truck page uses. */
  forecast: Forecast;
  settings: SettingsStore;
  /** The current route's fuel cards (Today pushes them as a screen). */
  now: FuelNow;
}

let instance: TruckApp | null = null;

/**
 * Loaded on demand (dynamic import); the nav shell shows and hides it (the Trips page). Owns the truck store, the live estimator (reads the position the existing GPS
 * controller writes; no second watcher), the worker client and the page. The page is only hidden when closed, so the
 * map, route, GPS and trip estimates all survive switching views.
 */
export type FuelPageExtras = Pick<FuelPageDeps, 'fuel' | 'loads' | 'syncFillups' | 'showMap' | 'showLoads' | 'showSettings' | 'showTrips' | 'debug'>;

export function mountTruck(app: HTMLElement, store: Store, extras: FuelPageExtras): TruckApp {
  if (instance) return instance;
  const truck = createTruckStore();
  const settings = sharedSettings();
  const client = new SimulationClient(createRouteWorker);
  startTruckLive({ store, truck });
  let openNow = false;
  const page = createFuelPage({ store, truck, settings, client, ...extras });
  app.append(page.el);
  const api: TruckApp = {
    open() {
      openNow = true;
      page.open();
    },
    close() {
      if (!openNow) return;
      openNow = false;
      page.close();
    },
    isOpen: () => openNow,
    forecast: page.forecast,
    settings,
    now: page.now,
  };
  instance = api;
  return api;
}
