// A week's fuel (docs/WEEKS_TRIPS_PLAN.md §3.3, §4.4): the fuel bought in it (by `fillupDay`), the fuel burned on its
// trips and between loads, the measured MPG of the intervals that end in it, the tank delta, and the two tank warnings.
// Pure.
import type { Fillup } from '../fuel/fillups';
import { tankModels, type TankModel } from '../fuel/tankModel';
import { fillupDay } from '../money/settled';
import { mondayOfDate } from './clock';
import type { ClosedInterval } from './intervals';
import type { FuelShare, GapPiece, QualityNote, Trip, Week } from './types';

const r0 = (n: number): string => Math.round(n).toLocaleString('en-US');
/** The week a fill-up is in: its own day's Monday. */
export const fillupWeek = (f: Fillup): string => mondayOfDate(fillupDay(f));

/** Σ of a figure; null when any of `xs` lacks it, or when there is nothing to add (I6). */
function sum(xs: readonly FuelShare[], get: (f: FuelShare) => number | null): number | null {
  if (!xs.length) return null;
  let t = 0;
  for (const x of xs) { const v = get(x); if (v === null) return null; t += v; }
  return t;
}
/** Σ of the known values; null when none is known. */
function sumKnown(xs: readonly FuelShare[], get: (f: FuelShare) => number | null): number | null {
  const v = xs.map(get).filter((n): n is number => n !== null);
  return v.length ? v.reduce((t, n) => t + n, 0) : null;
}

/** Fuel burned between loads in a week: Σ over its gap pieces. */
export function betweenFuel(pieces: readonly GapPiece[]): { fuelGal: number | null; fuelUsd: number | null; idleS: number | null } {
  const f = pieces.map((p) => p.fuel);
  return { fuelGal: sum(f, (x) => x.gal), fuelUsd: sum(f, (x) => x.usd), idleS: sumKnown(f, (x) => x.idleS) };
}

/** A fill-up above the most its truck's tank can hold (as learned from the fill-ups): "check the gallons". */
export function fillupNote(f: Fillup, tank: TankModel): QualityNote | null {
  if (!(f.gallons > tank.maxFillGal)) return null;
  return { level: 'warn', text: `A fill-up of ${r0(f.gallons)} gal on ${fillupDay(f)} is more than the tank holds (≈ ${r0(tank.fullGal)} gal)`, fix: 'Check the gallons in the bot' };
}

/** The open stretch's estimate above the tank: "a fill-up is probably missing". */
export function openStretchNote(pendingGal: number, tank: TankModel): QualityNote | null {
  if (!(pendingGal > tank.fullGal)) return null;
  return { level: 'warn', text: `About ${r0(pendingGal)} gal burned since the last full fill-up, more than the tank holds (≈ ${r0(tank.fullGal)} gal)`, fix: 'A fill-up is probably missing: add it on Today → Fill up' };
}

/**
 * The fuel of week `key`. `trips` are its member trips (a booked trip has burned nothing yet and is left out), `pieces`
 * its gap pieces, `fillups` all of them, `closed` every closed interval (the MPG is of those whose later fill-up is in it).
 * `tankOf`: the tank of the truck each fill-up went into.
 */
export function weekFuel(key: string, trips: readonly Trip[], pieces: readonly GapPiece[], fillups: readonly Fillup[], closed: readonly ClosedInterval[], tankOf = tankModels(fillups, [])): Week['fuel'] {
  const bought = fillups.filter((f) => fillupWeek(f) === key);
  const boughtUsd = bought.reduce((s, f) => s + f.totalUsd, 0);
  const shares = [...trips.filter((t) => t.status !== 'booked').map((t) => t.fuel), ...pieces.map((p) => p.fuel)];
  const burnedGal = sum(shares, (x) => x.gal), burnedUsd = sum(shares, (x) => x.usd);
  const byId = new Map(fillups.map((f) => [f.id, f]));
  const ending = closed.filter((k) => { const f = byId.get(k.src.toFillupId); return f !== undefined && fillupWeek(f) === key && k.src.milesOdometer !== null; });
  const mi = ending.reduce((s, k) => s + k.src.milesOdometer!, 0), gal = ending.reduce((s, k) => s + k.gal, 0);
  const idleS = sumKnown(shares, (x) => x.idleS);
  return {
    boughtGal: bought.reduce((s, f) => s + f.gallons, 0), boughtUsd, fillupIds: bought.map((f) => f.id),
    burnedGal, burnedUsd,
    mpg: mi > 0 && gal > 0 ? { v: mi / gal, src: 'fillups', est: false } : null,
    idleS, idleGal: sumKnown(shares, (x) => x.idleGal), idleUsd: sumKnown(shares, (x) => x.idleUsd),
    tankDeltaUsd: burnedUsd === null ? null : boughtUsd - burnedUsd,
    notes: bought.map((f) => fillupNote(f, tankOf(f))).filter((n): n is QualityNote => n !== null),
  };
}
