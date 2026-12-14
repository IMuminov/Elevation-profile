// The settings backup file: what this device keeps in localStorage that is a setting or something the owner typed
// (truck settings, colours, the fuel-model calibration, the ORS key …). The login is never in it. IndexedDB data
// (recorded days, day facts, weather) is NOT in it either: it is re-read from the bot.
import { DEVICE_BACKUP } from '../config';

export interface DeviceBackup {
  format: typeof DEVICE_BACKUP.format;
  version: typeof DEVICE_BACKUP.version;
  madeAt: string;
  items: Record<string, string>;
}

/** Which localStorage keys belong in the file. */
export function wantedKey(key: string): boolean {
  if (DEVICE_BACKUP.excludedKeys.includes(key)) return false;
  return key.startsWith('ep:') || DEVICE_BACKUP.extraKeys.includes(key);
}

export function makeBackup(read: (k: string) => string | null, keys: string[], now: Date): DeviceBackup {
  const items: Record<string, string> = {};
  for (const k of [...keys].sort()) {
    if (!wantedKey(k)) continue;
    const v = read(k);
    if (v !== null) items[k] = v;
  }
  return { format: DEVICE_BACKUP.format, version: DEVICE_BACKUP.version, madeAt: now.toISOString(), items };
}

export type BackupRead = { ok: true; items: Record<string, string>; madeAt: string } | { ok: false; message: string };

/** Checks a file's text; returns the items to write, or an error in plain English. Unwanted keys in the file are dropped. */
export function readBackup(text: string): BackupRead {
  if (text.length > DEVICE_BACKUP.fileMaxBytes) return { ok: false, message: 'That file is too big to be a settings file.' };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, message: 'That is not a settings file (it could not be read).' };
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return { ok: false, message: 'That is not a settings file.' };
  const o = v as Record<string, unknown>;
  if (o.format !== DEVICE_BACKUP.format) return { ok: false, message: 'That is not a settings file from this app.' };
  if (o.version !== DEVICE_BACKUP.version) return { ok: false, message: 'That settings file is from a different version of the app.' };
  const raw = o.items;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, message: 'That settings file has no settings in it.' };
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > DEVICE_BACKUP.maxItems) return { ok: false, message: 'That settings file has too many items.' };
  const items: Record<string, string> = {};
  for (const [k, val] of entries) {
    if (typeof val !== 'string') return { ok: false, message: 'That settings file is damaged (a value is not text).' };
    if (wantedKey(k)) items[k] = val;
  }
  const madeAt = typeof o.madeAt === 'string' && Number.isFinite(Date.parse(o.madeAt)) ? o.madeAt : '';
  return { ok: true, items, madeAt };
}

/** The date for the confirm sheet, e.g. "Dec 14, 2026" (empty when the file did not say). */
export function backupDateLabel(madeAt: string): string {
  const t = Date.parse(madeAt);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
}

export const backupFileName = (now: Date): string => `elevation-settings-${now.toISOString().slice(0, 10)}.json`;

// ---- the thin storage wrapper ----
export function exportFromStorage(now: Date = new Date()): DeviceBackup {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k) keys.push(k);
  }
  return makeBackup((k) => localStorage.getItem(k), keys, now);
}

/** Replaces this device's settings with the items: every wanted key not in the file is removed first. */
export function importToStorage(items: Record<string, string>): void {
  const old: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && wantedKey(k)) old.push(k);
  }
  for (const k of old) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
}
