// The weather in the drive bar's left rail (pure): the air temperature, the wind, and a few warning signs. A sign is a
// word-less picture: snow, strong wind, black ice, fog, thunderstorm, very cold. Where the truck is now; the forecast
// ahead stays on the Weather screen.
import { WEATHER } from '../config';
import { iceRisk } from '../weather/blackIce';
import { hourNow } from '../weather/hereHour';
import type { WeatherNow } from '../weather/now';
import { hazardsOf, type Hazard } from '../weather/routeForecast';
import { displaySpeed, formatTempShort, type Units } from '../util/units';

export type Sign = Hazard | 'cold';

export interface RailWeather {
  /** "−3°"; "—" when unknown. */
  temp: string;
  /** Wind speed in the display unit ("14"), its unit ("mph"); "—" when unknown. */
  wind: string;
  windUnit: string;
  /** Signs worst first; each has a plain-words name for screen readers only. */
  signs: { sign: Sign; name: string }[];
}

export const SIGN_NAME: Record<Sign, string> = {
  ice: 'Black ice', snow: 'Snow', storm: 'Thunderstorm', wind: 'Strong wind', fog: 'Low visibility', 'heavy-rain': 'Heavy rain', cold: 'Very cold',
};

/** At most this many signs fit the rail; the worst come first. */
export const MAX_SIGNS = 3;
const ORDER: readonly Sign[] = ['ice', 'storm', 'snow', 'wind', 'cold', 'fog', 'heavy-rain'];

const NONE: RailWeather = { temp: '—', wind: '—', windUnit: '', signs: [] };

/** The rail's weather for a reading taken at `w` and looked at at `now`; nothing (dashes, no signs) when missing or stale. */
export function railWeather(w: WeatherNow | null, now: number, units: Units): RailWeather {
  if (!w || now - w.at > WEATHER.now.staleMs) return NONE;
  const hour = hourNow(w);
  const found = new Set<Sign>(hazardsOf(hour, iceRisk([hour], hour).level === 2));
  if (w.tempC <= WEATHER.drive.coldC) found.add('cold');
  const speed = displaySpeed(w.windMps, units) ?? 0;
  return {
    temp: formatTempShort(w.tempC),
    wind: String(speed),
    windUnit: units === 'imperial' ? 'mph' : 'km/h',
    signs: ORDER.filter((s) => found.has(s)).slice(0, MAX_SIGNS).map((sign) => ({ sign, name: SIGN_NAME[sign] })),
  };
}
