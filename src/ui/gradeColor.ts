import { GRADE_COLOR_FULL_PCT } from '../config';

/**
 * Continuous colour for a signed grade (%): uphill → green, downhill → red, flat → neutral grey.
 * Saturation grows with |grade| up to GRADE_COLOR_FULL_PCT, so the colour tracks the rate of change.
 */
export function gradeColor(grade: number, dark: boolean): string {
  const g = Number.isFinite(grade) ? grade : 0;
  const t = Math.min(1, Math.abs(g) / GRADE_COLOR_FULL_PCT);
  const hue = g >= 0 ? 130 : 0;
  const sat = Math.round(t * 80);
  const light = dark ? 62 : 32;
  return `hsl(${hue} ${sat}% ${light}%)`;
}
