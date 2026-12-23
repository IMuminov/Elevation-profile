// The weeks of the work model (docs/WEEKS_TRIPS_PLAN.md §3.3, §4.7, §4.8): each week's trips, its gap pieces, its fuel,
// its money by the paycheck and by the work, its rates and how they compare with the weeks before. Pure.
import { WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import { tankModels } from '../fuel/tankModel';
import { wallToEpoch } from '../loads/time';
import { daysCounted, weekMoney, type LedgerInputs, type WeekFacts } from '../money/ledger';
import { betweenPerLoadedMile } from './betweenMoney';
import { addDays } from './clock';
import type { ClosedInterval } from './intervals';
import { compareOf, weekRates } from './rates';
import { lacking } from './tripMoney';
import type { Gap, GapPiece, Trip, Week } from './types';
import { betweenFuel, openStretchNote, weekFuel } from './weekFuel';
import type { GpsOf } from './miles';
import { weekDashMiles, weekGpsMiles } from './weekMiles';

const H = 3_600_000;

export interface WeeksInput {
  trips: readonly Trip[]; gaps: readonly Gap[]; fillups: readonly Fillup[]; closed: readonly ClosedInterval[];
  /** When another truck was picked up (ms): each truck's tank is its own. */ swaps?: readonly number[];
  /** The ledger's inputs without `work` (added here). */ ledger: LedgerInputs;
  settledWeeks: ReadonlySet<string>;
  thisWeek: string; today: string; now: number;
  /** The track over a span (the week's GPS miles); none: no recording. */ gpsOf?: GpsOf | null;
}

/** A week's facts for the ledger, read back off a built week (the same figures `buildWeeks` gave it). */
export const weekFactsOf = (w: Week): WeekFacts => factsOf(w.trips, w.between.pieces, w.fuel, { fuelUsd: w.between.fuelUsd });

/** A week's facts for the ledger: bought fuel, between-loads fuel, miles, pending fuel dollars. */
function factsOf(trips: readonly Trip[], pieces: readonly GapPiece[], fuel: Week['fuel'], between: { fuelUsd: number | null }): WeekFacts {
  return {
    boughtUsd: fuel.boughtUsd, betweenFuelUsd: pieces.length ? between.fuelUsd : 0,
    loadedMiles: trips.reduce((s, t) => s + (t.miles.loaded?.v ?? 0), 0),
    emptyMiles: pieces.every((p) => p.emptyMiles !== null) ? pieces.reduce((s, p) => s + p.emptyMiles!.v, 0) : null,
    pendingUsd: trips.reduce((s, t) => s + t.fuel.pendingUsd, 0) + pieces.reduce((s, p) => s + p.fuel.pendingUsd, 0),
  };
}

/** Weeks newest first (the current week is always there). */
export function buildWeeks(w: WeeksInput): Week[] {
  const { trips, gaps, now, thisWeek, today } = w;
  // the current week and every week the carrier settled are always there, even with no trip in them
  const keys = new Set<string>([thisWeek, ...w.settledWeeks]);
  for (const t of trips) if (t.weekKey) keys.add(t.weekKey);
  for (const g of gaps) for (const p of g.pieces) keys.add(p.weekKey);
  const pendingGal = trips.filter((t) => t.status !== 'booked').reduce((s, t) => s + t.fuel.pendingGal, 0) + gaps.flatMap((g) => g.pieces).reduce((s, p) => s + p.fuel.pendingGal, 0);
  const tankOf = tankModels(w.fillups, w.swaps ?? []);
  const openNote = openStretchNote(pendingGal, tankOf(now));

  const parts = [...keys].sort().reverse().map((key) => {
    const members = trips.filter((t) => t.weekKey === key);
    const pieces = gaps.flatMap((g) => g.pieces.filter((p) => p.weekKey === key));
    const fuel = weekFuel(key, members, pieces, w.fillups, w.closed, tankOf);
    if (key === thisWeek && openNote) fuel.notes.push(openNote);
    const bf = betweenFuel(pieces);
    return { key, members, pieces, fuel, bf, facts: factsOf(members, pieces, fuel, { fuelUsd: bf.fuelUsd }) };
  });
  const facts = new Map(parts.map((p) => [p.key, p.facts]));
  const byLoad = new Map(trips.map((t) => [t.load.id, t]));
  const ledger: LedgerInputs = {
    ...w.ledger,
    work: {
      week: (k) => facts.get(k) ?? null,
      trip: (id) => { const t = byLoad.get(id); return t ? { money: t.money, label: lacking(t) ?? t.load.loadNo ?? t.id } : null; },
    },
  };

  const weeks = parts.map(({ key, members, pieces, fuel, bf, facts: f }): Week => {
    const money = weekMoney(key, members.map((t) => t.load), ledger, today);
    const startTs = wallToEpoch(key, 0, WORK.weekZone), endTs = wallToEpoch(addDays(key, 7), 0, WORK.weekZone);
    const onLoadsMs = members.reduce((s, t) => s + (t.startTs === null ? 0 : Math.max(0, Math.min(t.endTs ?? now, now, endTs) - Math.max(t.startTs, startTs))), 0);
    const total = f.emptyMiles === null ? null : f.loadedMiles + f.emptyMiles;
    const current = key === thisWeek;
    return {
      key, status: key > thisWeek ? 'future' : current ? 'current' : w.settledWeeks.has(key) ? 'settled' : 'closed',
      trips: members,
      between: {
        pieces, emptyMiles: f.emptyMiles, hours: pieces.reduce((s, p) => s + (p.endTs - p.startTs), 0) / H, ...bf,
        truckUsd: money.between?.truckUsd ?? null, fixedUsd: money.between?.fixedUsd ?? null, costUsd: money.betweenUsd,
        perLoadedMile: betweenPerLoadedMile(money.betweenUsd, f.loadedMiles),
      },
      money, work: money.work,
      miles: {
        loaded: f.loadedMiles, empty: f.emptyMiles, total, gps: weekGpsMiles(members, pieces, w.gpsOf ?? null), dash: weekDashMiles(key, w.fillups),
        // the carrier's own figure only: an unsettled week's truck miles are the loads' miles again (Part 13 audit)
        carrier: w.settledWeeks.has(key) ? money.truckMiles : null,
      },
      fuel, hours: null,
      rates: weekRates({
        netUsd: money.netUsd, grossUsd: money.grossUsd, loadedMiles: f.loadedMiles, emptyMiles: f.emptyMiles, hoursOnLoads: onLoadsMs / H,
        soFar: current ? { hours: Math.max(0, now - startTs) / H, days: daysCounted(key, today) } : null,
      }),
      compare: null,
    };
  });
  // each week against the whole weeks before it (closed or settled), newest first
  weeks.forEach((wk, i) => { wk.compare = compareOf(weeks.slice(i + 1).filter((x) => x.status === 'closed' || x.status === 'settled')); });
  return weeks;
}
