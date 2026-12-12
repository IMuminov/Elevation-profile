// Air density along a planned route (model audit M2, pure): the standard atmosphere's pressure at each elevation and a
// temperature that falls 6.5 °C per km from a sea-level value (ISA 15 °C, or the month's normal). Recorded trips use the
// weather's own pressure and temperature instead (src/weather/vector.ts).
import { TRUCK_SIM } from '../config';
import { WEATHER } from '../../config';
import { standardPressureHpa } from '../../weather/vector';

/** Density (kg/m³) at an elevation (m) for a sea-level temperature (°C). 1.225 at 0 m and 15 °C. */
export function airDensityAt(elevationM: number, seaLevelTempC: number = TRUCK_SIM.air.standardTempC): number {
  const h = Number.isFinite(elevationM) ? Math.max(-500, Math.min(6000, elevationM)) : 0;
  const tK = seaLevelTempC + 273.15 - TRUCK_SIM.air.lapseCPerM * h;
  return (standardPressureHpa(h) * 100) / (WEATHER.gasConstant * tK);
}

/** The density of the standard atmosphere at sea level (what the profile's `airDensity` prior describes). */
export const SEA_LEVEL_DENSITY = airDensityAt(0);

/** Sea-level temperature normal (°C) for the month of a date. */
export const monthSeaLevelTempC = (date: Date): number => TRUCK_SIM.air.seaLevelTempByMonthC[date.getMonth()] ?? TRUCK_SIM.air.standardTempC;

/** Rough outside temperature (°C) for the month where trucks run: the normal before it was moved to sea level. */
export const monthSurfaceTempC = (date: Date): number => monthSeaLevelTempC(date) - TRUCK_SIM.air.surfaceBelowSeaLevelC;
