// The air and the road along a planned route with the route's weather (pure): for each place, the span of the route
// forecast it lies in (src/weather/routeAir.ts) gives the wind, temperature and wet/dry road; the road's heading there
// splits the wind into head and cross parts at the truck's height. The same physics the trip model and the calibration
// use (src/weather/segmentWeather.ts): air density from the temperature, Crr from the temperature and a wet or snowy
// road, yaw drag from the crosswind. Outside every span: still air at the month's temperature, as before.
import { TRUCK_SIM } from '../config';
import { airDensityAt, SEA_LEVEL_DENSITY } from '../physics/atmosphere';
import type { TruckProfile } from '../physics/profile';
import { crrTempFactor, roadCrrFactor } from '../physics/rolling';
import type { TruckTerrain } from '../terrain/types';
import type { RouteWeatherSpan } from '../../weather/routeAir';
import { airDensity, headCross, heightFactor, standardPressureHpa } from '../../weather/vector';

/** The route's weather as the simulator takes it (plain data: it goes to the worker). */
export interface SimWeather {
  spans: RouteWeatherSpan[];
  /** The road's heading (degrees, NaN unknown) every `headingStepM` from the route's start. */
  headingDeg: ArrayLike<number>;
  headingStepM: number;
  /** Metres to add to a terrain distance to get the route's (a stretch simulated on its own starts at 0). */
  offsetM?: number;
}

export interface AirHere {
  /** kg/m³ */
  rho: number;
  /** The whole multiplier on Crr (temperature × wet/snow). */
  crrFactor: number;
  /** Wind along (positive = against) and across the heading at the truck's height (m/s). */
  headMps: number;
  crossMps: number;
  /** No span here: still air at the month's temperature. */
  noWeather: boolean;
}

const finite = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);

/** The span holding `d` (m along the route), or null. Spans are in order and do not overlap. */
export function spanAt(spans: readonly RouteWeatherSpan[], d: number): RouteWeatherSpan | null {
  let lo = 0, hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, s = spans[mid]!;
    if (d < s.fromM) hi = mid - 1;
    else if (d >= s.toM) lo = mid + 1;
    else return s;
  }
  const last = spans[spans.length - 1];
  return last && d === last.toM ? last : null;
}

/** The road's heading at `d` (m along the route); null unknown. */
export function headingAtM(w: Pick<SimWeather, 'headingDeg' | 'headingStepM'>, d: number): number | null {
  const n = w.headingDeg.length;
  if (!n || !(w.headingStepM > 0)) return null;
  const i = Math.min(n - 1, Math.max(0, Math.round(d / w.headingStepM)));
  const h = w.headingDeg[i]!;
  return Number.isFinite(h) ? h : null;
}

/**
 * The air and road at `d` metres along the route at `elevationM` (NaN unknown). The profile's own density prior scales
 * the density, as the still-air model does (a profile at 1.225 at sea level is unchanged).
 */
export function airHere(profile: TruckProfile, w: SimWeather | null | undefined, d: number, elevationM: number, seaLevelTempC: number = TRUCK_SIM.air.standardTempC): AirHere {
  const k = profile.airDensity / SEA_LEVEL_DENSITY;
  const e = finite(elevationM) ? elevationM : NaN;
  const tempHere = seaLevelTempC - TRUCK_SIM.air.lapseCPerM * (finite(e) ? Math.max(0, e) : 0);
  const span = w ? spanAt(w.spans, d) : null;
  if (!w || !span) {
    return { rho: finite(e) ? k * airDensityAt(e, seaLevelTempC) : profile.airDensity, crrFactor: crrTempFactor(tempHere), headMps: 0, crossMps: 0, noWeather: true };
  }
  const tempC = span.tempC ?? tempHere;
  const heading = headingAtM(w, d);
  const wind = span.windMps * heightFactor();
  const hc = heading === null ? { headMps: 0, crossMps: 0 } : headCross(wind, span.windFromDeg, heading);
  return {
    rho: k * airDensity(standardPressureHpa(finite(e) ? e : 0), tempC),
    crrFactor: roadCrrFactor(tempC, span.wet), ...hc, noWeather: false,
  };
}

/** Per terrain segment (between nodes i and i+1): the air and road at its middle. */
export function segmentWeatherAir(t: TruckTerrain, p: TruckProfile, w: SimWeather, seaLevelTempC?: number): {
  rho: Float64Array; crr: Float64Array; head: Float64Array; cross: Float64Array; weatherM: number;
} {
  const n = Math.max(0, t.distance.length - 1);
  const rho = new Float64Array(n), crr = new Float64Array(n), head = new Float64Array(n), cross = new Float64Array(n);
  let last = NaN, weatherM = 0;
  for (let i = 0; i < n; i++) {
    const a = t.elevation[i], b = t.elevation[i + 1];
    const e = finite(a) && finite(b) ? (a + b) / 2 : finite(a) ? a : finite(b) ? b : last;
    if (finite(e)) last = e;
    const d = (t.distance[i]! + t.distance[i + 1]!) / 2 + (w.offsetM ?? 0);
    const x = airHere(p, w, d, e, seaLevelTempC);
    rho[i] = x.rho; crr[i] = x.crrFactor; head[i] = x.headMps; cross[i] = x.crossMps;
    if (!x.noWeather) weatherM += t.distance[i + 1]! - t.distance[i]!;
  }
  return { rho, crr, head, cross, weatherM };
}
