// Fill-up intervals (PLAN Part 5.3, pure): consecutive full fill-ups (owner, 2026-12-11; a partial fill-up is folded into
// the next full one, 2026-12-12). The later fill-up's gallons are what the truck burned since the earlier one. Miles are counted three ways; MPG is on ground miles.
// The `odometer` of a fill-up is the dash TRIP counter, reset at every fill-up (owner, 2026-12-12): the miles driven since
// the previous fill-up, not the truck's total. So an interval's dash miles are the LATER fill-up's reading alone.
import { TRIP } from '../config';
import { dashFactorAt } from '../fuel/dashMiles';
import { wallClock, type Fillup } from '../fuel/fillups';
import { fillupInstant, type ZoneOf } from './fillupLink';
import { intervalTrack } from './intervalTrack';
import type { Step } from './steps';
import { M_PER_MI as M_PER_MILE } from '../util/units';
import type { EngineTime } from './engineHours';
import { truckSwapTimes } from '../loads/truckLog';
import { truckAtWall, type TruckId } from '../truck/trucks';


export type IntervalFlagKind = 'mpg-low' | 'mpg-high' | 'odo-gps-mismatch' | 'trip-miles-bad' | 'small-fill' | 'includes-partial'
  | 'time-approximate' | 'low-coverage' | 'no-miles' | 'outside-days' | 'truck-change';
export interface IntervalFlag { kind: IntervalFlagKind; message: string }

/** Flags that only inform: the interval's numbers still count everywhere. */
const INFO_FLAGS: ReadonlySet<IntervalFlagKind> = new Set(['time-approximate', 'low-coverage', 'includes-partial']);
/** Out-of-the-ordinary FILL-UPS (owner, 2026-12-12: the trip miles, engine hours and gallons entered are never in
 *  doubt; these rules point at the fill-up record instead: a partial fill or a fill-up that was not logged). */
export const OUT_OF_ORDINARY: ReadonlySet<IntervalFlagKind> = new Set(['mpg-low', 'mpg-high', 'odo-gps-mismatch', 'small-fill']);

export interface FillupInterval {
  fromFillupId: string; toFillupId: string; fromTs: number; toTs: number;
  /** The later fill-up's gallons, plus those of the partial fill-ups folded into it. */
  gallonsMeasured: number;
  /** The trip miles since the earlier fill-up in ground miles (dash miles × the dash→ground factor, except readings
   *  worked out on a map: TRIP.link.groundTripMilesIds); null when not entered. */
  milesOdometer: number | null;
  /** GPS track distance while moving, not scaled for gaps. */
  milesGps: number | null;
  /** How much of the interval the track holds (0–1): with trip miles, GPS miles ÷ trip miles; without, the share of the
   *  time it accounts for (fixes, and holes where the truck stayed parked). */
  coverage: number;
  /** Measured MPG on ground miles: the odometer's when there is one, else GPS miles when coverage is good. */
  mpg: number | null;
  mpgSource: 'odometer' | 'gps' | null;
  /** Trip engine hours since the earlier fill-up (minutes), as entered (partial fill-ups' readings added); null when not entered. */
  engineMinutes: number | null;
  /** Partial fill-ups inside the interval (their gallons are in `gallonsMeasured`). */
  partialIds: string[];
  /** The engine hours split into driving and idle on the track (src/trip/engineHours.ts); set by `computeTrip`. */
  engineTime?: EngineTime | null;
  flags: IntervalFlag[];
  /** Used by calibration (Part 9): enough track, exact times, no out-of-the-ordinary fill-up. */
  usable: boolean;
  gallonsModelled: number | null;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

/** One fill-up in time order. `partials` are partial fill-ups folded into it (see `foldPartials`). */
export type Timed = { f: Fillup; inst: { ts: number; exact: boolean }; partials?: Fillup[] };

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
      const f = { ...x.f };
      delete f.gaugePct; // the gauge before the whole fill is the first receipt's
      out[out.length - 1] = {
        f: { ...f, ...(last.f.gaugePct !== undefined ? { gaugePct: last.f.gaugePct } : {}), gallons: last.f.gallons + x.f.gallons, odometer: last.f.odometer ?? (reset ? null : x.f.odometer), engineMinutes: last.f.engineMinutes ?? x.f.engineMinutes ?? null },
        inst: { ts: x.inst.ts, exact: x.inst.exact && last.inst.exact },
      };
    } else out.push(x);
  }
  return out;
}

