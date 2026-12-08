import type { AppState } from '../state/store';
import { orsProvider } from './ors';
import { truckProvider } from './valhalla';
import { RoutingError, type RoutingProvider } from './types';

export function getRouter(
  state: Pick<AppState, 'routingProvider' | 'orsApiKey'> & Partial<Pick<AppState, 'vehicle'>>,
): RoutingProvider {
  if (state.routingProvider === 'ors-hgv') {
    if (!state.orsApiKey) {
      throw new RoutingError('NO_KEY', 'Add your free OpenRouteService key in Settings to use truck routing');
    }
    return orsProvider(state.orsApiKey, state.vehicle);
  }
  return truckProvider(state.vehicle);
}

export { RoutingError } from './types';
export type { RoutingProvider } from './types';
