// Tiny dense linear algebra for the calibration fit (pure): inverse of a small symmetric positive-definite matrix.

/** Inverse by Gauss-Jordan with partial pivoting; null when the matrix is singular (or not square). */
export function invert(a: ReadonlyArray<ReadonlyArray<number>>): number[][] | null {
  const n = a.length;
  if (a.some((r) => r.length !== n)) return null;
  const m = a.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    if (Math.abs(m[piv]![c]!) < 1e-12) return null;
    [m[c], m[piv]] = [m[piv]!, m[c]!];
    const d = m[c]![c]!;
    for (let j = 0; j < 2 * n; j++) m[c]![j]! /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r]![c]!;
      if (f !== 0) for (let j = 0; j < 2 * n; j++) m[r]![j]! -= f * m[c]![j]!;
    }
  }
  return m.map((r) => r.slice(n));
}

export const matVec = (a: ReadonlyArray<ReadonlyArray<number>>, x: ReadonlyArray<number>): number[] =>
  a.map((r) => r.reduce((t, v, j) => t + v * x[j]!, 0));
export const dot = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => a.reduce((t, v, i) => t + v * b[i]!, 0);
