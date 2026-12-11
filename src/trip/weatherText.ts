import { WEATHER } from '../config';

/** "11% thinner than standard air": how the density compares with the 1.225 kg/m³ the fuel model used before weather. */
export function airDensityText(rho: number | null): string | undefined {
  if (rho === null) return undefined;
  const pct = Math.round(Math.abs(rho / WEATHER.stdDensity - 1) * 100);
  return pct < 1 ? 'about the same as standard air (1.225)' : `${pct}% ${rho < WEATHER.stdDensity ? 'thinner' : 'denser'} than standard air (1.225)`;
}
