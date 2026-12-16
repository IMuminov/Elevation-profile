// The exact pin the bot found for a stop's address (load-board-bot src/pin.js), read back safely. Pure.
// An older bot sends no pin, and a pin found for an earlier address of the stop is ignored: then the website looks the
// address up itself, as before.
import type { LngLat } from '../types';
import type { Stop } from './api';

/** house: the building (house number and street checked); street: the house number along its block; city / zip: centre only. */
export type PinPrecision = 'house' | 'street' | 'city' | 'zip';
export interface StopPin { at: LngLat; precision: PinPrecision }

const PRECISIONS: readonly PinPrecision[] = ['house', 'street', 'city', 'zip'];
const norm = (s: unknown): string => String(s ?? '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The address a pin was found for, written the way the bot writes it. */
export const pinKey = (stop: Pick<Stop, 'address' | 'zip'> | null | undefined): string => `${norm(stop?.address)}|${norm(stop?.zip)}`;

/** The stop's saved pin when it is well-formed, in or near the US, and for the stop's current address; else null. */
export function pinOf(stop: Stop | null | undefined): StopPin | null {
  const p: unknown = stop?.pin;
  if (typeof p !== 'object' || p === null) return null;
  const r = p as Record<string, unknown>;
  const lng = r.lng, lat = r.lat, precision = r.precision;
  if (typeof lng !== 'number' || typeof lat !== 'number' || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < -180 || lng > -60 || lat < 15 || lat > 72) return null;
  if (typeof precision !== 'string' || !(PRECISIONS as readonly string[]).includes(precision)) return null;
  if (r.for !== pinKey(stop)) return null;
  return { at: [lng, lat], precision: precision as PinPrecision };
}

/** The pin when it marks the address itself (house or block), not only a city or ZIP centre. */
export function exactPinOf(stop: Stop | null | undefined): StopPin | null {
  const p = pinOf(stop);
  return p && (p.precision === 'house' || p.precision === 'street') ? p : null;
}

/** Identity of a load's two exact pins (null unless both stops have one): a fuel estimate made between other points is redone. */
export function pinsHash(load: { pickup: Stop | null; delivery: Stop | null }): string | null {
  const a = exactPinOf(load.pickup), b = exactPinOf(load.delivery);
  return a && b ? `${a.at[0]},${a.at[1]}>${b.at[0]},${b.at[1]}` : null;
}
