// Whose clock a time is shown on (owner, 2026-12-25; Settings → Local times, on until
// switched off). Off: Eastern, the clock the pay week is
// cut on. On: the clock of the place where it happened (a pickup in New Jersey Eastern, a delivery in Denver Mountain).
// Only what is shown and typed changes: the pay weeks, the recorded days and every length of time stay as they are.
import tzLookup from '@photostructure/tz-lookup';
import { PLACE_TIME, WORK } from '../config';

let local: boolean | null = null;

const read = (): boolean => { try { return localStorage.getItem(PLACE_TIME.key) !== 'eastern'; } catch { return true; } };

/** True while times are shown on the clock of their place. */
export const localTimes = (): boolean => (local ??= read());

/** Every page draws itself again when it is opened, so nothing has to listen. */
export function setLocalTimes(on: boolean): void {
  local = on;
  try { localStorage.setItem(PLACE_TIME.key, on ? 'local' : 'eastern'); } catch { /* private mode: the choice lasts until reload */ }
}

/** The IANA zone at a point; null when it is no point on the map. */
export function zoneAt(lng: number | null | undefined, lat: number | null | undefined): string | null {
  if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  try { return tzLookup(lat, lng) || null; } catch { return null; }
}

/** The zone to show a time on: the place's with local times on (`other` when the place is not known), else `other`. */
export const zoneOr = <T extends string | null>(place: string | null | undefined, other: T): string | T => (localTimes() && place ? place : other);
/** The same, with Eastern for the setting off and for a place not known. */
export const showZone = (place: string | null | undefined): string => zoneOr(place, WORK.weekZone);

/** "EST", "MDT": the zone's short name at that moment. */
export function zoneName(ts: number, zone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(ts).find((p) => p.type === 'timeZoneName')?.value ?? '';
}
