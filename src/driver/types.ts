// Driving habits: the types. Distances in metres, speeds in m/s, durations in seconds, instants in epoch ms; band limits
// are hours per 1,000 miles (the unit they are typed in). Everything stays on this device: nothing here is sent anywhere.
import type { LngLat } from '../types';

/** Hours per 1,000 mi where each band begins or ends; typed by the owner, never built in (src/driver/bands.ts). */
export interface BandLimits {
  /** Under this: not possible. */ floor: number;
  /** Up to and including this: very tight. */ veryTight: number;
  /** Up to and including this: tight. */ tight: number;
  /** From this: relaxed (below it, over `tight`: normal). */ relaxed: number;
  /** From this: open. */ open: number;
}
export type Band = 'impossible' | 'veryTight' | 'tight' | 'normal' | 'relaxed' | 'open';

export type StartFrom = 'now' | 'departed' | 'usualService' | 'appointment';
export interface LoadLabel {
  loadId: string; band: Band;
  /** A not-possible load that was still delivered on time. */ heroic: boolean;
  startTs: number; targetTs: number; startFrom: StartFrom;
  /** `appointment`: the time at the shipper is not taken off ("before loading"). */ beforeLoading: boolean;
  byEndOfDay: boolean;
  distanceM: number; availableS: number; hoursPer1000: number;
  /** Hours available beyond the floor's need (negative: short). */ spareS: number;
  /** Pickup appointment to target; departure to target (null: not recorded). */ givenS: number | null; hadS: number | null;
}

/** A learned figure. `value` is null while `loads` is under `DRIVER.minLoads`; show how many there are so far. */
export interface Habit { value: number | null; average: number | null; loads: number }

export type StopPlace = 'shipper' | 'receiver' | 'fuel' | 'longRest' | 'quick' | 'traffic' | 'truckStop';
export type WeatherBin = 'cold' | 'mild' | 'hot' | 'unknown';

export interface PlacedStop {
  startTs: number; endTs: number; at: LngLat; place: StopPlace;
  /** A listed truck stop's name. */ name: string | null;
  /** Seconds with a measured engine state (the phone's label or sensor only), and of them running. */ measuredS: number; onS: number;
  weather: WeatherBin;
}
export interface QuickStop { startTs: number; endTs: number; lengthS: number; at: LngLat }

export interface FacilityMoments {
  role: 'shipper' | 'receiver'; loadId: string; at: LngLat | null;
  /** The appointment's start; `timed` false: a date with no time. */ apptTs: number | null; timed: boolean;
  arrivedTs: number | null; leftTs: number | null;
  gateCrawlS: number | null; serviceS: number | null; earlyByS: number | null;
  /** Shipper only: from the Picked up tap to leaving. */ afterPickupS: number | null;
}

export type Context = 'facility' | 'urban' | 'open';
export interface Moved { distanceM: number; movingS: number }
export interface RowSpeed {
  all: Moved; context: Record<Context, Moved>;
  /** The open road split for display only. */ highway: Moved; other: Moved;
  /** Open road by grade group (`DRIVER.gradeEdgesPct`); null without a saved profile. */ grade: Moved[] | null;
  /** Flat cruise-mode minutes (m/s, weighted by moving seconds); all cruise minutes when there is no profile. */
  cruise: { v: number; movingS: number }[]; cruiseFlat: boolean;
  byState: Record<string, Moved>; day: Moved; night: Moved;
}

/** Elapsed seconds of each window of `miles` that fitted in the leg. */
export interface PaceWindows { miles: number; elapsedS: number[] }
export interface LongRest {
  startTs: number; lengthS: number; /** Seconds after local midnight. */ startClockS: number;
  /** Driving since the rest before it; null: unknown (no earlier rest, or a hole the truck moved across). */ driveBeforeS: number | null;
}

/** One trip (shipper to receiver) or one stretch between loads. Habits are learned from rows alone. */
export interface Row {
  kind: 'trip' | 'gap'; id: string;
  /** The trip's load; a gap's: the load it leads to (null: the open end). */ loadId: string | null;
  startTs: number; endTs: number;
  /** The drive: left the shipper to reached the receiver; a gap: the whole stretch. */ legStartTs: number; legEndTs: number;
  tz: string | null;
  /** The load's tightness; null between loads or with no label. */ band: Band | null;
  heavy: boolean | null;
  /** Recorded loaded miles (trips; null between loads). */ recordedM: number | null;
  drivingS: number; daySeconds: number; nightSeconds: number;
  /** False on a coarse day: quick stops were not looked for. */ fine: boolean;
  stops: PlacedStop[]; quickStops: QuickStop[];
  /** Trips only. */ facility: FacilityMoments[];
  speed: RowSpeed;
  pace: PaceWindows[];
  rests: LongRest[];
  /** The longest driving without a long rest seen up to the end of this row (s). */ restFreeMaxS: number;
}
export interface Skipped { loadId: string; reason: string }
/** A fill-up interval with the dash's idle time. */
export interface DashIdle { fromTs: number; toTs: number; idleS: number }

export interface FacilityFigures { service: Habit; afterPickup: Habit; gateCrawl: Habit; earlyBy: Habit;
  /** The middle 80 % of service times. */ serviceRange: [number, number] | null }
export interface FacilityStats {
  shipper: FacilityFigures; receiver: FacilityFigures;
  places: { role: 'shipper' | 'receiver'; at: LngLat; visits: number; figures: FacilityFigures }[];
}

export interface SpeedStats {
  moving: Habit; context: Record<Context, Habit>; highway: Habit; other: Habit;
  /** Measured flat cruising speed, and it blended with the cruise setting (null: neither known). */ cruise: Habit; cruiseBlendedMps: number | null; cruiseFlat: boolean;
  /** Open road by grade group; `heavy`/`light` only when both have enough loads in that group. */ grade: { all: Habit; heavy: Habit | null; light: Habit | null }[];
  doorToDoor: Habit; wholeLoad: Habit;
  /** Weighted seconds lost against the cruising speed, per load, by context. */ timeLostS: Record<Context, Habit>;
  /** Flat open-road speed ÷ cruising speed. */ flatSlowdown: number | null;
  byState: Record<string, Habit>; day: Habit; night: Habit;
}

export interface PaceCurve { miles: number; loads: number; usualS: number | null; averageS: number | null;
  pushingS: number | null; /** The quarter-fastest of all loads stands in for pushing. */ pushingEstimated: boolean;
  fastestS: number | null; fastS: number | null }
export interface StopHabits {
  quickPerDrivingHour: Habit; quickLengthS: Habit;
  /** Truck-stop and fuel-stop seconds per driving hour on very tight and tight loads. */ pushedStopSPerDrivingHour: Habit;
  fuelStopS: Habit;
}
export interface RestHabits {
  count: number; driveBeforeS: number | null; lengthS: number | null; includesRelaxed: boolean;
  startClockS: number | null; longestRestFreeS: number;
}
export interface IdleShare { measuredS: number; onS: number }
export interface IdleStats {
  cells: Partial<Record<StopPlace, Partial<Record<WeatherBin, IdleShare>>>>;
  /** Scales the shares to the dash's idle hours (1 when there is nothing to check against). */ dashFactor: number; dashIntervals: number;
}

export interface Habits { facility: FacilityStats; speed: SpeedStats; pace: PaceCurve[]; stops: StopHabits; rests: RestHabits; idle: IdleStats }
