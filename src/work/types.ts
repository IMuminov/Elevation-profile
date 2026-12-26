// The work model's types (docs/WEEKS_TRIPS_PLAN.md, Appendix A): trips, the gaps between them, weeks. Types only.
import type { Load } from '../loads/api';
import type { TraceParts } from '../truck/simulation/drivenTrace';
import type { Segment, Stop } from '../trip/types';
import type { FactSample } from './dayFacts';

export type Src = 'statement' | 'scale' | 'dash' | 'fillups' | 'button' | 'gps' | 'board' | 'route' | 'model' | 'typed' | 'assumed' | 'override';
/** A figure with where it came from. `est`: drawn with ≈. */
export interface Num { v: number; src: Src; est: boolean }
export interface At { ts: number; src: Src }

/** Time split of a phase or a gap piece; every field null without a track. */
export interface TimeSplit { movingS: number | null; stoppedS: number | null; idleS: number | null; offS: number | null; unknownS: number | null; unrecordedS: number | null }
/** Fuel of a trip or a gap piece (§4.4). */
export interface FuelShare {
  gal: number | null; usd: number | null;
  /** 0–1 of the gallons that come from closed fill-up intervals. */ measuredShare: number;
  method: 'model' | 'miles' | 'time' | 'estimate' | null;
  /** Gallons of the open stretch (final at the next full fill-up). */ pendingGal: number; pendingUsd: number;
  idleS: number | null; idleGal: number | null; idleUsd: number | null;
  intervalIds: string[];
  /** A fill-up it rests on has a date but no time, and its gallons were shared with another trip or gap: the tank's
   *  total is right, this share of it is a guess (counted as estimated, not measured). */ dateOnly?: boolean;
}

export type PhaseKind = 'pickup' | 'loaded' | 'delivery';
export interface Phase { kind: PhaseKind; startTs: number; /** null: still running. */ endTs: number | null; time: TimeSplit }

export type TripStatus = 'booked' | 'at-pickup' | 'loaded' | 'at-delivery' | 'closed';
export interface TripMiles { loaded: Num | null; gps: number | null; /** 0–1 of the loaded phase the track accounts for. */ coverage: number | null }
export interface TripFuel extends FuelShare { mpg: number | null; fillupIds: string[]; parts: TraceParts | null;
  /** A trip under way: the saved plan's dollars for the miles still ahead; null without a plan. In no sum. */ aheadUsd?: number | null }
export interface TripMoney {
  grossUsd: number | null; cutUsd: number | null; fuelUsd: number | null; tollsUsd: number;
  earnedUsd: number | null; truckUsd: number | null; fixedUsd: number | null; netUsd: number | null;
  settlementId: string | null;
  /** False: no tolls typed and none billed yet, so `tollsUsd` 0 is not "no tolls" (I6). */ tollsKnown?: boolean;
  rates: { grossPerLoadedMile: number | null; earnedPerLoadedMile: number | null; netPerLoadedMile: number | null; netPerHour: number | null; netPerDrivingHour: number | null };
}
export interface TripTerrain {
  src: 'gps' | 'route'; climbM: number; descentM: number; maxElevM: number | null; minElevM: number | null; steepestPct: number | null; milesByGrade: number[];
  /** Share (0–1) of the recorded track's elevation samples that were trusted; null for the planned route and records made before it was kept. */
  trustedShare: number | null;
}
export interface TripWeatherSum { tempMinC: number | null; tempMaxC: number | null; tempMeanC: number | null; headMps: number | null; wetS: number; snowS: number }
export interface TripDriving { movingAvgMph: number | null; cruiseGpsMph: number | null; overTargetS: number; harsh: number; harshPer100Mi: number | null }
export interface QualityNote { level: 'info' | 'warn'; text: string; fix?: string }

export interface Trip {
  id: string; load: Load; order: number;
  weekKey: string | null; weekSrc: 'statement' | 'pickup-date' | 'delivery-date' | null;
  status: TripStatus;
  /** The four moments of §3.1. The trip runs from pickup.arrive to delivery.depart. */
  pickup: { arrive: At | null; depart: At | null }; delivery: { arrive: At | null; depart: At | null };
  startTs: number | null; endTs: number | null;
  phases: Phase[]; stops: Stop[];
  miles: TripMiles; weight: { cargoLb: Num; grossLb: Num };
  fuel: TripFuel; money: TripMoney;
  terrain: TripTerrain | null; weather: TripWeatherSum | null; driving: TripDriving | null;
  /** The gap that led to this trip, for the "Before this load" line; in no sum of the trip. */ before: { emptyMiles: Num | null; hours: number } | null;
  notes: QualityNote[];
}

