// The two choices beside the tightness numbers: habits on or off, and the date to learn from. Kept on this device.
import { DRIVER } from '../config';

export interface DriverPrefs {
  /** Off: loads ahead show the plain estimate. Labels, on-time results and facts stay. */ on: boolean;
  /** 'YYYY-MM-DD': learn only from loads that ended on or after it (null: all of them). */ learnFrom: string | null;
}
interface Storage { getItem(k: string): string | null; setItem(k: string, v: string): void }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const validDate = (x: unknown): x is string => typeof x === 'string' && DATE.test(x) && Number.isFinite(Date.parse(`${x}T00:00:00`));

export function readPrefs(storage: Storage | null): DriverPrefs {
  try {
    const x: unknown = JSON.parse(storage?.getItem(DRIVER.prefsKey) ?? 'null');
    if (typeof x === 'object' && x !== null) {
      const o = x as Record<string, unknown>;
      return { on: o.on !== false, learnFrom: validDate(o.learnFrom) ? o.learnFrom : null };
    }
  } catch { /* nothing kept */ }
  return { on: true, learnFrom: null };
}

export function writePrefs(storage: Storage | null, prefs: DriverPrefs): void {
  try { storage?.setItem(DRIVER.prefsKey, JSON.stringify(prefs)); } catch { /* storage full or blocked */ }
}

/** Midnight at the start of the date, on this device's clock. */
export const learnFromTs = (date: string | null): number | null => (date === null ? null : Date.parse(`${date}T00:00:00`));