/** The tank was not filled up: typed "partial" in the bot, or listed in TRIP.link.partialFillIds. */
export const isPartial = (f: Pick<Fillup, 'id' | 'partial'>): boolean => f.partial === true || TRIP.link.partialFillIds.includes(f.id);

/**
 * A partial fill-up does not fill the tank, so it cannot end an interval: its gallons are added to the next full
 * fill-up's (the tank is full again there, and both went in since the last full one). Its trip miles and engine hours,
 * when entered (the counters were reset there), are added to the next reading; when not entered, the counters were not
 * reset and the next reading already holds them. A partial fill-up with no full one after it yet waits.
 */
export function foldPartials(list: readonly Timed[]): Timed[] {
  const out: Timed[] = [];
  let pending: Fillup[] = [];
  for (const x of list) {
    if (isPartial(x.f)) { pending.push(x.f); continue; }
    out.push(pending.length ? { ...x, partials: [...(x.partials ?? []), ...pending] } : x);
    pending = [];
  }
  return out;
}

/** The fill-ups as the intervals see them: split fills joined, partial fills folded into the next full one. */
export const foldFills = (list: readonly Timed[]): Timed[] => foldPartials(mergeSplitFills(list));

/** Dash trip miles → ground miles by the factor of the truck driven then, except a reading worked out on a map (already ground miles). */
export const groundMiles = (f: Fillup): number | null =>
  f.odometer === null ? null : f.odometer * (TRIP.link.groundTripMilesIds.includes(f.id) ? 1 : dashFactorAt(wallClock(f)));

/** The interval's trip miles (ground) and engine minutes: the later fill-up's readings plus its partial fill-ups' (when entered). */
function readings(b: Timed): { dash: number | null; ground: number | null; engine: number | null } {
  const dash = b.f.odometer;
  if (dash === null) return { dash: null, ground: null, engine: null };
  const parts = b.partials ?? [];
  const sum = (g: (f: Fillup) => number | null): number => parts.reduce((t, p) => t + (g(p) ?? 0), 0);
  const engine = b.f.engineMinutes ?? null;
  return {
    dash: dash + sum((p) => p.odometer),
    ground: groundMiles(b.f)! + sum(groundMiles),
    engine: engine === null ? null : engine + sum((p) => p.engineMinutes ?? null),
  };
}

/**
 * Intervals between the full fill-ups in time order; fill-ups with unreadable times are skipped. `swaps`: when another
 * truck was picked up (default: the app's mileage log). An interval across one ends in another truck's tank: its gallons
 * still count as fuel bought, but it has no MPG and is never used to measure or calibrate.
 */
