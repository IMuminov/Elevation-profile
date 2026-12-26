/**
 * Truck Optimization constants (SI units internally). Values marked "prior" are engineering priors, not verified
 * specifications: see docs/truck/ASSUMPTIONS.md for sources and applicability.
 */
export const LB_PER_KG = 2.2046226218;
export const MPS_PER_MPH = 0.44704;
export const M_PER_MILE = 1609.344;
export const G = 9.80665;

// Milepost check: 75 mph indicated corresponded to 71.5 mph over the ground.
const groundMphPerIndicatedMph = 71.5 / 75;
const tireRevPerMile = 517;
const normalCruiseMph = 69;

// The trip odometer check is independent of the speedometer check above.
const groundMilesPerDashMile = 33 / 34.5;
const observedDashTrip = { miles: 4382.3, mpg: 8.1 };
const observedTrip = {
  miles: observedDashTrip.miles * groundMilesPerDashMile,
  mpg: Math.round(observedDashTrip.mpg * groundMilesPerDashMile * 100) / 100,
  estimatedFuelGal: observedDashTrip.miles / observedDashTrip.mpg,
};
const rpmPerMph = {
  gear12: 18.525 / groundMphPerIndicatedMph,
  gear11: 23.45 / groundMphPerIndicatedMph,
} as const;

/**
 * Trip model priors (Part 8, logged in docs/DECISIONS.md). Wet road: rolling resistance × this (literature puts it at
 * +10…20 %). Yaw: CdA(yaw) = CdA₀ (1 + k·yaw²), k = 8 gives +6 % at 5° and +24 % at 10° of yaw (tractor-trailer wind
 * tunnel data, rough). Both are priors until Part 9 can calibrate them.
 */
export const WET_CRR_FACTOR = 1.15;
/**
 * Model audit M7 (priors): rolling resistance rises as tyres run colder, +0.5 % per °C below 15 °C (capped at +25 %),
 * and on snow or slush (a wet road at or below freezing) by SNOW_CRR_FACTOR instead of the wet factor. Calibration's
 * rolling multiplier corrects the level; logged in docs/DECISIONS.md.
 */
export const ROLLING_TEMP = { refC: 15, perColdC: 0.005, maxFactor: 1.25, snowAtOrBelowC: 0.5 } as const;
export const SNOW_CRR_FACTOR = 1.3;
export const YAW_DRAG_K = 8;

/** What the owner knows of a truck's fuel tanks. */
export interface KnownTank {
  /** Gallons written on the tanks, both together, and the share of it that may be filled. */
  nominalGal: number;
  fillShare: number;
  /** Gallons from F down to E on the dash, and how far off that may be (one standard deviation). */
  spanGal: number;
  spanSdGal: number;
}
export interface TruckSpec { id: 'freightliner' | 'volvo'; label: string; ratedPowerHp: number; maxTorqueLbFt: number; tank: KnownTank | null }

/** The owner's trucks, oldest first (the pick-up times are TRIP.link.laterTrucks). The first is `TRUCK.vehicle`, whose
 *  torque curve the others scale by their peak torque. `tank`: what the owner knows of its fuel tanks, null when only the
 *  starting guess in `TANK` (src/config.ts) is known. */
export const TRUCKS = [
  { id: 'freightliner', label: '2019–2020 Freightliner', ratedPowerHp: 455, maxTorqueLbFt: 1650, tank: null },
  { id: 'volvo', label: '2027 Volvo', ratedPowerHp: 475, maxTorqueLbFt: 1850,
    // Owner, 2026-12-26: two 125-gallon tanks, "maximum fillable 95%"; from 10 % on the dash 201 gal went in to the click
    // (one reading, with the doubt of TANK.readingSdGal, 8 gal).
    tank: { nominalGal: 250, fillShare: 0.95, spanGal: 201 / 0.9, spanSdGal: 8 / 0.9 } },
] as const satisfies readonly TruckSpec[];

