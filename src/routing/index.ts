import type { AppState } from '../state/store';
import { orsProvider } from './ors';
import { osrmProvider } from './osrm';
import { RoutingError, type RoutingProvider } from './types';

export function getRouter(state: Pick<AppState, 'routingProvider' | 'orsApiKey'>): RoutingProvider {
  if (state.routingProvider === 'ors-hgv') {
    if (!state.orsApiKey) {
      throw new RoutingError('NO_KEY', 'Add your free OpenRouteService key in Settings to use truck routing');
    }
    return orsProvider(state.orsApiKey);
  }
  return osrmProvider;
}

export { RoutingError } from './types';
export type { RoutingProvider } from './types';
