import type { TraceParams, TraceSegment } from '../simulation/drivenTrace';
import type { TruckProfile } from '../physics/profile';
import type { Drivetrain } from '../physics/transmissionModel';
import type { RouteSimulation, SimOptions } from '../simulation/types';
import type { TruckTerrain } from '../terrain/types';

/** Options shared by every scenario of a request; only `targetSpeedMps` varies (set per speed by the handler). */
export type BaseSimOptions = Omit<SimOptions, 'targetSpeedMps' | 'signal'>;

export interface ScenarioRequest {
  kind: 'scenarios';
  /** Monotonic request version: only the newest version's response may be used. */
  version: number;
  terrain: TruckTerrain;
  profile: TruckProfile;
  drivetrain: Drivetrain;
  base: BaseSimOptions;
  speedsMph: number[];
}

export type ScenarioResponse =
  | { kind: 'scenarios'; version: number; ok: true; sims: RouteSimulation[] }
  | { kind: 'scenarios'; version: number; ok: false; error: string };

/** Trip model (Part 8): the counterfactual runs of recorded driving segments, run in the same worker. */
export interface TripModelRequest {
  kind: 'trip-model';
  version: number;
  profile: TruckProfile;
  params: TraceParams;
  segments: TraceSegment[];
}

export type TripModelResponse =
  | { kind: 'trip-model'; version: number; ok: true; /** gallons of each of the six runs, per segment */ runs: number[][] }
  | { kind: 'trip-model'; version: number; ok: false; error: string };
