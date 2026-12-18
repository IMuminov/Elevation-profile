import type { TerrainQuality } from '../terrain/types';

/** Known speed limit on [startM, endM) of the route (m, m/s). Unknown stretches have no entry. */
export interface SpeedLimitSpan {
  startM: number;
  endM: number;
  mps: number;
}

export interface SimOptions {
  /** Target cruise speed (m/s). Known limits take precedence (spec §9). */
  targetSpeedMps: number;
  speedLimits?: readonly SpeedLimitSpan[];
  /**
   * Initial speed (m/s). Documented default: the effective target at the route start (the truck is assumed to
   * already be cruising; launch from rest and stops are not modelled).
   */
  initialSpeedMps?: number;
  /** Speed to be reached at the end of the route (default: no end constraint beyond the target/limits). */
  endSpeedMps?: number;
  massKg?: number;
  massSchedule?: readonly { startM: number; massKg: number }[];
  /** Explicit scenario engagement; unknown assumes idle when coasting. */
  drivetrainEngaged?: boolean;
  /** Sea-level temperature (°C) for the air density along the route (model audit M2); default the standard 15 °C. */
  seaLevelTempC?: number;
  /** The route's weather (wind, temperature, wet road per span of the route forecast); absent = still air. */
  weather?: import('./weatherAir').SimWeather;
  /** How far over the target the truck may run downhill before braking (m/s; model audit M4). Default
   *  TRUCK_SIM.descentOverspeedMph; 0 = hold the target exactly. */
  descentOverspeedMps?: number;
  maxDtS?: number;
  /** AbortSignal-compatible; checked every segment. */
  signal?: { aborted: boolean };
}

export interface Span {
  startM: number;
  endM: number;
}

export type SimStatus = 'complete' | 'stalled' | 'aborted' | 'invalid' | 'guard';

export interface SimCoverage {
  /** Fraction of the simulated route with usable elevation. */
  terrainUsableFraction: number;
  unavailableM: number;
  lowQualityM: number;
  reducedFidelity: boolean;
  /** Fraction of the route covered by a known speed limit. */
  speedLimitKnownFraction: number;
  /** True when no speed-limit data exist: the target is hypothetical, not a driving recommendation. */
  hypotheticalTarget: boolean;
  /** Fraction of the simulated route that had weather (0 when run in still air). */
  weatherFraction?: number;
}

export interface RouteSimulation {
  hills?: import('../../history/hills').HillForecast[];
  status: SimStatus;
  reason?: string;
  /** Node arrays (length = nodes reached; node 0 = route start). Meters, seconds, gallons, m/s. */
  distance: Float64Array;
  timeS: Float64Array;
  fuelGal: Float64Array;
  speedMps: Float64Array;
  totals: {
    distanceM: number;
    /** Moving time only: stops, traffic and rest periods are not predicted. */
    movingTimeS: number;
    fuelGal: number;
    mpg: number | null;
    avgSpeedMps: number;
    /** Largest excursion above a known speed limit (m/s); the controller lags slightly on drops. */
    maxOverLimitMps: number;
  };
  powerLimitedSpans: Span[];
  /** Any braking (retarder/service) needed to hold the target downhill. No claim of safe descent. */
  brakingSpans: Span[];
  /** Subset where braking demand exceeds the engine-brake/retarder prior. */
  serviceBrakeSpans: Span[];
  coverage: SimCoverage;
  etaLabel: string;
  /** Echo of the scenario, for cache keys and display. */
  targetSpeedMps: number;
  initialSpeedMps: number;
  qualityCounts: Record<TerrainQuality, number>;
}
