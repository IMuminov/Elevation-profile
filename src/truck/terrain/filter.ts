/** Distance-windowed robust filtering on a uniformly sampled series (pure). */

/** Centered running median over `windowPts` samples; the window shrinks symmetrically at the ends (ends unchanged). */
export function runningMedian(e: Float64Array, windowPts: number): Float64Array {
  const n = e.length;
  const half = Math.max(0, Math.floor(windowPts / 2));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.min(half, i, n - 1 - i);
    if (h === 0) {
      out[i] = e[i]!;
      continue;
    }
    const w = Array.from(e.subarray(i - h, i + h + 1)).sort((a, b) => a - b);
    out[i] = w[h]!;
  }
  return out;
}

/** Centered moving average with a symmetric shrinking window at the ends (ends unchanged). */
export function runningMean(e: Float64Array, windowPts: number): Float64Array {
  const n = e.length;
  const half = Math.max(0, Math.floor(windowPts / 2));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + e[i]!;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = Math.min(half, i, n - 1 - i);
    out[i] = (prefix[i + h + 1]! - prefix[i - h]!) / (2 * h + 1);
  }
  return out;
}

const odd = (k: number) => (k % 2 === 0 ? k + 1 : k);

/** Median then moving average, both specified in meters. Endpoint elevations are preserved exactly. */
export function robustFilter(e: Float64Array, stepM: number, medianM: number, smoothM: number): Float64Array {
  const mp = Math.max(1, Math.round(medianM / stepM));
  const sp = Math.max(1, Math.round(smoothM / stepM));
  return runningMean(runningMedian(e, odd(mp)), odd(sp));
}

/**
 * Grade fraction at each sample over a distance window: (e[b]-e[a])/(d[b]-d[a]) with the window centered
 * on the sample, shifted (not shrunk) near the ends so the window length stays constant.
 */
export function windowedGrade(e: Float64Array, stepM: number, windowM: number): Float64Array {
  const n = e.length;
  const out = new Float64Array(n);
  if (n < 2) return out;
  const w = Math.min(n - 1, Math.max(1, Math.round(windowM / stepM)));
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, Math.min(i - Math.floor(w / 2), n - 1 - w));
    out[i] = (e[a + w]! - e[a]!) / (w * stepM);
  }
  return out;
}
