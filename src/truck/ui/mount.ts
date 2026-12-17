import '../../styles/truck.css';
import { createFuelNow, type FuelNow, type FuelNowDeps } from '../../fuel/fuelNow';
import type { Store } from '../../state/store';
import { startTruckLive } from '../live/liveController';
import { sharedSettings } from '../state/sharedSettings';
import type { SettingsStore } from '../state/truckSettings';
import { createTruckStore } from '../state/truckStore';
import { createRouteWorker } from '../worker/createWorker';
import { SimulationClient } from '../worker/simulationClient';
import type { Forecast } from './forecast';

export interface TruckApp {
  /** Read-only access for the loads' fuel estimates: the same forecast and settings Fuel now uses. */
  forecast: Forecast;
  settings: SettingsStore;
  /** The current route's fuel cards (Today pushes them as a screen). */
  now: FuelNow;
}

let instance: TruckApp | null = null;

export type FuelNowExtras = Pick<FuelNowDeps, 'fuel' | 'loads' | 'showMap' | 'showFillups' | 'debug' | 'track'>;

/**
 * Loaded on demand (dynamic import), by Today's Fuel now or a drive still being tracked when the app opened. Owns the
 * truck store, the live estimator (reads the position the existing GPS controller writes; no second watcher), the worker
 * client and the Fuel now cards. Nothing of it is a page of its own since Weeks Part 12.
 */
export function mountTruck(store: Store, extras: FuelNowExtras): TruckApp {
  if (instance) return instance;
  const truck = createTruckStore();
  const settings = sharedSettings();
  const client = new SimulationClient(createRouteWorker);
  startTruckLive({ store, truck });
  const now = createFuelNow({ store, truck, settings, client, ...extras });
  instance = { forecast: now.forecast, settings, now };
  return instance;
}