export const TRUCK = {
  /** Bump whenever physics change; part of every cache key. */
  modelVersion: 3,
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
    tireRevPerMile,
  },
  /** User-reported vehicle (spec §3). Masses in kg. */
  vehicle: {
    ratedPowerHp: 455,
    maxTorqueLbFt: 1650,
    tireSize: '295/75R22.5',
    referenceMassKg: 55_000 / LB_PER_KG,
    planningMaxMassKg: 80_000 / LB_PER_KG,
    referenceSpeedMph: normalCruiseMph,
  },
  /** Mixed-trip evidence corrected once at the dash input boundary (spec §4). */
  observedTrip,
  observedDashTrip,
  groundMilesPerDashMile,
  /** Observed RPM (spec §3). The 75 indicated mph / 12th point is excluded from fits. */
  rpmObservations: [
    { indicatedMph: 60, gear: 11, rpm: 1400, excluded: false },
    { indicatedMph: 70, gear: 11, rpm: 1650, excluded: false },
    { indicatedMph: 65, gear: 12, rpm: 1200, excluded: false },
    { indicatedMph: 70, gear: 12, rpm: 1300, excluded: false },
    { indicatedMph: 75, gear: 12, rpm: 1300, excluded: true },
  ].map((observation) => ({
    ...observation,
    groundMph: observation.indicatedMph * groundMphPerIndicatedMph,
  })),
  /** Provisional linear fits, RPM per ground mph. */
  rpmPerMph,
  /** Provisional effective overall ratios (engine rev per wheel rev) at the default tireRevPerMile. */
  effectiveRatio: {
    gear12: (rpmPerMph.gear12 * 60) / tireRevPerMile,
    gear11: (rpmPerMph.gear11 * 60) / tireRevPerMile,
  },
  /** Flat-road fixture only: 8 MPG at 70 mph = 8.75 gal/h. */
  flatFixture: { mph: 70, mpg: 8, galPerH: 8.75 },
  /** Financial defaults. */
  defaults: { dieselPriceUsdPerGal: 4.0, timeValueUsdPerH: 0 },
} as const;

/**
 * Idle fuel against outside temperature (model audit M5, prior): the cab heater or the A/C, and the higher idle speed a
 * cold engine holds, raise the idle rate. Multiplier on `TRUCK.priors.idleFuelGalPerH`: 1 between coldC and hotC, then
 * + per °C beyond, capped (0.7 gal/h → about 1.0 at −5 °C, 1.12 at −20 °C; 0.8 at 35 °C). Calibration's idle
 * multiplier corrects the level; logged in docs/DECISIONS.md.
 */
export const IDLE_TEMP = { coldC: 10, perColdC: 0.02, hotC: 27, perHotC: 0.015, maxFactor: 1.6 } as const;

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

/**
 * Engine / transmission / vehicle-dynamics constants (spec §7). Everything here is an explicitly APPROXIMATE prior
 * except the two observed overall ratios (derived from TRUCK.rpmPerMph).
 */
export const DRIVETRAIN = {
  /** APPROXIMATE DD15-like torque curve (rpm, lb-ft): shaped from the published 1,650 lb-ft peak plateau and
   *  455 hp rating; no sourced per-rpm data exists (docs/truck/ASSUMPTIONS.md). Power is further capped at rated. */
  torqueCurveLbFt: [
    [600, 900],
    [800, 1300],
    [1000, 1650],
    [1400, 1650],
    [1600, 1480],
    [1800, 1340],
    [2000, 1100],
  ],
  idleRpm: 600,
  /** Above this the engine is governed: no torque. */
  governedRpm: 2000,
  /** Preferred operating window for gear selection. */
  minRpm: 900,
  maxRpm: 1900,
  /** Engine speed assumed while the clutch slips at launch (lowest gear only). */
  launchRpm: 1000,
  /** APPROXIMATE step factors between neighbouring gears, from 11th→10th down to 2nd→1st (spread ~15:1 + overdrive). */
  lowerGearSteps: [1.22, 1.23, 1.24, 1.25, 1.27, 1.28, 1.3, 1.32, 1.34, 1.36],
  /** Required force reserve (fraction) a gear must keep to be chosen by an upshift / to be kept. */
  upshiftReserve: 0.15,
  downshiftReserve: 0.02,
  /** An upshift must land at least this far above minRpm (hysteresis band). */
  upshiftRpmMargin: 150,
  minDwellS: 3,
  shiftDelayS: 1,
  /** Power-limited fallback never divides power by a speed below this. */
  fallbackMinSpeedMps: 3,
  /** Speed controller: desired acceleration = (target − v)/tau, clamped. */
  speedTauS: 4,
  maxAccelMps2: 1,
  maxDecelMps2: 2,
  /** Highest speed searched for the sustainable-speed estimate (m/s, ≈ 85 mph). */
  searchMaxSpeedMps: 38,
  searchStepMps: 0.1,
} as const;

