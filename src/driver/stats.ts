// Weighted middle values: newer loads count more (`DRIVER.halfLifeDays`), and a figure needs `DRIVER.minLoads` loads.
import { DRIVER } from '../config';
import { weightedMedian } from '../habits/days';
import type { Habit } from './types';

export const weightOfAge = (endTs: number, now: number): number => 2 ** (-Math.max(0, now - endTs) / 86_400_000 / DRIVER.halfLifeDays);

export interface Weighted { v: number; w: number }

/** The value below which `q` (0–1) of the weight lies; null for none. */
export function weightedQuantile(xs: readonly Weighted[], q: number): number | null {
  const s = xs.filter((x) => x.w > 0).sort((a, b) => a.v - b.v);
  const goal = s.reduce((a, x) => a + x.w, 0) * q;
  let sum = 0;
  for (const x of s) { sum += x.w; if (sum >= goal - 1e-12) return x.v; }
  return null;
}

export function weightedMean(xs: readonly Weighted[]): number | null {
  const w = xs.reduce((a, x) => a + x.w, 0);
  return w > 0 ? xs.reduce((a, x) => a + x.v * x.w, 0) / w : null;
}

/** (Σw)² / Σw²: how many equal loads these weights are worth. */
export function effectiveCount(ws: readonly number[]): number {
  const sq = ws.reduce((a, w) => a + w * w, 0);
  return sq > 0 ? ws.reduce((a, w) => a + w, 0) ** 2 / sq : 0;
}

/** One value per load (or several: `loads` counts the distinct ids). */
export function habit(xs: readonly (Weighted & { id: string })[], min: number = DRIVER.minLoads): Habit {
  const loads = new Set(xs.map((x) => x.id)).size;
  if (loads < min) return { value: null, average: null, loads };
  return { value: weightedMedian(xs), average: weightedMean(xs), loads };
}
