import type { LngLat, Waypoint } from '../types';
import type { Store, WaypointSlots } from './store';

export const MAX_VIA = 3;

let counter = 0;
export function makeWaypoint(lngLat: LngLat, label: string): Waypoint {
  return { id: `wp${++counter}`, lngLat, label };
}

/** Ordered route waypoints from the UI slots; empty unless both start and end are set. */
export function deriveWaypoints(slots: WaypointSlots): Waypoint[] {
  if (!slots.start || !slots.end) return [];
  const via = slots.via.filter((w): w is Waypoint => w !== null);
  return [slots.start, ...via, slots.end];
}

export function swapSlots(slots: WaypointSlots): WaypointSlots {
  return { start: slots.end, end: slots.start, via: [...slots.via].reverse() };
}

const sameRoute = (a: Waypoint[], b: Waypoint[]) =>
  a.length === b.length && a.every((w, i) => w.id === b.at(i)?.id && w.lngLat === b.at(i)?.lngLat);

/** Update slots; only replaces `waypoints` (and so triggers routing) when geometry/identity changed. */
/** The user edited the route by hand: it is no longer a load's route, and the app never replaces it by itself. */
const byUser = (store: Store): void => {
  if (store.get().routeSource.kind !== 'user') store.set({ routeSource: { kind: 'user' } });
};

export function commitSlots(store: Store, slots: WaypointSlots): void {
  const next = deriveWaypoints(slots);
  const prev = store.get().waypoints;
  store.set(sameRoute(prev, next) ? { slots } : { slots, waypoints: next });
}

export function setSlot(
  store: Store,
  role: 'start' | 'via' | 'end',
  index: number,
  wp: Waypoint | null,
): void {
  byUser(store);
  const cur = store.get().slots;
  if (role === 'via') {
    const via = [...cur.via];
    via[index] = wp;
    commitSlots(store, { ...cur, via });
  } else commitSlots(store, { ...cur, [role]: wp });
}

export function addViaSlot(store: Store): void {
  byUser(store);
  const cur = store.get().slots;
  if (cur.via.length >= MAX_VIA) return;
  commitSlots(store, { ...cur, via: [...cur.via, null] });
}

export function removeViaSlot(store: Store, index: number): void {
  byUser(store);
  const cur = store.get().slots;
  commitSlots(store, { ...cur, via: cur.via.filter((_, i) => i !== index) });
}
