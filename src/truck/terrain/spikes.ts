import { TERRAIN } from '../config';

export interface SpikeResult {
  e: Float64Array;
  /** 1 where a sample was replaced. */
  repaired: Uint8Array;
  repairs: number;
  /** Indices i where e[i]→e[i+1] is an implausible step that is NOT reversed (e.g. tile/datum seam). */
  discontinuities: number[];
}

/**
 * Detect isolated spikes/dips: an implausibly steep one-step change that is reversed within `maxLenM`
 * back near the starting level. The run is replaced by linear interpolation between its edges.
 * A steep step that is not reversed is reported as a discontinuity and left as-is (never clamped).
 */
export function repairSpikes(
  input: Float64Array,
  stepM: number,
  opts: { maxGradePct?: number; maxLenM?: number; returnFraction?: number } = {},
): SpikeResult {
  const {
    maxGradePct = TERRAIN.spikeGradePct,
    maxLenM = TERRAIN.spikeMaxLenM,
    returnFraction = TERRAIN.spikeReturnFraction,
  } = opts;
  const e = Float64Array.from(input);
  const n = e.length;
  const repaired = new Uint8Array(n);
  const discontinuities: number[] = [];
  const thr = (maxGradePct / 100) * stepM;
  const maxPts = Math.max(1, Math.floor(maxLenM / stepM));
  let repairs = 0;
  let i = 0;
  while (i < n - 1) {
    const jump = e[i + 1]! - e[i]!;
    if (Math.abs(jump) <= thr) {
      i++;
      continue;
    }
    let found = -1;
    for (let j = i + 1; j <= Math.min(n - 2, i + maxPts); j++) {
      const back = e[j + 1]! - e[j]!;
      if (back * jump < 0 && Math.abs(back) > thr && Math.abs(e[j + 1]! - e[i]!) < returnFraction * Math.abs(jump)) {
        found = j;
        break;
      }
    }
    if (found < 0) {
      discontinuities.push(i);
      i++;
      continue;
    }
    const a = e[i]!;
    const b = e[found + 1]!;
    const span = found + 1 - i;
    for (let k = i + 1; k <= found; k++) {
      e[k] = a + ((b - a) * (k - i)) / span;
      repaired[k] = 1;
    }
    repairs++;
    i = found;
  }
  return { e, repaired, repairs, discontinuities };
}
