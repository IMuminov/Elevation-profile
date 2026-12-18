// What the Weather screen leads with (pure): the worst hazard on the way, the rain and snow place by place, the wind's
// side against the truck, and a truck stop before the worst.
import { WEATHER } from '../config';
import type { StopOnRoute } from '../stops/truckStops';
import { displaySpeed } from '../util/units';
import { compassPoint } from './now';
import { HAZARD_TEXT, milesText, skyText, type Hazard } from './routeForecast';
import type { RouteWeatherRow } from './routeForecastService';

const mph = (mps: number): number => displaySpeed(mps, 'imperial') ?? 0;

/** "Sidney, NE", or "mile 180" before the name is known. */
export const placeName = (r: RouteWeatherRow): string =>
  r.place ?? (r.cp.kind === 'end' ? 'the end of the route' : `mile ${milesText(r.cp.alongM).replace(' mi', '')}`);

/** Worst first: what most often stops a truck or puts it in the ditch. */
export const RANK: readonly Hazard[] = ['ice', 'storm', 'snow', 'wind', 'fog', 'heavy-rain'];

export interface WorstAhead { hazard: Hazard; row: RouteWeatherRow; title: string; why: string }

const isHeavySnow = (c: number | null): boolean => c === 75 || c === 86;

function titleOf(h: Hazard, r: RouteWeatherRow): string {
  const x = r.hour;
  if (h === 'snow') return isHeavySnow(x?.code ?? null) ? 'Heavy snow' : 'Snow';
  if (h === 'wind' && x?.gustMps != null) return `Gusts ${mph(x.gustMps)} mph`;
  return HAZARD_TEXT[h];
}

function whyOf(h: Hazard, r: RouteWeatherRow): string {
  const x = r.hour;
  if (!x) return '';
  if (h === 'ice') return r.ice.why || 'Freezing rain or wet road below freezing';
  if (h === 'wind') return `Wind ${x.windMps === null ? '' : `${mph(x.windMps)} mph `}from the ${compassPoint(x.windFromDeg ?? 0)}: hard on an empty or light trailer`;
  if (h === 'fog') return x.visibilityM === null ? 'Fog' : `Visibility ${(x.visibilityM / 1609.344).toFixed(1)} mi`;
  return skyText(x);
}

/** The worst hazard on the way (by RANK, then the earliest); null when the way is clear. */
export function worstAhead(rows: readonly RouteWeatherRow[]): WorstAhead | null {
  let best: { rank: number; row: RouteWeatherRow; hazard: Hazard } | null = null;
  for (const row of rows) {
    for (const hazard of row.hazards) {
      const rank = RANK.indexOf(hazard);
      if (!best || rank < best.rank) best = { rank, row, hazard };
    }
  }
  return best ? { hazard: best.hazard, row: best.row, title: titleOf(best.hazard, best.row), why: whyOf(best.hazard, best.row) } : null;
}

export interface PrecipBar {
  /** 0..1 of the bar height. */
  h: number;
  /** 0 dry, 1 rain or snow, 2 heavy. */
  level: 0 | 1 | 2;
  snow: boolean;
}

const isSnowCode = (c: number | null): boolean => c !== null && ((c >= 71 && c <= 77) || c === 85 || c === 86);
const isHeavy = (c: number | null): boolean => c === 65 || c === 75 || c === 82 || c === 86 || c === 99 || c === 67;

/** One bar per place on the way (about an hour apart): how much falls there when the truck is there. */
export function precipBars(rows: readonly RouteWeatherRow[]): PrecipBar[] {
  return rows.filter((r) => r.hour).map((r) => {
    const x = r.hour!, mm = x.precipMm ?? 0;
    const wet = mm >= 0.1 || (x.code !== null && ((x.code >= 51 && x.code <= 67) || (x.code >= 71 && x.code <= 99)));
    const level: PrecipBar['level'] = isHeavy(x.code) || mm >= 4 ? 2 : wet ? 1 : 0;
    return { h: level === 0 ? 0.06 : Math.min(1, 0.25 + mm / 5), level, snow: isSnowCode(x.code) };
  });
}

export type WindSide = 'ahead' | 'right' | 'behind' | 'left';

/** Where the wind hits the truck from: its direction against the truck's heading (both degrees). */
export function windSide(fromDeg: number, headingDeg: number): { side: WindSide; relDeg: number; text: string } {
  const relDeg = (((fromDeg - headingDeg) % 360) + 360) % 360;
  const side: WindSide = relDeg < 45 || relDeg >= 315 ? 'ahead' : relDeg < 135 ? 'right' : relDeg < 225 ? 'behind' : 'left';
  const text = side === 'ahead' ? 'head-on' : side === 'behind' ? 'from behind' : `from your ${side}`;
  return { side, relDeg, text };
}

/** The last truck stop at least `minLeadM` and at most `maxLeadM` before `hazardAlongM`, still ahead of the truck. */
export function stopBefore(stops: readonly StopOnRoute[], hazardAlongM: number, fromM: number): StopOnRoute | null {
  const k = WEATHER.route.stopBefore;
  const ok = stops.filter((s) => s.offM <= k.corridorM && s.alongM > fromM && s.alongM <= hazardAlongM - k.minLeadM && s.alongM >= hazardAlongM - k.maxLeadM);
  return ok.length ? ok.reduce((a, b) => (b.alongM > a.alongM ? b : a)) : null;
}
