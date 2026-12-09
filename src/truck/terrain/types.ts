export type TerrainQuality = 'reliable' | 'estimated' | 'low' | 'unavailable';

export interface RawElevation {
  /** Horizontal distance along the route (m), non-decreasing. */
  d: ArrayLike<number>;
  /** Elevation (m); NaN/non-finite = missing. */
  e: ArrayLike<number>;
  /** Total route length (m) when it extends beyond the last sample (trailing missing span). */
  lengthM?: number;
}

export interface TerrainCoverage {
  totalM: number;
  reliableM: number;
  estimatedM: number;
  lowM: number;
  unavailableM: number;
  /** Fraction of the route with usable elevation (not unavailable). */
  usableFraction: number;
  duplicatesMerged: number;
  invalidDropped: number;
  spikesRepaired: number;
  discontinuities: number;
  sourceSpacingM: number;
}

/** Grades are dimensionless fractions (rise / horizontal run); NaN where quality is 'unavailable'. */
export interface TruckTerrain {
  stepM: number;
  /** Horizontal distance (m) of each sample. */
  distance: Float64Array;
  /** Filtered elevation (m); NaN when unavailable. */
  elevation: Float64Array;
  responsiveGrade: Float64Array;
  fuelGrade: Float64Array;
  sustainedGrade: Float64Array;
  quality: TerrainQuality[];
  /** Windows actually used (m), widened if the source is coarse. */
  windowsM: { responsiveM: number; fuelM: number; sustainedM: number };
  coverage: TerrainCoverage;
}
