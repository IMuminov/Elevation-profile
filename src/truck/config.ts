/**
 * Truck Optimization constants (SI units internally). Values marked "prior" are engineering priors, not verified
 * specifications: see docs/truck/ASSUMPTIONS.md for sources and applicability.
 */
export const LB_PER_KG = 2.2046226218;
export const MPS_PER_MPH = 0.44704;
export const M_PER_MILE = 1609.344;
export const G = 9.80665;

export const TRUCK = {
  /** Bump whenever physics change; part of every cache key. */
  modelVersion: 1,
  /** Road-load and energy priors (spec §4). */
  priors: {
    crr: 0.0055,
    cdA: 5.5, // m²
    airDensity: 1.225, // kg/m³
    drivetrainEfficiency: 0.95,
    engineThermalEfficiency: 0.42,
    dieselLhvMJPerGal: 135,
    auxLoadW: 4000,
    idleFuelGalPerH: 0.7,
    tireRevPerMile: 517,
  },
  /** User-reported vehicle (spec §3). Masses in kg. */
  vehicle: {
    ratedPowerHp: 455,
    maxTorqueLbFt: 1650,
    tireSize: '295/75R22.5',
    referenceMassKg: 55_000 / LB_PER_KG,
    planningMaxMassKg: 80_000 / LB_PER_KG,
    referenceSpeedMph: 70,
  },
  /** Historical evidence only: not a verified flat-road measurement (spec §4). */
  observedTrip: { mpg: 8, miles: 7000 },
  /** Observed RPM (spec §3). The 75 mph / 12th point conflicts with the others and is excluded from fits. */
  rpmObservations: [
    { mph: 60, gear: 11, rpm: 1400, excluded: false },
    { mph: 70, gear: 11, rpm: 1650, excluded: false },
    { mph: 65, gear: 12, rpm: 1200, excluded: false },
    { mph: 70, gear: 12, rpm: 1300, excluded: false },
    { mph: 75, gear: 12, rpm: 1300, excluded: true },
  ],
  /** Provisional rounded linear fits, RPM per mph. */
  rpmPerMph: { gear12: 18.525, gear11: 23.45 },
  /** Provisional effective overall ratios (engine rev per wheel rev) at the default tireRevPerMile. */
  effectiveRatio: { gear12: 2.15, gear11: 2.72 },
  /** Flat-road fixture only: 8 MPG at 70 mph = 8.75 gal/h. */
  flatFixture: { mph: 70, mpg: 8, galPerH: 8.75 },
  /** Financial defaults. */
  defaults: { dieselPriceUsdPerGal: 4.0, timeValueUsdPerH: 0 },
} as const;

/** Elevation/grade quality constants (spec §5). Meters unless the name says otherwise. */
export const TERRAIN = {
  /** Resampling interval for TruckTerrain. */
  stepM: 25,
  /** Source samples closer than this are merged (elevation averaged). */
  dedupeMinGapM: 5,
  /** Source gaps up to this are bridged by interpolation (flagged estimated beyond estimatedGapM). */
  maxGapM: 500,
  estimatedGapM: 150,
  /** Isolated spike/dip: a one-step change steeper than this that returns to the start level within maxLenM. */
  spikeGradePct: 12,
  spikeMaxLenM: 500,
  spikeReturnFraction: 0.5,
  /** Distance windows (spec §5: responsive 50-100, fuel 100-250, sustained 250-500). */
  windows: { responsiveM: 75, fuelM: 175, sustainedM: 400 },
  /** Median window and smoothing window applied to elevation before grades are taken. */
  medianWindowM: 75,
  smoothWindowM: 150,
  /** Never use a window narrower than this many source spacings (interpolation adds no accuracy). */
  minSourceSpacings: 3,
  /** Samples within this distance of a discontinuity or repaired spike are downgraded. */
  suspectRadiusM: 200,
  /** |sustained grade| above this is labeled low confidence (interstates rarely exceed ~7%). */
  implausibleGradePct: 12,
} as const;
