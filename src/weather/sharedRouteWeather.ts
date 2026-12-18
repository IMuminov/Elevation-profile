// One route forecast for the whole app: Today → Weather shows it and the fuel forecast drives through it, from the same
// places and the same call (no second request for the same route).
import { WEATHER } from '../config';
import { reverseCity } from '../geocode/photon';
import { createRouteWeatherService, type RouteWeatherService } from './routeForecastService';

let shared: RouteWeatherService | null = null;

export function sharedRouteWeather(): RouteWeatherService {
  shared ??= createRouteWeatherService({ name: (p) => reverseCity(p) });
  return shared;
}

/** Whether the rest breaks are counted into the times (on unless turned off on this device). */
export function restsOn(): boolean {
  try { return localStorage.getItem(WEATHER.route.restsKey) !== 'off'; } catch { return true; }
}
