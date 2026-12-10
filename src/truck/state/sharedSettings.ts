import { createSettingsStore, type SettingsStore } from './truckSettings';

let instance: SettingsStore | null = null;

/** The one truck-settings store of the app: the Fuel page and the background fuel estimates read and write the same one. */
export function sharedSettings(): SettingsStore {
  instance ??= createSettingsStore(typeof localStorage === 'undefined' ? null : localStorage);
  return instance;
}
