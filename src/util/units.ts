export type Units = 'imperial' | 'metric';
export const M_PER_FT = 0.3048;
export const M_PER_MI = 1609.344;

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function toDisplayElevation(m: number, units: Units): number {
  return units === 'imperial' ? m / M_PER_FT : m;
}

export function toDisplayDistance(m: number, units: Units): number {
  return units === 'imperial' ? m / M_PER_MI : m / 1000;
}

export function fromDisplayDistance(v: number, units: Units): number {
  return units === 'imperial' ? v * M_PER_MI : v * 1000;
}

export function formatElevation(m: number, units: Units): string {
  return `${nf0.format(Math.round(toDisplayElevation(m, units)))} ${units === 'imperial' ? 'ft' : 'm'}`;
}

export function formatDistance(m: number, units: Units): string {
  const v = toDisplayDistance(m, units);
  const text = Math.abs(v) < 100 ? v.toFixed(1) : nf0.format(Math.round(v));
  return `${text} ${units === 'imperial' ? 'mi' : 'km'}`;
}

/** A speed (m/s) in mph or km/h, rounded; null when unknown. */
export function displaySpeed(mps: number | null, units: Units): number | null {
  if (mps === null || !Number.isFinite(mps)) return null;
  return Math.max(0, Math.round(units === 'metric' ? mps * 3.6 : (mps * 3600) / M_PER_MI));
}

export function formatGrade(pct: number): string {
  const r = Math.round(pct * 10) / 10;
  return `${r >= 0 ? '+' : '-'}${Math.abs(r).toFixed(1)} %`;
}

export function formatDuration(seconds: number): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return hh > 0 ? `${hh} h ${String(mm).padStart(2, '0')} m` : `${mm} m`;
}

/**
 * Signed grade with one decimal for the driving strip: "+2.4%", "−3.1%" (true minus), " 0.0%" (figure space),
 * so the value keeps the same width as digits change.
 */
export function formatSignedGrade(pct: number): string {
  const r = Math.round(pct * 10) / 10;
  const sign = r > 0 ? '+' : r < 0 ? '−' : ' ';
  return `${sign}${Math.abs(r).toFixed(1)}%`;
}

/** Grade direction for the strip indicator; |grade| below 0.5 % counts as level. */
export function gradeDirection(pct: number): 'up' | 'down' | 'level' {
  return pct >= 0.5 ? 'up' : pct <= -0.5 ? 'down' : 'level';
}

/** A temperature for display: always Celsius, whole degrees, never Fahrenheit (owner, 2026-12-17). "−3°C". */
export const formatTemp = (c: number): string => `${Math.round(c)}°C`.replace('-', '−');
/** The same without the unit, for big numbers next to a picture: "−3°". */
export const formatTempShort = (c: number): string => formatTemp(c).slice(0, -1);
/** mm → inches; hPa → inHg; m → miles. */
export const mmToIn = (mm: number): number => mm / 25.4;
export const hpaToInHg = (hpa: number): number => hpa * 0.029_53;
