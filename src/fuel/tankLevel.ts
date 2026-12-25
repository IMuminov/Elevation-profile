// How much fuel is in the tanks now (Today → Fuel now; owner, 2026-12-17: "an estimate for now, improved day by day").
// The tanks are full at this truck's newest full fill-up (how much that is, src/fuel/tankModel.ts learns); since then the truck has burned the GPS miles driven ÷
// the MPG of the last tank (the miles and gallons of the fill-up before, the same figures as Weeks → Data → Fill-ups).
// Partial fill-ups since then add their gallons. Range = gallons left × that MPG; "until E" leaves out what the gauge
// hides below E (the model's `belowEGal`). Pure.
import { TANK } from '../config';
import { fillupInstant } from '../trip/fillupLink';
import { isPartial } from '../trip/intervals';
import type { FactSample } from '../work/dayFacts';
import { mpgSeries } from './fillupSeries';
import type { Fillup } from './fillups';
import { planningFuel } from './measuredMpg';
import { sameTruck, tankModels, type TankModel } from './tankModel';
import { truckSwapTimes } from '../loads/truckLog';

const M_PER_MI = 1609.344;

export interface TankLevel {
  /** How much the tanks hold, as learned so far. */
  tank: TankModel;
  /** When the tanks were last filled to the click. */
  fullAt: number;
  /** Gallons added by partial fill-ups since. */
  partialGal: number;
  /** GPS miles since the full fill-up, null when the recording does not reach past it. */
  milesSince: number | null;
  /** The end of the recording those miles come from (null: none after the fill-up). */
  recordedTo: number | null;
  mpg: number;
  /** 'last': the last tank's own MPG; 'recent': the newest tanks together (the last one looked out of the ordinary);
   *  'assumed': no tank measured yet. */
  mpgSource: 'last' | 'recent' | 'assumed';
  /** Everything below is null while the miles since the fill-up are not known. */
  burnedGal: number | null;
  leftGal: number | null;
  /** Miles until the tanks are empty, and until the gauge reads E. */
  rangeMi: number | null;
  toEMi: number | null;
}

/** The newest full fill-up's moment (on its own zone's clock) and the fill-ups after it. */
function lastFull(fillups: readonly Fillup[]): { at: number; after: Fillup[] } | null {
  const timed = fillups.map((f) => ({ f, ts: fillupInstant(f, null)?.ts ?? null })).filter((x): x is { f: Fillup; ts: number } => x.ts !== null).sort((a, b) => a.ts - b.ts);
  const full = timed.filter((x) => !isPartial(x.f)).at(-1);
  return full ? { at: full.ts, after: timed.filter((x) => x.ts > full.ts).map((x) => x.f) } : null;
}

/** Metres driven in the samples after `from` (a sample cut by it counts in proportion to its time), and the last one's end. */
function drivenSince(samples: readonly FactSample[], from: number): { m: number; to: number } | null {
  let m = 0, to: number | null = null;
  for (const s of samples) {
    if (s.t1 <= from) continue;
    const span = s.t1 - s.t0;
    m += s.t0 >= from || span <= 0 ? s.m : (s.m * (s.t1 - from)) / span;
    to = Math.max(to ?? s.t1, s.t1);
  }
  return to === null ? null : { m, to };
}

/** The tank now; null before this truck's first full fill-up. `samples`: the recorded minute samples (null: none on this
 *  device). `swaps`: when another truck was picked up (default: the app's mileage log). */
