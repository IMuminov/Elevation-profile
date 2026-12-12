import type { ProfilePoint } from '../types';
import { gradeClass } from './grades';

export const MAX_GRADIENT_STOPS = 2000;
const EPS = 1e-7;

interface Run {
  cls: number;
  startP: number;
}

/**
 * MapLibre `line-gradient` expression colouring the route by grade class (uses `line-progress`). `colors` are the five
 * classes' colours, mild to severe (`gradeClassColors()` reads them from the theme).
 */
export function buildGradeGradient(
  points: Pick<ProfilePoint, 'd' | 'grade'>[],
  colors: readonly string[],
  maxStops = MAX_GRADIENT_STOPS,
): unknown[] {
  const total = points.at(-1)?.d ?? 0;
  const color = (cls: number) => colors[cls]!;
  const head: unknown[] = ['interpolate', ['linear'], ['line-progress']];
  if (points.length < 2 || total <= 0) return [...head, 0, color(0), 1, color(0)];

  const p = points.map((q) => q.d / total);
  let runs: Run[] = [{ cls: gradeClass(points[0]!.grade), startP: 0 }];
  for (let i = 1; i < points.length; i++) {
    const cls = gradeClass(points[i]!.grade);
    if (cls !== runs[runs.length - 1]!.cls) runs.push({ cls, startP: (p[i - 1]! + p[i]!) / 2 });
  }

  // Coarsen: absorb runs shorter than a growing threshold into their predecessor until under the stop cap.
  let minLen = total > 0 ? 1 / maxStops : 0;
  while (runs.length * 2 > maxStops - 2) {
    const merged: Run[] = [];
    runs.forEach((r, i) => {
      const end = runs[i + 1]?.startP ?? 1;
      const prev = merged[merged.length - 1];
      if (prev && end - r.startP < minLen) return; // absorbed
      if (prev && prev.cls === r.cls) return;
      merged.push(r);
    });
    runs = merged;
    minLen *= 2;
  }

  const stops: Array<[number, string]> = [[0, color(runs[0]!.cls)]];
  for (let i = 1; i < runs.length; i++) {
    const r = runs[i]!;
    const last = stops[stops.length - 1]![0];
    const before = r.startP - EPS;
    if (before <= last || r.startP >= 1) continue;
    stops.push([before, color(runs[i - 1]!.cls)], [r.startP, color(r.cls)]);
  }
  const lastColor = stops[stops.length - 1]![1];
  stops.push([1, lastColor]);
  return [...head, ...stops.flatMap(([pp, c]) => [pp, c])];
}
