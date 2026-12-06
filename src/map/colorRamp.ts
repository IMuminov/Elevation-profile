import type { ExpressionSpecification } from 'maplibre-gl';

/** Hypsometric ramp, elevation in meters → color (PLAN §4.4). */
export const COLOR_RAMP: Array<[elevMeters: number, color: string]> = [
  [-100, '#1f4e79'],
  [0, '#2b7a3d'],
  [100, '#3f9142'],
  [300, '#8bb83f'],
  [600, '#d7d36b'],
  [1000, '#e2b866'],
  [1500, '#c98d4a'],
  [2000, '#a8693a'],
  [2500, '#8a5a44'],
  [3000, '#9b8f8a'],
  [3700, '#d9d4d0'],
  [4400, '#ffffff'],
];

export const RAMP_MIN = COLOR_RAMP[0]![0];
export const RAMP_MAX = COLOR_RAMP[COLOR_RAMP.length - 1]![0];

export function colorReliefExpression(): ExpressionSpecification {
  const stops: (number | string)[] = [];
  for (const [e, c] of COLOR_RAMP) stops.push(e, c);
  return ['interpolate', ['linear'], ['elevation'], ...stops] as ExpressionSpecification;
}

/** CSS gradient with stops positioned by elevation fraction between RAMP_MIN and RAMP_MAX. */
export function rampToCssGradient(direction = 'to top'): string {
  const span = RAMP_MAX - RAMP_MIN;
  const stops = COLOR_RAMP.map(([e, c]) => `${c} ${(((e - RAMP_MIN) / span) * 100).toFixed(2)}%`);
  return `linear-gradient(${direction}, ${stops.join(', ')})`;
}
