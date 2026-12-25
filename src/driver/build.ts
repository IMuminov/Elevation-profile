// The driving habits from the data the app already has, on this device only: nothing here is stored or sent anywhere.
// `buildDriver` is the one entry; `learnHabits` learns from any subset of the rows (a report card predicts each past
// load from the rows before it).
import { exactPinOf } from '../loads/pin';
import type { Fillup } from '../fuel/fillups';
import { fillupInstant } from '../trip/fillupLink';
import { factsByDate } from '../work/dayFacts';
import { zoneOfFacts } from '../work/trackTrip';
import type { Trip, WorkModel } from '../work/types';
import { figuresFor, learnFacility } from './facility';
import { samplesBetween } from './halts';
import { learnIdle } from './idle';
import { labelLoad, realTs, weekBandCounts } from './loadBand';
import { learnPace } from './pace';
import { learnRests } from './rests';
import { buildRows, type RowsInput } from './rows';
import { learnSpeed } from './speed';
import { learnStops } from './stops';
import type { Band, BandLimits, DashIdle, FacilityStats, Habits, LoadLabel, Row, Skipped } from './types';

export interface DriverInput extends Omit<RowsInput, 'model'> {
  model: RowsInput['model'] & Partial<Pick<WorkModel, 'engine'>>;
  fillups: readonly Fillup[];
  /** The owner's tightness scale; null: no labels. */ bands: BandLimits | null;
  /** The cruise speed of Settings (m/s). */ cruiseSettingMps?: number | null;
}

export interface DriverData {
  /** By load id; a load with no label has no entry. */ labels: Map<string, LoadLabel>;
  /** By week key. */ weekBands: Map<string, Partial<Record<Band, number>>>;
  rows: Row[]; skipped: Skipped[]; dash: DashIdle[];
  habits: Habits;
}

export interface LearnOptions { now: number; dash?: readonly DashIdle[]; cruiseSettingMps?: number | null }

/** Everything learned from these rows (and the dash intervals that ended by `now`). */
export function learnHabits(rows: readonly Row[], o: LearnOptions): Habits {
  return {
    facility: learnFacility(rows, o.now), speed: learnSpeed(rows, o.now, o.cruiseSettingMps ?? null), pace: learnPace(rows, o.now),
    stops: learnStops(rows, o.now), rests: learnRests(rows, o.now), idle: learnIdle(rows, (o.dash ?? []).filter((d) => d.toTs <= o.now)),
  };
}

/** The labels of `trips`, with the usual time at each shipper as `facility` has learned it. */
export function labelTrips(trips: readonly Trip[], samples: RowsInput['model']['track'], facility: FacilityStats | null, bands: BandLimits | null, now: number): Map<string, LoadLabel> {
  const out = new Map<string, LoadLabel>();
  for (const trip of trips) {
    const usualServiceS = facility ? figuresFor(facility, 'shipper', exactPinOf(trip.load.pickup)?.at ?? null).service.value : null;
    const left = realTs(trip.pickup.depart);
    const drive = trip.status === 'loaded' && left !== null && samples ? samplesBetween(samples.samples, left, now) : [];
    const label = labelLoad({ trip, usualServiceS, drivenM: drive.length ? drive.reduce((a, s) => a + s.m, 0) : null, now }, bands);
    if (label) out.set(trip.id, label);
  }
  return out;
}

/** The fill-up intervals the dash's engine hours cover, with their idle time. */
function dashIdle(i: DriverInput): DashIdle[] {
  const zone = zoneOfFacts(factsByDate(i.facts));
  const at = new Map(i.fillups.map((f) => [f.id, fillupInstant(f, zone)?.ts]));
  return [...(i.model.engine ?? [])].flatMap(([id, e]) => {
    const [a, b] = id.split('>');
    const fromTs = at.get(a ?? ''), toTs = at.get(b ?? '');
    return fromTs === undefined || toTs === undefined ? [] : [{ fromTs, toTs, idleS: e.idleS }];
  });
}

export function buildDriver(i: DriverInput): DriverData {
  const { model, bands, now } = i;
  const { rows, skipped } = buildRows(i);
  // the usual time at the shipper comes first: the labels need it, and each row carries its load's band
  const labels = labelTrips(model.trips, model.track, learnFacility(rows, now), bands, now);
  for (const r of rows) if (r.kind === 'trip' && r.loadId !== null) r.band = labels.get(r.loadId)?.band ?? null;
  const dash = dashIdle(i);
  const habits = learnHabits(rows, { now, dash, cruiseSettingMps: i.cruiseSettingMps ?? null });
  return { labels, weekBands: weekBandCounts(model.trips, labels), rows, skipped, dash, habits };
}
