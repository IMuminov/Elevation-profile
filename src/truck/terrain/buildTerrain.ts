import { TERRAIN } from '../config';
import { dedupe, resampleFixed } from './clean';
import { robustFilter, windowedGrade } from './filter';
import { repairSpikes } from './spikes';
import type { RawElevation, TerrainCoverage, TerrainQuality, TruckTerrain } from './types';

export interface BuildTerrainOptions {
  stepM?: number;
  windows?: { responsiveM: number; fuelM: number; sustainedM: number };
}

/** Maximum of `flags` within ±radius samples (flags are small ints; 0 = fine). */
function dilate(flags: Uint8Array, radius: number): Uint8Array {
  const n = flags.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!flags[i]) continue;
    for (let k = Math.max(0, i - radius); k <= Math.min(n - 1, i + radius); k++) out[k] = Math.max(out[k]!, flags[i]!);
  }
  return out;
}

/** Contiguous index ranges [a, b] (inclusive) where `unavailable` is 0. */
function availableRuns(unavailable: Uint8Array): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i <= unavailable.length; i++) {
    const ok = i < unavailable.length && !unavailable[i];
    if (ok && start < 0) start = i;
    if (!ok && start >= 0) {
      runs.push([start, i - 1]);
      start = -1;
    }
  }
  return runs;
}

/**
 * Build the truck-grade terrain model from raw (horizontal distance, elevation) samples.
 * Pipeline: dedupe → fixed-interval resample (gaps stay unavailable) → per-run spike repair →
 * median + smoothing → three windowed grades. Never invents elevation across gaps wider than `maxGapM`.
 */
export function buildTruckTerrain(raw: RawElevation, opts: BuildTerrainOptions = {}): TruckTerrain {
  const nominalStep = opts.stepM ?? TERRAIN.stepM;
  const base = opts.windows ?? TERRAIN.windows;
  const cleaned = dedupe(raw);
  let lastD = 0;
  for (let i = 0; i < raw.d.length; i++) if (Number.isFinite(raw.d[i]!)) lastD = Math.max(lastD, raw.d[i]!);
  const lengthM = Math.max(raw.lengthM ?? 0, lastD);
  // Fit a uniform grid to both endpoints so a partial final interval is never lost.
  const stepM = lengthM > 0 ? lengthM / Math.max(1, Math.round(lengthM / nominalStep)) : nominalStep;
  const rs = resampleFixed(cleaned, lengthM, stepM);
  const n = rs.distance.length;

  // Don't claim finer resolution than the source supports.
  const minW = TERRAIN.minSourceSpacings * cleaned.spacingM;
  const windowsM = {
    responsiveM: Math.max(base.responsiveM, minW),
    fuelM: Math.max(base.fuelM, minW),
    sustainedM: Math.max(base.sustainedM, minW),
  };

  const elevation = new Float64Array(n).fill(NaN);
  const responsive = new Float64Array(n).fill(NaN);
  const fuel = new Float64Array(n).fill(NaN);
  const sustained = new Float64Array(n).fill(NaN);
  const severity = new Uint8Array(n); // 0 reliable, 1 estimated, 2 low
  const repairedFlag = new Uint8Array(n);
  const discFlag = new Uint8Array(n);
  let spikesRepaired = 0;
  let discontinuities = 0;

  for (const [a, b] of availableRuns(rs.unavailable)) {
    const seg = rs.elevation.slice(a, b + 1);
    const sp = repairSpikes(seg, stepM);
    spikesRepaired += sp.repairs;
    discontinuities += sp.discontinuities.length;
    sp.repaired.forEach((v, k) => (repairedFlag[a + k] = v));
    for (const k of sp.discontinuities) {
      discFlag[a + k] = 1;
      discFlag[a + k + 1] = 1;
    }
    const filtered = robustFilter(sp.e, stepM, TERRAIN.medianWindowM, TERRAIN.smoothWindowM);
    elevation.set(filtered, a);
    const grade = (w: number, out: Float64Array) => {
      const pts = Math.round(w / stepM);
      if (b - a < pts) return; // run shorter than the window: unavailable, not extrapolated
      out.set(windowedGrade(filtered, stepM, w), a);
    };
    grade(windowsM.responsiveM, responsive);
    grade(windowsM.fuelM, fuel);
    grade(windowsM.sustainedM, sustained);
  }

  const radius = Math.max(1, Math.round(TERRAIN.suspectRadiusM / stepM));
  const lowFlags = new Uint8Array(n);
  const estFlags = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (discFlag[i]) lowFlags[i] = 2;
    if (Math.abs(sustained[i]!) * 100 > TERRAIN.implausibleGradePct) lowFlags[i] = 2;
    if (rs.estimated[i] || repairedFlag[i]) estFlags[i] = 1;
  }
  const low = dilate(lowFlags, radius);
  const est = dilate(estFlags, Math.max(1, Math.round(windowsM.fuelM / 2 / stepM)));
  severity.forEach((_, i) => (severity[i] = Math.max(low[i]!, est[i]!)));

  const quality: TerrainQuality[] = [];
  const cov: TerrainCoverage = {
    totalM: lengthM,
    reliableM: 0,
    estimatedM: 0,
    lowM: 0,
    unavailableM: 0,
    usableFraction: 0,
    duplicatesMerged: cleaned.duplicatesMerged,
    invalidDropped: cleaned.invalidDropped,
    spikesRepaired,
    discontinuities,
    sourceSpacingM: cleaned.spacingM,
  };
  for (let i = 0; i < n; i++) {
    const q: TerrainQuality =
      rs.unavailable[i] || Number.isNaN(fuel[i]!)
        ? 'unavailable'
        : severity[i] === 2
          ? 'low'
          : severity[i] === 1
            ? 'estimated'
            : 'reliable';
    quality.push(q);
    const w = i < n - 1 ? rs.distance[i + 1]! - rs.distance[i]! : 0;
    if (q === 'unavailable') cov.unavailableM += w;
    else if (q === 'low') cov.lowM += w;
    else if (q === 'estimated') cov.estimatedM += w;
    else cov.reliableM += w;
  }
  cov.usableFraction = lengthM > 0 ? 1 - cov.unavailableM / lengthM : 0;

  return {
    stepM,
    distance: rs.distance,
    elevation,
    responsiveGrade: responsive,
    fuelGrade: fuel,
    sustainedGrade: sustained,
    quality,
    windowsM,
    coverage: cov,
  };
}
