// Glue between the Trips view and the calibration (PLAN Part 9, pure): which profile the model runs with, the truck's mass
// along the trip from the matched loads, and the rows a model run adds to the saved calibration.
import type { Load } from '../loads/api';
import type { TruckProfile } from '../truck/physics/profile';
import { calibratedProfile, type CalibRow } from './calibrate';
import { calibView, type CalibStore, type CalibView } from './calibStore';
import { intervalRows } from './calibRows';
import type { LoadPlaces } from './loadLink';
import { loadWindows, massLookup, parseCargoLb, type MassAt } from './loadMass';
import type { TripResult } from './tripData';
import { modelBasis, type TripModelRun } from './tripModel';

/** The saved calibration seen from the prior profile in force now. */
export const viewFor = (store: CalibStore, prior: TruckProfile): CalibView => calibView(store.get(), modelBasis(prior));

/** The profile the model runs with: the calibrated one only when the owner switched it on and 15 good intervals exist. */
export function effectiveProfile(store: CalibStore, prior: TruckProfile): TruckProfile {
  const v = viewFor(store, prior);
  return v.active && v.fit ? calibratedProfile(prior, v.fit.theta).profile : prior;
}

/** A short text that changes whenever the model's profile does (so a switch re-runs the model). */
export function calibSignature(store: CalibStore, prior: TruckProfile): string {
  const v = viewFor(store, prior);
  return v.active && v.fit ? `cal:${v.fit.theta.map((t) => t.toFixed(4)).join(',')}` : 'priors';
}

export interface TripMass { at: (ts: number) => MassAt; signature: string; matchedLoads: number }

/** Truck mass along the trip: tare + each matched load's cargo while loaded (PLAN Part 9). `fallbackKg` is used while the load state is unknown. */
export function tripMass(r: TripResult, loads: readonly Load[], places: readonly LoadPlaces[], fallbackKg: number): TripMass {
  const byId = new Map(loads.map((l) => [l.id, l]));
  const weights = places.map((p) => ({ loadId: p.loadId, cargoLb: parseCargoLb(byId.get(p.loadId)?.weight) }));
  const windows = r.range ? loadWindows(r.links.stops, weights, r.range[0], r.range[1]) : [];
  return {
    at: massLookup(windows, fallbackKg, windows.length > 0),
    signature: windows.map((w) => `${w.loadId}:${w.fromTs}:${w.toTs}:${w.cargoLb}:${w.assumed ? 1 : 0}`).join('|') || 'unknown',
    matchedLoads: windows.length,
  };
}

const sameRow = (a: CalibRow, b: CalibRow): boolean => a.basis === b.basis && a.measuredGal === b.measuredGal && a.usable === b.usable
  && a.x.every((v, i) => Math.abs(v - b.x[i]!) < 1e-6) && a.massKnownShare === b.massKnownShare && a.noWeatherShare === b.noWeatherShare
  && a.gradeGapShare === b.gradeGapShare && a.assumedCargoShare === b.assumedCargoShare;

/** Saves this run's usable intervals; only rows that are new or different are written. Returns how many were written. */
export function saveIntervals(store: CalibStore, run: TripModelRun, r: TripResult, prior: TruckProfile, now: number): number {
  const had = store.get().rows;
  const fresh = intervalRows(run, r, prior, now).filter((row) => !had[row.key] || !sameRow(had[row.key]!, row));
  if (fresh.length) store.upsert(fresh);
  return fresh.length;
}
