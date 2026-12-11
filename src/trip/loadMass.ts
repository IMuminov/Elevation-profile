// The truck's mass along a recorded trip (PLAN Part 9, pure): tare 35,000 lb, plus the load's cargo while loaded.
// Loaded runs from the pickup stop's departure to the delivery stop's arrival (the stops `linkTrip` found). A load whose
// weight text cannot be read is taken as the typical cargo and flagged. Without any matched load the load state is unknown.
import { TRIP } from '../config';
import { lbToKg } from '../truck/physics/units';
import type { Stop } from './types';

const KG_PER_LB = 0.45359237;

/** Cargo pounds from a bot weight text ("42,000 lbs", "42k", "19.5 tons", "18000 kg"); null when unreadable or implausible. */
export function parseCargoLb(text: string | null | undefined): number | null {
  if (!text) return null;
  const nums = [...text.toLowerCase().matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k\b|kg\b|kgs\b|tons?\b|t\b|lbs?\b|pounds?\b)?/g)]
    .map((m) => ({ v: Number(m[1]!.replace(/,/g, '')), unit: m[2] ?? '' }))
    .filter((x) => Number.isFinite(x.v) && x.v > 0);
  if (nums.length !== 1) return null; // none, or a range / several numbers: do not guess
  const { v, unit } = nums[0]!;
  const lb = unit === 'k' ? v * 1000 : unit.startsWith('kg') ? v / KG_PER_LB : unit.startsWith('t') ? v * 2000 : v;
  return lb >= 100 && lb <= TRIP.calib.maxCargoLb ? Math.round(lb) : null;
}

/** `appt`: the load's appointment span (pickup window start → delivery window end) when the message gives one. */
export interface LoadWeight { loadId: string; cargoLb: number | null; appt?: [number, number] | null }
export type MassKind = 'loaded' | 'loaded-assumed' | 'deadhead' | 'unknown';
/** `unknown`: a load whose stops were not found on the track; while its appointment span lasts the weight is unknown. */
export interface LoadWindow { loadId: string; fromTs: number; toTs: number; cargoLb: number; assumed: boolean; unknown?: boolean }

/**
 * Loaded windows: [pickup departure, delivery arrival] per load. A delivery with no pickup stop on the track starts
 * loaded at `trackFrom`; a pickup with no delivery stop stays loaded to `trackTo`. Loads with neither stop have no window.
 */
export function loadWindows(stops: readonly Stop[], weights: readonly LoadWeight[], trackFrom: number, trackTo: number): LoadWindow[] {
  const out: LoadWindow[] = [];
  for (const w of weights) {
    const pick = stops.find((s) => s.kind === 'pickup' && s.loadId === w.loadId);
    const del = stops.find((s) => s.kind === 'delivery' && s.loadId === w.loadId);
    if (!pick && !del) {
      // not matched to any stop: the truck may have carried it, so its appointment span is not "empty" (deadhead)
      if (w.appt && w.appt[1] > w.appt[0]) out.push({ loadId: w.loadId, fromTs: w.appt[0], toTs: w.appt[1], cargoLb: 0, assumed: false, unknown: true });
      continue;
    }
    const fromTs = pick ? pick.endTs : trackFrom, toTs = del ? del.startTs : trackTo;
    if (toTs <= fromTs) continue;
    const cargo = w.cargoLb ?? TRIP.calib.typicalCargoLb;
    out.push({ loadId: w.loadId, fromTs, toTs, cargoLb: cargo, assumed: w.cargoLb === null });
  }
  return out.sort((a, b) => a.fromTs - b.fromTs);
}

export interface MassAt { massKg: number; kind: MassKind }
/** Mass at a time. With no window at all the state is unknown and the fallback (the Truck page's weight) is used. */
export function massLookup(windows: readonly LoadWindow[], fallbackKg: number, loadsKnown: boolean): (ts: number) => MassAt {
  const tare = TRIP.calib.tareLb;
  const loaded = windows.filter((x) => !x.unknown), unknown = windows.filter((x) => x.unknown);
  return (ts) => {
    const w = loaded.find((x) => ts >= x.fromTs && ts <= x.toTs);
    if (!w && unknown.some((x) => ts >= x.fromTs && ts <= x.toTs)) return { massKg: fallbackKg, kind: 'unknown' };
    if (w) return { massKg: lbToKg(tare + w.cargoLb), kind: w.assumed ? 'loaded-assumed' : 'loaded' };
    return loadsKnown ? { massKg: lbToKg(tare), kind: 'deadhead' } : { massKg: fallbackKg, kind: 'unknown' };
  };
}
