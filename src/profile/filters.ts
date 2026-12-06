export function fillNaN(e: Float32Array): Float32Array {
  const out = Float32Array.from(e);
  const n = out.length;
  let first = -1;
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(out[i]!)) {
      first = i;
      break;
    }
  }
  if (first < 0) throw new Error('No elevation data available for this route');
  for (let i = 0; i < first; i++) out[i] = out[first]!;
  let prev = first;
  for (let i = first + 1; i < n; i++) {
    if (Number.isNaN(out[i]!)) continue;
    if (i - prev > 1) {
      const a = out[prev]!;
      const b = out[i]!;
      for (let k = prev + 1; k < i; k++) out[k] = a + ((b - a) * (k - prev)) / (i - prev);
    }
    prev = i;
  }
  for (let i = prev + 1; i < n; i++) out[i] = out[prev]!;
  return out;
}

export function median3(e: Float32Array): Float32Array {
  const n = e.length;
  const out = Float32Array.from(e);
  for (let i = 1; i < n - 1; i++) {
    const a = e[i - 1]!;
    const b = e[i]!;
    const c = e[i + 1]!;
    out[i] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }
  return out;
}

/** Centered moving average; near the edges the window shrinks symmetrically. */
export function movingAverage(e: Float32Array, windowPts: number): Float32Array {
  const n = e.length;
  const half = Math.max(0, Math.floor(windowPts / 2));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + e[i]!;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.min(half, i, n - 1 - i);
    out[i] = (prefix[i + h + 1]! - prefix[i - h]!) / (2 * h + 1);
  }
  return out;
}

export interface DespikeResult {
  e: Float32Array;
  fixed: number;
}

/**
 * Remove short dips/spikes (bridges, cuts) where a steep step is quickly reversed back to ~the start level.
 */
export function despike(e: Float32Array, step: number, maxGrade: number, maxLen: number): DespikeResult {
  const out = Float32Array.from(e);
  const n = out.length;
  const maxPts = Math.max(1, Math.floor(maxLen / step));
  const g = (a: number, b: number) => ((out[b]! - out[a]!) / step) * 100;
  let fixed = 0;
  for (const s of [1, -1]) {
    // s = 1: look for sudden drops then returns (dips); s = -1: sudden rises then returns (spikes)
    let i = 0;
    while (i < n - 2) {
      if (s * g(i, i + 1) < -maxGrade) {
        const jMax = Math.min(n - 2, i + maxPts);
        let found = -1;
        for (let j = i + 1; j <= jMax; j++) {
          if (
            s * g(j, j + 1) > maxGrade &&
            Math.abs(out[j + 1]! - out[i]!) < 0.5 * Math.abs(out[i + 1]! - out[i]!)
          ) {
            found = j;
            break;
          }
        }
        if (found > 0) {
          const a = out[i]!;
          const b = out[found + 1]!;
          const span = found + 1 - i;
          for (let k = i + 1; k <= found; k++) out[k] = a + ((b - a) * (k - i)) / span;
          fixed++;
          i = found;
          continue;
        }
      }
      i++;
    }
  }
  return { e: out, fixed };
}

export type SmoothingLevel = 'low' | 'medium' | 'high';

export function smoothingPreset(level: SmoothingLevel = 'medium'): number {
  return level === 'low' ? 100 : level === 'high' ? 400 : 200;
}
