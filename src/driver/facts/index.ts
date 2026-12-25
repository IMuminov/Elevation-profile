// Every group of driving facts. Pure.
import type { FillupInterval } from '../../trip/intervals';
import type { Segment } from '../../trip/types';
import type { Units } from '../../util/units';
import type { DayFacts, FactSample } from '../../work/dayFacts';
import type { Gap, Trip } from '../../work/types';
import type { LoadCase } from '../cases';
import type { OnTimeResult } from '../onTime';
import type { BandLimits, Habits, LoadLabel, Row } from '../types';
import { drivingFacts } from './driving';
import { betweenFacts, fuelFacts, idleFacts } from './fuel';
import type { FactGroup } from './kit';
import { onTimeFacts, spareFacts } from './onTime';
import { paceFacts } from './pace';
import { speedFacts } from './speed';
import { facilityFacts, stopFacts } from './stops';
import { tightnessFacts } from './tightness';

export interface FactsInput {
  rows: readonly Row[]; cases: readonly LoadCase[]; results: ReadonlyMap<string, OnTimeResult>; habits: Habits;
  labels: ReadonlyMap<string, LoadLabel>; bands: BandLimits | null;
  samples: readonly FactSample[]; segments: readonly Segment[]; days: readonly DayFacts[];
  trips: readonly Trip[]; gaps: readonly Gap[]; intervals: readonly FillupInterval[];
  cruiseSettingMps: number | null; idleGalPerH: number; units: Units; now: number;
}

export function driverFacts(i: FactsInput): FactGroup[] {
  const c = { units: i.units, now: i.now };
  return [
    tightnessFacts(i, c), paceFacts(i.rows, i.samples, i.habits, c), speedFacts(i, c), drivingFacts(i), stopFacts(i.rows, i.habits),
    facilityFacts(i.cases, i.habits), onTimeFacts(i.cases, i.results), spareFacts(i.cases, i.results), betweenFacts(i.rows, i.gaps, c),
    idleFacts(i.rows, i.habits, i.idleGalPerH), fuelFacts(i, c),
  ];
}
