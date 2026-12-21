// The weather where the truck is now, written as a forecast hour (pure), so the same hazard and black-ice rules that
// read the route forecast also read "here and now" (the Weather screen, the drive bar).
import type { WeatherNow } from './now';
import type { ForecastHour } from './routeForecast';

export function hourNow(w: WeatherNow): ForecastHour {
  return {
    ts: w.at, tempC: w.tempC, precipPct: null, precipMm: w.precipMm, code: w.code, windMps: w.windMps, windFromDeg: w.windFromDeg,
    gustMps: w.gustMps, visibilityM: w.visibilityM, isDay: w.isDay, dewC: null, surfaceC: null, cloudPct: w.cloudPct,
  };
}
