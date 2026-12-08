import type { LngLat, Route } from '../types';

export interface RouteOptions {
  alternatives: boolean;
  signal?: AbortSignal;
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