export function tankLevel(fillups: readonly Fillup[], samples: readonly FactSample[] | null, now: number, swaps: readonly number[] = truckSwapTimes()): TankLevel | null {
  const mine = sameTruck(fillups, now, swaps);
  const full = lastFull(mine);
  if (!full) return null;
  const tank = tankModels(fillups, swaps)(now);
  const partialGal = full.after.filter(isPartial).reduce((t, f) => t + f.gallons, 0);

  const series = mpgSeries(mine);
  const last = series.at(-1);
  const recent = planningFuel(mine);
  const mpg = last && last.unusual === null ? last.mpg : recent.mpg;
  const mpgSource = last && last.unusual === null ? 'last' : recent.source === 'measured' ? 'recent' : 'assumed';

  const d = samples ? drivenSince(samples, full.at) : null;
  const fresh = now - full.at < TANK.freshMs;
  const milesSince = d ? d.m / M_PER_MI : fresh ? 0 : null;
  if (milesSince === null || !(mpg > 0)) {
    return { tank, fullAt: full.at, partialGal, milesSince: null, recordedTo: null, mpg, mpgSource, burnedGal: null, leftGal: null, rangeMi: null, toEMi: null };
  }
  const burnedGal = milesSince / mpg;
  const leftGal = Math.min(tank.fullGal, Math.max(0, tank.fullGal - burnedGal + partialGal));
  return {
    tank, fullAt: full.at, partialGal, milesSince, recordedTo: d?.to ?? null, mpg, mpgSource, burnedGal, leftGal,
    rangeMi: leftGal * mpg, toEMi: Math.max(0, leftGal - tank.belowEGal) * mpg,
  };
}

export interface TankText {
  value: string; valueSub: string; subtitle: string;
  /** The "At the end of this route" row, when a route is on the map (`arrivalAt`). */
  arrival?: ArrivalText;
}
export interface ArrivalText { value: string; subtitle: string; level: 'ok' | 'warn' | 'bad' }

/**
 * The fuel left at the end of the route on the map: the tank now less the route forecast's gallons for the miles ahead
 * (the truck model: the load's weight, the hills, the cruising speed, idle; calibrated when the calibration is on).
 * Null when either is not known. `aheadMi`: the miles still to drive (the whole route before the drive is followed).
 */
export function arrivalAt(t: TankLevel, routeGal: number | null, aheadMi: number): ArrivalText | null {
  if (t.leftGal === null || routeGal === null || !Number.isFinite(routeGal) || routeGal < 0) return null;
  const left = t.leftGal - routeGal;
  const ahead = `Route forecast: ${n0(routeGal)} gal for the ${n0(aheadMi)} mi ahead`;
  if (left < 0) return { value: `${n0(-left)} gal short`, subtitle: `Not enough to finish: fill up on the way · ${ahead}`, level: 'bad' };
  if (left < t.tank.belowEGal) return { value: `≈ ${n0(left)} gal`, subtitle: `The gauge reads E before you arrive · ${ahead}`, level: 'warn' };
  return { value: `≈ ${n0(left)} gal`, subtitle: ahead, level: 'ok' };
}

const n0 = (x: number): string => Math.round(x).toLocaleString('en-US');
const clock = (ts: number): string => new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const MPG_WORD: Record<TankLevel['mpgSource'], string> = { last: 'the last tank', recent: 'recent tanks', assumed: 'assumed' };

/** The Fuel now row: "≈ 150 gal" over "≈ 1,050 mi", and what it stands on. */
export function tankText(t: TankLevel, now: number): TankText {
  if (t.leftGal === null || t.rangeMi === null || t.toEMi === null || t.milesSince === null) {
    return { value: '—', valueSub: '', subtitle: 'Not known yet: no driving recorded since the last full fill-up' };
  }
  const stale = t.recordedTo !== null && now - t.recordedTo > TANK.staleMs ? ` · driving recorded to ${clock(t.recordedTo)}` : '';
  return {
    value: `≈ ${n0(t.leftGal)} gal`,
    valueSub: `≈ ${n0(t.rangeMi)} mi`,
    subtitle: `Gauge reads E in ≈ ${n0(t.toEMi)} mi · ${n0(t.milesSince)} mi since the fill-up at ${t.mpg.toFixed(1)} mpg (${MPG_WORD[t.mpgSource]})${stale}`,
  };
}
