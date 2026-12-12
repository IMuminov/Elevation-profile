// The trip's distance for counters that depend on the whole trip (Today's live load: miles done, $ earned, $/mi).
// Pure. After automatic reroutes the route on the map starts where the truck left the previous one and may take other
// roads, so its length is not the trip's. The trip's length stays the first route's (`plannedM`), and the distance done
// is that length minus the miles left on the current route: it follows the miles to go, whichever road is driven.

export interface TripDistance {
  /** Distance done (m), 0…totalM. */
  alongM: number;
  /** The trip's length (m): the first route's, else the current route's. */
  totalM: number;
}

/**
 * @param plannedM the trip's first route length (m) once a reroute replaced it, else null
 * @param routeM the current route's length (m)
 * @param routeAlongM the tracker's distance along the current route (m)
 */
export function tripDistance(plannedM: number | null, routeM: number, routeAlongM: number): TripDistance {
  const totalM = plannedM !== null && plannedM > 0 ? plannedM : routeM;
  const leftM = Math.max(0, routeM - Math.max(0, routeAlongM));
  return { totalM, alongM: Math.min(Math.max(totalM - leftM, 0), totalM) };
}