export function fillupIntervals(fillups: readonly Fillup[], steps: readonly Step[], tz: ZoneOf, swaps: readonly number[] = truckSwapTimes()): FillupInterval[] {
  const L = TRIP.link;
  const list = foldFills(fillups.map((f) => ({ f, inst: fillupInstant(f, tz) })).filter((x): x is { f: Fillup; inst: NonNullable<typeof x.inst> } => x.inst !== null)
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
    const partials = b.partials ?? [];
    const gallons = b.f.gallons + partials.reduce((t, p) => t + p.gallons, 0);
    const rd = readings(b);
    const tripDash = rd.dash; // trip counter: dash miles since fill-up `a` (reset there)
    const milesOdometer = rd.ground;
    const milesGps = driveM / M_PER_MILE;
    const flags: IntervalFlag[] = [];
    if (tripDash !== null && tripDash <= 0) flags.push({ kind: 'trip-miles-bad', message: 'The trip miles at the later fill-up are 0: there are no miles to divide the gallons by.' });
    const odoOk = tripDash !== null && tripDash > 0 && milesOdometer !== null;
    // Trip miles are the fact (owner, 2026-12-12: the counter is reset at every fill-up, else no reading is entered), so
    // with them the coverage is the share of those miles the track holds, not the share of the time.
    const coverage = odoOk ? Math.min(1, milesGps / milesOdometer!) : timeCoverage;
    const gpsOk = timeCoverage >= L.minCoverage && milesGps > 0;
    const truckOf = (f: Fillup): TruckId | null => { const w = wallClock(f); return w === null ? null : truckAtWall(w); };
    const swapped = swaps.some((t) => t > fromTs && t <= toTs) || truckOf(a.f) !== truckOf(b.f);
    if (swapped) flags.push({ kind: 'truck-change', message: 'The truck was changed between these fill-ups: the gallons went into another truck’s tank, so there is no MPG for this stretch.' });
    const mpgSource = swapped ? null : odoOk ? 'odometer' : gpsOk ? 'gps' : null;
    const miles = mpgSource === 'odometer' ? milesOdometer : mpgSource === 'gps' ? milesGps : null;
    const mpg = miles !== null && gallons > 0 ? miles / gallons : null;
    if (mpgSource === null && !swapped) flags.push({ kind: 'no-miles', message: 'No trip miles entered and too little track to count miles.' });
    if (partials.length) {
      flags.push({ kind: 'includes-partial', message: `Includes a partial fill-up (${partials.map((p) => `${r1(p.gallons)} gal`).join(', ')}): its gallons are added to this one's, which filled the tank.` });
    }
    // the out-of-the-ordinary FILL-UP rules (OUT_OF_ORDINARY): what was entered stands, the record around it may not
    // a small fill-up with miles is confirmed by its MPG (a partial one reads too high: mpg-high); without miles nothing does
    if (!isPartial(b.f) && b.f.gallons < L.smallFillGal && mpg === null) {
      flags.push({ kind: 'small-fill', message: `Out of the ordinary: a small fill-up (${r1(b.f.gallons)} gal). If the tank was not filled up, mark it partial in the bot (“${r1(b.f.gallons)} partial”): its gallons then go to the next fill-up.` });
    }
    if (mpg !== null && mpg < L.mpgLow) flags.push({ kind: 'mpg-low', message: `Out of the ordinary: ${r1(mpg)} mpg, below ${L.mpgLow}. Was the earlier fill-up partial (not marked), or did the engine idle for a long time?` });
    if (mpg !== null && mpg > L.mpgHigh) flags.push({ kind: 'mpg-high', message: `Out of the ordinary: ${r1(mpg)} mpg, above what a truck gets (${L.mpgHigh}). A fill-up between them is probably not logged, or the earlier one was partial.` });
    // more track than trip miles: some of the driving used fuel from a fill-up that is not in the log
    if (odoOk && milesGps > milesOdometer! * (1 + L.odoGpsTolerance)) {
      flags.push({ kind: 'odo-gps-mismatch', message: `Out of the ordinary: the track has ${Math.round(milesGps)} mi, more than the ${Math.round(milesOdometer!)} trip miles (ground). A fill-up between them is probably not logged.` });
    }
    if (!a.inst.exact || !b.inst.exact) flags.push({ kind: 'time-approximate', message: 'A fill-up has only a date, so the track miles for this interval are approximate.' });
    if (coverage < L.minCoverage && !swapped) {
      flags.push({ kind: 'low-coverage', message: odoOk
        ? `The track has ${Math.round(milesGps)} of the ${Math.round(milesOdometer!)} trip miles (${Math.round(coverage * 100)} %): the measured MPG stands, but the miles without track cannot be split into highway, idle and the rest.`
        : `The track covers ${Math.round(coverage * 100)} % of this interval's time.` });
    }
    const bad = flags.some((f) => !INFO_FLAGS.has(f.kind));
    out.push({
      fromFillupId: a.f.id, toFillupId: b.f.id, fromTs, toTs, gallonsMeasured: gallons, milesOdometer, milesGps, coverage, mpg, mpgSource,
      engineMinutes: rd.engine, partialIds: partials.map((p) => p.id), flags,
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