/** Live prediction and trip tracking (spec §8). Priors, not measurements. */
export const TRUCK_LIVE = {
  /** Controller update rate (ms). */
  throttleMs: 1000,
  /** Fixes older than this (vs. wall clock) are stale. */
  staleMs: 15_000,
  /** Fixes with worse horizontal accuracy (m) are rejected. */
  maxAccuracyM: 100,
  /** Speed low-pass time constant (s); acceleration comes from the filtered speed. */
  speedTauS: 2,
  /** Acceleration smoothing time constant (s); clamped to +-maxAccelMps2 (physical bound for a truck). */
  accelTauS: 2,
  maxAccelMps2: 3,
  /** A sample gap above this (s) breaks integration: no fuel is invented, coverage is reduced. */
  maxGapS: 10,
  /** Along-route progress may exceed speed*dt by this factor (+ slackM) before it counts as a map-matching jump. */
  jumpFactor: 2.5,
  jumpSlackM: 60,
  /** Backward progress tolerated as GPS noise (m). */
  backwardToleranceM: 30,
  /** Highest believable speed (m/s, about 100 mph). */
  maxSpeedMps: 45,
  /** Below this fuel total (gal) trip MPG is unavailable. */
  minFuelForMpgGal: 0.001,
  storageKey: 'ep:truck:v1',
  cacheMaxEntries: 8,
} as const;

/** Full-route simulation (spec §9). Priors/numerical settings, not measurements. */
export const TRUCK_SIM = {
  /** Largest integration time step (s); steps are also cut to land exactly on terrain nodes. */
  maxDtS: 0.5,
  /** Floor for the speed target (m/s) so a bad limit can never stop the truck for ever. */
  minTargetMps: 3,
  /** Comfortable deceleration used to plan ahead for known speed-limit drops (m/s²). */
  anticipDecelMps2: 0.6,
  /** Termination guards. */
  maxStepsPerSegment: 5000,
  maxTotalTimeS: 14 * 24 * 3600,
  /** Truck cannot move faster than this for this long (s) before the run is declared stalled. */
  stallSeconds: 30,
  stallSpeedMps: 0.3,
  /** Remaining forecast: updated total needs this fraction of tracked-time coverage and of usable terrain. */
  minTrackedCoverage: 0.8,
  minTerrainCoverage: 0.8,
  /** Flat counterfactual cache size. */
  flatCacheMax: 6,
  /**
   * Air (model audit M2, prior): planning runs at the density of the standard atmosphere at each point's elevation, with a
   * sea-level temperature taken from the month. Normals: contiguous-US monthly means (NOAA 1991–2020, rounded) moved to
   * sea level with the 6.5 °C/km lapse rate (about +3 °C); approximate, logged in docs/DECISIONS.md.
   */
  air: {
    standardTempC: 15,
    lapseCPerM: 0.0065,
    seaLevelTempByMonthC: [3, 5, 9, 14, 19, 24, 27, 26, 22, 16, 10, 4],
    /** The normals were moved to sea level by about this much; the outside temperature where the truck is, roughly. */
    surfaceBelowSeaLevelC: 3,
  },
  /**
   * Descents (model audit M4, prior): above the cruise target the engine stops pulling and the truck may run this far
   * over the target before the brakes hold it (momentum carried into the next climb, as a cruise control's brake offset
   * does). Never above a known speed limit.
   */
  descentOverspeedMph: 4,
} as const;

/** Speed optimisation (T07). */
export const TRUCK_OPT = {
  /** Default comparison speeds (mph) and the slider range/step. */
  cachedSpeedsMph: [55, 60, 65, 70, 75],
  minSpeedMph: 55,
  maxSpeedMph: 75,
  stepMph: 1,
  /** Reference ("normal cruise") speed the savings are measured against (mph). */
  referenceSpeedMph: normalCruiseMph,
  /** Time differences below this (s) count as "about the same time"; savings per hour are then not reported. */
  nearZeroTimeS: 60,
  /** Fuel-cost differences below this ($) count as "about the same fuel". */
  nearZeroMoney: 0.5,
  /** Bumped whenever physics/fuel/drivetrain behaviour changes, to invalidate cached simulations. */
  physicsModelVersion: 'truck-physics-4',
  /** Bounded LRU size of cached scenario simulations. */
  simCacheMax: 24,
  /** Debounce for exact computation of intermediate slider speeds (ms). */
  sliderDebounceMs: 250,
} as const;

/** Truck page (T08): settings limits and storage. */
export const TRUCK_UI = {
  settingsKey: 'ep:truck:settings:v1',
  /** Ordinary settings: [min, max] accepted values. (The diesel price comes from the fill-ups.) */
  ranges: {
    weightLb: [10_000, 140_000],
    typicalMpg: [3, 15],
    cruiseMph: [40, 85],
    hourlyTimeValue: [0, 500],
    speedMph: [30, 90],
  },
  defaults: { weightLb: 55_000, typicalMpg: observedTrip.mpg, cruiseMph: normalCruiseMph },
  /** Debounce before recomputing after a settings change (ms). */
  settingsDebounceMs: 300,
} as const;
