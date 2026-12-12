// Rolling resistance and the weather (model audit M7, pure): colder tyres roll harder; snow and slush more than rain.
import { ROLLING_TEMP, SNOW_CRR_FACTOR, WET_CRR_FACTOR } from '../config';

/** Multiplier on Crr for the outside temperature (°C); 1 when unknown or at/above the reference. */
export function crrTempFactor(tempC: number | null | undefined): number {
  if (tempC === null || tempC === undefined || !Number.isFinite(tempC)) return 1;
  return Math.min(ROLLING_TEMP.maxFactor, 1 + ROLLING_TEMP.perColdC * Math.max(0, ROLLING_TEMP.refC - tempC));
}

/** The whole weather multiplier on Crr: temperature × (snow or slush | wet | dry). */
export function roadCrrFactor(tempC: number | null | undefined, wet: boolean, wetFactor: number = WET_CRR_FACTOR): number {
  const snow = wet && tempC !== null && tempC !== undefined && Number.isFinite(tempC) && tempC <= ROLLING_TEMP.snowAtOrBelowC;
  return crrTempFactor(tempC) * (snow ? SNOW_CRR_FACTOR : wet ? wetFactor : 1);
}
