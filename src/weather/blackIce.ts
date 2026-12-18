// Black ice, estimated from the hourly forecast at one place (pure). No road sensor is asked: the road counts as wet
// after rain or snow in the hours before, as frozen when the model's ground-surface temperature (else the air's) is at
// or under freezing, and frost can form when the air is moist enough near freezing. Freezing rain is always high; while
// it snows, ice is only a watch (the snow is the danger then), and high once the snow stops on a frozen road.
import { WEATHER } from '../config';
import type { ForecastHour } from './routeForecast';

/** 0 low, 1 watch, 2 high. */
export type IceLevel = 0 | 1 | 2;

export interface IceRisk {
  level: IceLevel;
  /** Why, in plain words ("Wet road from snow in the last 3 h, road at −3°"); '' when low. */
  why: string;
}

export const ICE_WORD: Record<IceLevel, string> = { 0: 'Low', 1: 'Watch', 2: 'High' };

const isFreezingRain = (c: number | null): boolean => c === 56 || c === 57 || c === 66 || c === 67;
const isSnowing = (c: number | null): boolean => c !== null && ((c >= 71 && c <= 77) || c === 85 || c === 86);
const isWetCode = (c: number | null): boolean => c !== null && ((c >= 51 && c <= 67) || (c >= 71 && c <= 86));
const deg = (c: number): string => `${Math.round(c)}°`.replace('-', '−');

/** The risk at the hour `at` of `hours` (oldest first; `at` one of them). */
export function iceRisk(hours: readonly ForecastHour[], at: ForecastHour): IceRisk {
  const k = WEATHER.route.ice;
  if (isFreezingRain(at.code)) return { level: 2, why: 'Freezing rain: it turns to ice as it lands' };
  // while it snows the snow itself is the danger (and leads the Weather screen); ice under it is a watch
  if (isSnowing(at.code)) return { level: 1, why: 'Snow on the road: ice can form under it' };
  const road = at.surfaceC ?? at.tempC;
  if (road === null) return { level: 0, why: '' };
  // rain or snow over the hours up to this one (the hour itself included)
  const since = at.ts - k.wetHours * 3_600_000;
  const fell = hours.filter((h) => h.ts > since && h.ts <= at.ts).reduce((s, h) => s + (h.precipMm ?? 0), 0);
  const wet = fell >= k.wetMm || isWetCode(at.code);
  const what = (at.code !== null && at.code >= 71) || hours.some((h) => h.ts > since && h.ts <= at.ts && (h.code ?? 0) >= 71 && (h.code ?? 0) <= 86) ? 'snow' : 'rain';
  if (wet && road <= k.freezeC) {
    const clear = at.cloudPct !== null && at.cloudPct < 30 ? ', clear sky' : '';
    return { level: 2, why: `Road wet from ${what} in the last ${k.wetHours} h, road surface at ${deg(road)}${clear}` };
  }
  if (wet && road <= k.nearC) return { level: 1, why: `Wet road near freezing (${deg(road)})` };
  if (road <= k.nearC && at.dewC !== null && at.tempC !== null && at.tempC - at.dewC <= k.frostSpreadC) {
    return { level: 1, why: `Moist air near freezing (${deg(road)}): frost on bridges possible` };
  }
  return { level: 0, why: '' };
}
