// Display text for the waterfall (pure): rounded figures that still add up, and the words for each cause.
import { TRIP } from '../config';
import type { PartKey } from './modelTotals';

/**
 * Rounds each value to a multiple of `step` so the rounded values add up to the rounded sum (largest remainder).
 * The waterfall shows parts and a total; they must agree on the page, to the digit.
 */
export function roundTogether(values: readonly number[], step: number): number[] {
  const units = values.map((v) => v / step);
  const floors = units.map(Math.floor);
  let need = Math.round(units.reduce((t, u) => t + u, 0)) - floors.reduce((t, f) => t + f, 0);
  const order = units.map((u, i) => ({ i, frac: u - floors[i]! })).sort((a, b) => b.frac - a.frac);
  const out = [...floors];
  for (const o of order) { if (need <= 0) break; out[o.i]!++; need--; }
  for (const o of [...order].reverse()) { if (need >= 0) break; if (out[o.i]! > floors[o.i]!) { out[o.i]!--; need++; } }
  return out.map((u) => Math.round(u * step * 1e6) / 1e6);
}

export const fmtGal = (g: number): string => g.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmtUsd = (d: number): string => d.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const fmtDelta = (g: number): string => (g === 0 ? fmtGal(0) : `${g > 0 ? '+' : '−'}${fmtGal(Math.abs(g))}`);
export const fmtDeltaUsd = (d: number): string => (d === 0 ? fmtUsd(0) : `${d > 0 ? '+' : '−'}${fmtUsd(Math.abs(d))}`);

export const PART_TEXT: Record<PartKey, { label: string; what: string }> = {
  baseline: { label: 'Baseline', what: 'The same miles on a flat road, in still air, at no more than your target speed, steady in town, engine off at stops.' },
  terrain: { label: 'Terrain', what: 'Hills against a flat road: climbs cost more than descents give back. From the elevation map, not GPS altitude.' },
  wind: { label: 'Wind and weather', what: 'Head or tail wind, air density (cold, altitude) and wet-road rolling resistance.' },
  idle: { label: 'Idle', what: 'Engine running while stopped: engine-on stop time and standing in traffic.' },
  speed: { label: `Speed over ${TRIP.model.targetGpsMph} mph`, what: `Driving faster than your ${TRIP.model.targetGpsMph} mph GPS target.` },
  stopGo: { label: 'Stop-and-go', what: 'Accelerating and braking in town instead of holding one steady speed.' },
};
