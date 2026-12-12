// Idle fuel and outside temperature (model audit M5, pure): heater or A/C, and a cold engine's higher idle speed.
import { IDLE_TEMP } from '../config';

/** Multiplier on the idle fuel rate at an outside temperature (°C); 1 when the temperature is unknown. */
export function idleTempFactor(tempC: number | null | undefined): number {
  if (tempC === null || tempC === undefined || !Number.isFinite(tempC)) return 1;
  const c = IDLE_TEMP;
  const f = 1 + c.perColdC * Math.max(0, c.coldC - tempC) + c.perHotC * Math.max(0, tempC - c.hotC);
  return Math.min(c.maxFactor, f);
}
