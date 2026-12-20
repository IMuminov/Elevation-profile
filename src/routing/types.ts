import type { LngLat, Route } from '../types';

export interface RouteOptions {
  alternatives: boolean;
  signal?: AbortSignal;
  /** ask for routes that avoid toll roads (providers that cannot do this ignore it) */
  avoidTolls?: boolean;
  /** travel heading at the first stop, degrees clockwise from north (a reroute while driving; providers may ignore it) */
  startHeading?: number;
  /** go by way of this place (another way to go, src/routing/corridors.ts); only two-stop trips; providers may ignore it */
  corridorVia?: LngLat;
}

export interface RoutingProvider {
  id: 'valhalla' | 'osrm' | 'ors-hgv';
  route(waypoints: LngLat[], opts: RouteOptions): Promise<Route[]>;
}

export class RoutingError extends Error {
  constructor(
    public readonly code: string,
    public readonly userMessage: string,
    message?: string,
  ) {
    super(message ?? `${code}: ${userMessage}`);
    this.name = 'RoutingError';
  }
}
