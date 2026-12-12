// Fill-up intervals (PLAN Part 5.3, pure): consecutive fill-ups, all full fills (owner, 2026-12-11). The later fill-up's
// gallons are what the truck burned since the earlier one. Miles are counted three ways; MPG is on ground miles.
// The `odometer` of a fill-up is the dash TRIP counter, reset at every fill-up (owner, 2026-12-12): the miles driven since
// the previous fill-up, not the truck's total. So an interval's dash miles are the LATER fill-up's reading alone.
import { TRIP } from '../config';
import type { Fillup } from '../fuel/fillups';
import { fillupInstant, type ZoneOf } from './fillupLink';
import { intervalTrack } from './intervalTrack';
import type { Step } from './steps';
import { M_PER_MI as M_PER_MILE } from '../util/units';


export type IntervalFlagKind = 'mpg-low' | 'mpg-high' | 'odo-gps-mismatch' | 'trip-miles-bad' | 'time-approximate' | 'low-coverage' | 'no-miles' | 'outside-days';
export interface IntervalFlag { kind: IntervalFlagKind; message: string }

export interface FillupInterval {
  fromFillupId: string; toFillupId: string; fromTs: number; toTs: number;
  gallonsMeasured: number;
  /** The later fill-up's trip miles (since the earlier fill-up) converted to ground miles; null when it was not entered. */
  milesOdometer: number | null;
  /** GPS track distance while moving, not scaled for gaps. */
  milesGps: number | null;
  /** How much of the interval the track holds (0–1): with trip miles, GPS miles ÷ trip miles; without, the share of the
   *  time it accounts for (fixes, and holes where the truck stayed parked). */
  coverage: number;
  /** Measured MPG on ground miles: the odometer's when there is one, else GPS miles when coverage is good. */
  mpg: number | null;
  mpgSource: 'odometer' | 'gps' | null;
  flags: IntervalFlag[];
  /** Used by calibration (Part 9): enough track, exact times, no suspicious flag. */
  usable: boolean;
  gallonsModelled: number | null;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

type Timed = { f: Fillup; inst: { ts: number; exact: boolean } };

/**
 * One fill split over two receipts (two tanks, two pumps, a pump limit) is one fill: receipts within `splitFillMin`
 * minutes are joined when the second's trip reading is the same as the first's (counter not yet reset) or about 0
 * (reset after the first pump). The joined fill keeps the LAST receipt's id and time (the tanks are full after it), the
 * sum of the gallons, and the trip miles since the fill-up before (the first receipt's reading, else the second's unless
 * it is the reset ~0). Without this the second receipt makes a 0-mile interval and the interval before it loses part of
 * its gallons, so both are flagged and lost.
 */
export function mergeSplitFills(list: readonly Timed[]): Timed[] {
  const out: Timed[] = [];
  for (const x of list) {
    const last = out[out.length - 1];
    const close = last && x.inst.ts - last.inst.ts <= TRIP.link.splitFillMin * 60_000;
    const eps = TRIP.link.splitFillOdoMi;
    const reset = x.f.odometer !== null && x.f.odometer <= eps;
    const sameTrip = last && (last.f.odometer === null || x.f.odometer === null || reset || Math.abs(x.f.odometer - last.f.odometer) <= eps);
    if (last && close && sameTrip) {
      out[out.length - 1] = {
        f: { ...x.f, gallons: last.f.gallons + x.f.gallons, odometer: last.f.odometer ?? (reset ? null : x.f.odometer) },
        inst: { ts: x.inst.ts, exact: x.inst.exact && last.inst.exact },
      };
    } else out.push(x);
  }
  return out;
}

/** Intervals between the fill-ups in time order; fill-ups with unreadable times are skipped. */
export function fillupIntervals(fillups: readonly Fillup[], steps: readonly Step[], tz: ZoneOf): FillupInterval[] {
  const L = TRIP.link;
  const list = mergeSplitFills(fillups.map((f) => ({ f, inst: fillupInstant(f, tz) })).filter((x): x is { f: Fillup; inst: NonNullable<typeof x.inst> } => x.inst !== null)
    .sort((a, b) => a.inst.ts - b.inst.ts));
  const out: FillupInterval[] = [];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!, b = list[i]!;
    const fromTs = a.inst.ts, toTs = b.inst.ts;
    const place = (f: Fillup): [number, number] | null => (f.location.lng !== null && f.location.lat !== null ? [f.location.lng, f.location.lat] : null);
    const tr = intervalTrack(steps, fromTs, toTs, place(a.f), place(b.f));
    const driveM = tr.driveM;
    const spanS = (toTs - fromTs) / 1000;
    // without trip miles: the share of the time the track accounts for (parked holes count, holes where it moved do not)
    const timeCoverage = spanS > 0 ? Math.min(1, (tr.coveredS + tr.parkedS) / spanS) : 0;
    const gallons = b.f.gallons;
    const tripDash = b.f.odometer; // trip counter: dash miles since fill-up `a` (reset there)
    const milesOdometer = tripDash !== null ? tripDash * L.groundMilesPerDashMile : null;
    const milesGps = driveM / M_PER_MILE;
    const flags: IntervalFlag[] = [];
    if (tripDash !== null && tripDash <= 0) flags.push({ kind: 'trip-miles-bad', message: 'The trip miles at the later fill-up are 0: the counter may have been reset before it was read.' });
    if (tripDash !== null && tripDash > L.tripMilesMax) {
      flags.push({ kind: 'trip-miles-bad', message: `${Math.round(tripDash).toLocaleString('en-US')} trip miles is more than one tank goes: was the truck's total odometer entered instead of the miles since the last fill-up?` });
    }
    const odoOk = tripDash !== null && tripDash > 0 && tripDash <= L.tripMilesMax && milesOdometer !== null;
    // Trip miles are the fact (owner, 2026-12-12: the counter is reset at every fill-up, else no reading is entered), so
    // with them the coverage is the share of those miles the track holds, not the share of the time.
    const coverage = odoOk ? Math.min(1, milesGps / milesOdometer!) : timeCoverage;
    const gpsOk = timeCoverage >= L.minCoverage && milesGps > 0;
    const mpgSource = odoOk ? 'odometer' : gpsOk ? 'gps' : null;
    const miles = mpgSource === 'odometer' ? milesOdometer : mpgSource === 'gps' ? milesGps : null;
    const mpg = miles !== null && gallons > 0 ? miles / gallons : null;
    if (mpgSource === null) flags.push({ kind: 'no-miles', message: 'No trip miles entered and too little track to count miles.' });
    if (mpg !== null && mpg < L.mpgLow) flags.push({ kind: 'mpg-low', message: `${r1(mpg)} mpg is below ${L.mpgLow}: probably an unlogged fill-up between them.` });
    if (mpg !== null && mpg > L.mpgHigh) flags.push({ kind: 'mpg-high', message: `${r1(mpg)} mpg is above ${L.mpgHigh}: probably a typo or a missed stretch.` });
    // more track than trip miles cannot be missing track: the gallons then belong to fewer miles than were driven
    if (odoOk && milesGps > milesOdometer! * (1 + L.odoGpsTolerance)) {
      flags.push({ kind: 'odo-gps-mismatch', message: `The track has ${Math.round(milesGps)} mi but the trip counter ${Math.round(milesOdometer!)} mi (ground): was there a fill-up between them that is not logged?` });
    }
    if (!a.inst.exact || !b.inst.exact) flags.push({ kind: 'time-approximate', message: 'A fill-up has only a date, so the track miles for this interval are approximate.' });
    if (coverage < L.minCoverage) {
      flags.push({ kind: 'low-coverage', message: odoOk
        ? `The track has ${Math.round(milesGps)} of the ${Math.round(milesOdometer!)} trip miles (${Math.round(coverage * 100)} %): the measured MPG stands, but the miles without track cannot be split into highway, idle and the rest.`
        : `The track covers ${Math.round(coverage * 100)} % of this interval's time.` });
    }
    const bad = flags.some((f) => f.kind !== 'time-approximate' && f.kind !== 'low-coverage');
    out.push({
      fromFillupId: a.f.id, toFillupId: b.f.id, fromTs, toTs, gallonsMeasured: gallons, milesOdometer, milesGps, coverage, mpg, mpgSource, flags,
      usable: !bad && coverage >= L.minCoverage && a.inst.exact && b.inst.exact && mpg !== null, gallonsModelled: null,
    });
  }
  return out;
}

/**
 * The intervals of the picked days, counted on the track of every saved day they span (`full`), but usable only when the
 * picked days alone hold the track (`own`, the same fill-ups on the picked days' steps): the fuel model runs on the picked
 * days, so an interval reaching past them cannot be compared with it or calibrated from it here. Before, the coverage
 * counted only the picked days, so an interval that began the day before read as a few percent (owner, 2026-12-12).
 */
export function limitToPicked(full: readonly FillupInterval[], own: readonly FillupInterval[]): FillupInterval[] {
  const byKey = new Map(own.map((i) => [`${i.fromFillupId}>${i.toFillupId}`, i]));
  return full.map((i) => {
    const o = byKey.get(`${i.fromFillupId}>${i.toFillupId}`);
    if (!i.usable || o?.usable) return i;
    return { ...i, usable: false, flags: [...i.flags, { kind: 'outside-days', message: 'Part of it is outside the days picked, so it is not modelled here: pick every day it spans to compare it with the model.' }] };
  });
}
