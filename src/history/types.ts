import type { DriveMode } from '../trip/types';
import type { TimeSplit, TripTerrain } from '../work/types';

export interface HistoryTrip {
  id: string;
  vehicleId: string;
  trailerId: string;
  sourceRevision: string;
  startTs: number;
  endTs: number;
  /** Existing work-trip ID; tracks remain in the day-fact store. */
  trackRef: string;
  distanceM: number | null;
  massKg: number | null;
  massSource: 'assumed' | 'recorded' | 'unknown';
  time: TimeSplit;
  terrain: TripTerrain | null;
  recordedGal: number | null;
  lanes: string[];
  revisionKey?: string;
  facilities?: { key: string; label: string; seconds: number }[];
  gap?: { id: string; miles: number | null; pieces: TimeSplit[] };
  loadedTime?: TimeSplit;
  segments: HistorySegment[];
}
export interface HistorySegment {
  tripId: string;
  startTs: number;
  endTs: number;
  mode: DriveMode;
  distanceM: number;
  movingS: number;
  meanMps: number;
  accelerationJPerKg: number | null;
}
export interface BehaviorProfile {
  modelVersion: string;
  cutoffTs: number;
  source: 'lane' | 'general' | 'default';
  tripCount: number;
  matchedMiles: number;
  meanMovingMps: number | null;
  stoppedSPerM?: number | null;
  engineIdleSPerM: number | null;
}
