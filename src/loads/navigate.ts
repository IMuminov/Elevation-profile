// "Navigate" on Today: the stop the truck drives to next, as a Google Maps link that starts the directions. Pure.
// The link is Google's own universal one: the Google Maps app opens it on a phone or an iPad, a browser elsewhere.
import { LOADS_UI } from '../config';
import type { TripStatus } from '../work/types';
import type { Load } from './api';
import { stopQueries } from './openRoute';
import { placeOf } from './summary';

export interface NavTarget { stop: 'pickup' | 'delivery'; /** The stop's city, or "pickup" / "delivery". */ name: string; url: string }

/** The delivery once the truck is loaded, else the pickup; null when that stop has no address. No start is given: Google
 *  Maps uses where the device is, which is what lets it start the navigation. */
export function navTarget(load: Load | null, status: TripStatus | null): NavTarget | null {
  if (!load) return null;
  const stop = load.pickedUpAt || status === 'loaded' || status === 'at-delivery' ? 'delivery' : 'pickup';
  const to = stopQueries(load[stop])[0];
  if (!to) return null;
  return { stop, name: placeOf(load[stop])?.city ?? stop, url: LOADS_UI.navigateUrl + encodeURIComponent(to) };
}
