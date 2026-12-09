import { TERRAIN } from '../config';
import type { RawElevation } from './types';

export interface Cleaned {
  d: number[];
  e: number[];
  duplicatesMerged: number;
  invalidDropped: number;
  /** Median spacing between kept samples (m). */
  spacingM: number;
}

/**
 * Drop invalid samples (non-finite, or distance going backwards), then merge samples closer than `minGapM`
 * (elevation and distance averaged). Missing elevations are removed so they become gaps, not invented values.
 */
export function dedupe(raw: RawElevation, minGapM: number = TERRAIN.dedupeMinGapM): Cleaned {
  const n = Math.min(raw.d.length, raw.e.length);
  const d: number[] = [];
  const e: number[] = [];
  let invalid = 0;
  let merged = 0;
  let lastD = -Infinity;
  let cd = 0;
  let ce = 0;
  let cn = 0;
  let clusterStart = 0;
  const flush = () => {
    if (cn > 0) {
      d.push(cd / cn);
      e.push(ce / cn);
    }
  };
  for (let i = 0; i < n; i++) {
    const di = raw.d[i]!;
    const ei = raw.e[i]!;
    if (!Number.isFinite(di) || di < lastD) {
      invalid++;
      continue;
    }
    lastD = di;
    if (!Number.isFinite(ei)) {
      invalid++;
      continue;
    }
    if (cn > 0 && di - clusterStart < minGapM) {
      cd += di;
      ce += ei;
      cn++;
      merged++;
    } else {
      flush();
      cd = di;
      ce = ei;
      cn = 1;
      clusterStart = di;
    }
  }
  flush();
  const gaps: number[] = [];
  for (let i = 1; i < d.length; i++) gaps.push(d[i]! - d[i - 1]!);
  gaps.sort((a, b) => a - b);
  return { d, e, duplicatesMerged: merged, invalidDropped: invalid, spacingM: gaps[Math.floor(gaps.length / 2)] ?? 0 };
}

export interface Resampled {
  distance: Float64Array;
  elevation: Float64Array; // NaN where unavailable
  /** 1 where the value was bridged across a source gap wider than estimatedGapM. */
  estimated: Uint8Array;
  unavailable: Uint8Array;
}

/** Linear resampling onto a fixed grid. Gaps wider than maxGapM, and spans outside the data, stay unavailable. */
export function resampleFixed(
  c: Pick<Cleaned, 'd' | 'e'>,
  lengthM: number,
  stepM: number = TERRAIN.stepM,
  maxGapM: number = TERRAIN.maxGapM,
  estimatedGapM: number = TERRAIN.estimatedGapM,
): Resampled {
  const n = Math.max(1, Math.floor(lengthM / stepM + 1e-9) + 1);
  const distance = new Float64Array(n);
  const elevation = new Float64Array(n).fill(NaN);
  const estimated = new Uint8Array(n);
  const unavailable = new Uint8Array(n).fill(1);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.min(i * stepM, lengthM);
    distance[i] = x;
    if (c.d.length === 0) continue;
    while (j < c.d.length - 1 && c.d[j + 1]! < x) j++;
    const a = c.d[j]!;
    const eA = c.e[j]!;
    if (Math.abs(x - a) < 1e-9) {
      elevation[i] = eA;
      unavailable[i] = 0;
      continue;
    }
    const k = j + 1;
    if (x < a || k >= c.d.length) continue; // outside the data
    const b = c.d[k]!;
    if (x > b || b - a > maxGapM) continue;
    elevation[i] = eA + ((c.e[k]! - eA) * (x - a)) / (b - a);
    unavailable[i] = 0;
    if (b - a > estimatedGapM) estimated[i] = 1;
  }
  return { distance, elevation, estimated, unavailable };
}
