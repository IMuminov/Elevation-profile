// One route forecast for the whole app: Today → Weather shows it and the fuel forecast drives through it, from the same
// places and the same call (no second request for the same route).
import { reverseCity } from '../geocode/photon';
import { createRouteWeatherService, type RouteWeatherService } from './routeForecastService';

let shared: RouteWeatherService | null = null;

export function sharedRouteWeather(): RouteWeatherService {
  shared ??= createRouteWeatherService({ name: (p) => reverseCity(p) });
  return shared;
}
