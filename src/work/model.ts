// The work model (docs/WEEKS_TRIPS_PLAN.md §3–§4): moments → trip order → phases → gaps → miles → fuel → money →
// weeks, one pure function of everything the app knows. Missing figures are null, never 0 (I6).
import { TRIP, WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import type { FuelRecord } from '../loads/fuelRecord';
import { planningFuel } from '../fuel/measuredMpg';
import { applySettledLoads, settledLookup } from '../money/settled';
import { defaultCosts, type CostSettings } from '../money/costs';
import { ledgerInputs } from '../money/ledger';
import type { Settlement } from '../money/settlement';
import type { Stop } from '../trip/types';
import { TRUCK } from '../truck/config';
import { anchorsOf, momentTimes } from './anchors';
import { dateIn, mondayOfDate } from './clock';
import { allocate, type FuelPlan, type FuelSpan, type IntervalAlloc } from './fuelAlloc';
import { fuelTimeline, type ClosedInterval } from './intervals';
import { gapsOf, noFuel, type TripSpan } from './gaps';
import { crossCheck, emptyMiles, loadedMiles, splitMiles, type GpsOf } from './miles';
import { orderLoads } from './order';
import { phasesOf, spanOf, statusOf } from './phases';
import { statementLine } from './statement';
import { fuelPlanOf, tripMoney } from './tripMoney';
import type { Anchors, Gap, QualityNote, Trip, TripEdit, TripFuel, TripMoney, WorkModel } from './types';
import { buildWeeks } from './weekTotals';
import { weekOf } from './weekOf';
import { weightOf } from './weight';

export interface WorkInput {
  loads: readonly Load[];
  /** The fill-ups: the fuel bought in a week, and the fuel of every trip and gap (§4.4). */ fillups: readonly Fillup[];
  /** Planning MPG, idle rate and running speed; default: `planningFuel` of the fill-ups, the truck's idle prior, the assumed run speed. */
  fuelPlan?: FuelPlan;
  /** Newest first, as the bot returns them. */ settlements: readonly Settlement[];
  /** The costs the owner types; null: none typed. */ costs: CostSettings | null;
  /** The saved fuel estimates by load id (priced): the planned route's loaded miles, a booked trip's fuel plan. */ estimates: Readonly<Record<string, FuelRecord | null | undefined>>;
  /** Hand corrections by load id. */ edits: Readonly<Record<string, TripEdit | null | undefined>>;
  /** Day facts (Part 7); empty for now. Until then `stops` and `gps` stand in for what they will give. */ facts: readonly unknown[];
  /** Trip enrichment (Part 9); empty for now. */ enrich: Readonly<Record<string, unknown>>;
  /** The Trip Logger's stops (matched to loads by `loadId`). */ stops?: readonly Stop[];
  /** The track over a span; none: no GPS figure anywhere. */ gps?: GpsOf | null;
  now: number;
}

const noMoney = (load: Load): TripMoney => ({
  grossUsd: null, cutUsd: null, fuelUsd: null, tollsUsd: 0, earnedUsd: null, truckUsd: null, fixedUsd: null, netUsd: null,
  settlementId: load.settlementId ?? null,
  rates: { grossPerLoadedMile: null, earnedPerLoadedMile: null, netPerLoadedMile: null, netPerHour: null, netPerDrivingHour: null },
});
const noTripFuel = (): TripFuel => ({ ...noFuel(), mpg: null, fillupIds: [], parts: null });
const inSpan = (s: Stop, from: number, to: number): boolean => s.startTs >= from && s.startTs < to;
const H = 3_600_000;

function momentNotes(a: Anchors): QualityNote[] {
  const notes: QualityNote[] = [];
  if (a.outOfOrder) notes.push({ level: 'warn', text: 'Times out of order', fix: 'Correct the pickup and delivery times on the trip' });
  if (a.overlap) notes.push({ level: 'warn', text: 'Times overlap the trip before', fix: 'Correct the pickup and delivery times on the trip' });
  const from = (m: Anchors['pickup']['arrive']): string | null => (m?.src === 'board' ? 'the appointment' : m?.src === 'statement' ? 'the statement' : null);
  const start = from(a.pickup.arrive), end = from(a.delivery.depart);
  if (start) notes.push({ level: 'info', text: `Arrived at the shipper: from ${start}` });
  if (end) notes.push({ level: 'info', text: `Left the receiver: from ${end}`, fix: 'Tap Delivered in the bot next time' });
  return notes;
}

/** The whole model. Trips in trip order; weeks newest first (the current week is always there). */
export function buildWork(input: WorkInput): WorkModel {
  const { now, settlements } = input;
  const stops = input.stops ?? [];
  const gpsOf = input.gps ?? null;
  const loads = applySettledLoads(input.loads, settlements);
  const anchors = new Map(loads.map((l) => [l.id, anchorsOf(l, stops, input.edits[l.id], { statementDate: statementLine(settlements, l.loadNo)?.line.pickupDate ?? null })]));
  const ordered = orderLoads(loads, anchors);

  const trips: Trip[] = ordered.dated.map(({ load, anchors: a, order }) => {
    const span = spanOf(a, now)!;
    const phases = phasesOf(a, now);
    const loadedPhase = phases[1]!;
    const loadedEnd = Math.min(loadedPhase.endTs ?? now, now);
    const gps = gpsOf && loadedPhase.startTs < loadedEnd ? gpsOf(loadedPhase.startTs, loadedEnd) : null;
    const miles = loadedMiles(load, input.estimates[load.id]?.loadedMiles, gps);
    const weight = weightOf(load);
    const week = weekOf(load, span.startTs);
    const notes = momentNotes(a);
    const check = crossCheck(miles.loaded, gps);
    if (check) notes.push(check);
    if (weight.cargoLb.src === 'assumed') notes.push({ level: 'info', text: 'Weight assumed', fix: 'Tap ⚖️ Weight in the bot' });
    return {
      id: load.id, load, order, weekKey: week?.key ?? null, weekSrc: week?.src ?? null, status: statusOf(a, now),
      pickup: a.pickup, delivery: a.delivery, startTs: span.startTs, endTs: span.endTs,
      phases, stops: stops.filter((s) => inSpan(s, span.startTs, span.endTs ?? now)),
      miles, weight, fuel: noTripFuel(), money: noMoney(load), terrain: null, weather: null, driving: null, before: null, notes,
    };
  });

  const spans: TripSpan[] = ordered.dated.map((o) => { const t = momentTimes(o.anchors)!; return { id: o.load.id, startTs: t[0], endTs: t[3] }; });
  const byId = new Map(trips.map((t) => [t.id, t]));
  const gaps: Gap[] = gapsOf(spans, now, WORK.weekZone).map((g) => {
    const next = g.toTripId ? byId.get(g.toTripId)!.load : null;
    const end = g.endTs ?? now;
    const gps = gpsOf && g.startTs < end ? gpsOf(g.startTs, end) : null;
    // a gap of no length (overlapping trips) is empty (§3.2)
    const miles = end > g.startTs ? emptyMiles(next, next ? statementLine(settlements, next.loadNo)?.line.emptyMiles : null, gps) : null;
    const split = splitMiles(miles, g.pieces, gpsOf);
    return { ...g, emptyMiles: miles, stops: stops.filter((s) => inSpan(s, g.startTs, end)), pieces: g.pieces.map((p, i) => ({ ...p, emptyMiles: split[i]! })) };
  });
  for (const g of gaps) {
    const t = g.toTripId ? byId.get(g.toTripId) : undefined;
    if (t && g.endTs !== null) t.before = { emptyMiles: g.emptyMiles, hours: (g.endTs - g.startTs) / H };
  }

  const fuel = fuelOf(input, trips, gaps, ordered.dated.map((o) => momentTimes(o.anchors)!));
  const today = dateIn(now, WORK.weekZone);
  // money (§4.6): each trip on the ledger's rules, its fuel from the allocation above
  const ledger = ledgerInputs((id) => byId.get(id)?.fuel ?? null, input.costs ?? defaultCosts(), settledLookup(settlements, loads));
  for (const t of trips) t.money = tripMoney(t, { ledger, now });
  const weeks = buildWeeks({
    trips, gaps, fillups: input.fillups, closed: fuel.closed, ledger, now, today, thisWeek: mondayOfDate(today),
    settledWeeks: new Set(settlements.map((s) => mondayOfDate(s.periodStart))),
  });
  const live = trips.filter((t) => t.status !== 'booked' && t.status !== 'closed');
  return {
    trips, gaps, weeks, undated: ordered.undated, intervals: fuel.intervals, current: live[live.length - 1] ?? null,
    openGap: gaps.find((g) => g.endTs === null) ?? null, today,
  };
}

/** §4.4: the fuel of every trip and gap piece, set in place. Returns the closed intervals and their shares. */
function fuelOf(input: WorkInput, trips: readonly Trip[], gaps: readonly Gap[], moments: readonly [number, number, number, number][]): { closed: ClosedInterval[]; intervals: IntervalAlloc[] } {
  const { now } = input;
  const plan: FuelPlan = input.fuelPlan ?? { mpg: planningFuel(input.fillups).mpg, idleGalPerH: TRUCK.priors.idleFuelGalPerH, runMph: TRIP.engineHours.fallbackRunMph };
  const timeline = fuelTimeline(input.fillups, WORK.weekZone);
  const pieceId = (p: Gap['pieces'][number]): string => `${p.gapId}@${p.startTs}`;
  const spans: FuelSpan[] = [];
  trips.forEach((t, i) => {
    if (t.startTs === null || t.startTs >= now) return;
    const m = moments[i]!;
    spans.push({ id: t.id, startTs: t.startTs, endTs: Math.min(t.endTs ?? now, now), miles: t.miles.loaded?.v ?? null, milesFromTs: m[1], milesToTs: m[2] });
  });
  for (const p of gaps.flatMap((g) => g.pieces)) spans.push({ id: pieceId(p), startTs: p.startTs, endTs: p.endTs, miles: p.emptyMiles?.v ?? null, milesFromTs: p.startTs, milesToTs: p.endTs });
  const all = allocate(timeline, spans, plan, undefined, input.gps ?? null);
  const res = all.spans;
  for (const t of trips) {
    const r = res.get(t.id);
    if (!r) {
      // a booked trip has burned nothing: its fuel is the plan, the saved estimate (pending)
      const plan = t.status === 'booked' ? fuelPlanOf(input.estimates[t.id]) : null;
      if (plan) t.fuel = { ...plan, mpg: null, fillupIds: [], parts: null };
      continue;
    }
    const loaded = t.miles.loaded?.v ?? null;
    t.fuel = { ...r.fuel, mpg: loaded !== null && r.fuel.gal !== null && r.fuel.gal > 0 && t.status === 'closed' ? loaded / r.fuel.gal : null, fillupIds: r.fillupIds, parts: null };
  }
  for (const p of gaps.flatMap((g) => g.pieces)) p.fuel = res.get(pieceId(p))!.fuel;
  return { closed: timeline.closed, intervals: all.intervals };
}
