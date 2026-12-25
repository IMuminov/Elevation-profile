// Deletes, once per device, what a removed feature had saved. Recorded days, fill-ups, loads and the truck
// calibration are not touched.
import { REMOVED_DATA } from '../config';

type Keys = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function dropDatabase(factory: IDBFactory, name: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request = factory.deleteDatabase(name);
    request.onsuccess = () => resolve(true);
    request.onerror = () => resolve(false);
  });
}

/** True when everything is gone (now or on an earlier start). Never throws; a failure is tried again next start. */
export async function removeRetiredData(storage: Keys, factory: IDBFactory | null): Promise<boolean> {
  try {
    if (storage.getItem(REMOVED_DATA.doneKey) !== null) return true;
    const found: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && REMOVED_DATA.keyPrefixes.some((p) => key.startsWith(p))) found.push(key);
    }
    for (const key of [...found, ...REMOVED_DATA.keys]) storage.removeItem(key);
    if (!factory) return false;
    const dropped = await Promise.all(REMOVED_DATA.databases.map((name) => dropDatabase(factory, name)));
    if (!dropped.every(Boolean)) return false;
    storage.setItem(REMOVED_DATA.doneKey, '1');
    return true;
  } catch {
    return false;
  }
}