/** Between two trips (§3.2). `toTripId` null: the open gap. */
export interface Gap { id: string; fromTripId: string; toTripId: string | null; startTs: number; /** null: still running. */ endTs: number | null; emptyMiles: Num | null; stops: Stop[]; pieces: GapPiece[] }
/** The part of a gap inside one week. */
export interface GapPiece { gapId: string; weekKey: string; startTs: number; endTs: number; emptyMiles: Num | null; time: TimeSplit; fuel: FuelShare }

export interface WeekHours { loadDrivingS: number; onSiteS: number; loadStoppedS: number; emptyDrivingS: number; betweenIdleS: number; betweenOffS: number; unrecordedS: number;
  /** Not in the truck (a rental car to another truck: the mileage log's times not in the truck). */ offTruckS: number }
export interface WeekBetween { pieces: GapPiece[]; emptyMiles: number | null; hours: number; idleS: number | null; fuelGal: number | null; fuelUsd: number | null; truckUsd: number | null; fixedUsd: number | null; costUsd: number | null; perLoadedMile: number | null }
export interface Week {
  key: string; status: 'future' | 'current' | 'closed' | 'settled'; trips: Trip[]; between: WeekBetween;
  /** By the paycheck, and by the work (§4.7). */ money: import('../money/ledger').WeekMoney;
  /** The week by the work (§4.7); null when a trip has no net (I8). */ work: { tripsUsd: number; betweenUsd: number; otherCostsUsd: number; tankUsd: number; netUsd: number } | null;
  miles: { loaded: number; empty: number | null; total: number | null; gps: number | null; dash: number | null; carrier: number | null };
  fuel: { boughtGal: number; boughtUsd: number; fillupIds: string[]; burnedGal: number | null; burnedUsd: number | null; mpg: Num | null; idleS: number | null; idleGal: number | null; idleUsd: number | null; tankDeltaUsd: number | null; /** The tank warnings of §4.4. */ notes: QualityNote[] };
  hours: WeekHours | null;
  rates: { netPerHour168: number | null; netPerDay: number | null; netPerMile: number | null; grossPerLoadedMile: number | null; costPerMile: number | null; emptyShare: number | null; hoursOnLoads: number | null };
  compare: { weeks: number; netPerHour168: number | null; netPerMile: number | null; grossPerLoadedMile: number | null } | null;
}
export interface WorkModel { trips: Trip[]; gaps: Gap[]; weeks: Week[]; undated: Load[];
  /** Every closed fill-up interval and what each trip and gap piece got of it (§4.4, I2). */ intervals: import('./fuelAlloc').IntervalAlloc[];
  /** The trip under way, or null between loads. */ current: Trip | null; openGap: Gap | null; today: string;
  /** The moments the Trip Logger saw at each load's exact pins (this device's recording), by load id. */
  seen?: ReadonlyMap<string, import('./atPin').Seen>;
  /** The recorded track the model stands on: the trip chart and the map track read it (Part 8); null without day facts. */
  engine?: ReadonlyMap<string, import('../trip/engineHours').EngineTime>;
  track: { samples: FactSample[]; segments: Segment[] } | null;
  /** The times of the full fill-ups that cut the fuel timeline, as the model read them (the enrichment cuts at them). */
  fillTs: number[];
  /** The elevation profile of each trip's loaded phase by trip id, from its enrichment (Part 9). */
  profiles: Record<string, import('./terrainOf').TerrainProfile> }

/** A trip's times corrected by hand (§5.3 `POST /api/work/edits/:loadId`), epoch ms. Each is optional. */
export interface TripEdit { v: 1; pickupTs?: number; pickupEndTs?: number; deliveryTs?: number; deliveryEndTs?: number }

/** The four moments of §3.1 with where each came from; null: no source has it. */
export interface Anchors {
  pickup: { arrive: At | null; depart: At | null };
  delivery: { arrive: At | null; depart: At | null };
  /** A moment was earlier than the one before it and was moved up to it. */
  outOfOrder: boolean;
  /** Past the delivery appointment with nothing saying it was delivered: held open, still on the road (src/work/held.ts). */
  held?: boolean;
  /** The trip would have started before the previous trip ended and was moved to its end (set by `orderLoads`). */
  overlap: boolean;
}
