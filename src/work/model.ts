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
import { truckAt } from '../truck/trucks';
import { anchorsOf, momentTimes } from './anchors';
import { seenAtPins, type Seen } from './atPin';
import { dateIn, mondayOfDate } from './clock';
import { allocate, milesTier, type FuelPlan, type FuelSpan, type IntervalAlloc, type Tier } from './fuelAlloc';
import { enrichKey, modelTier, recordFor, type EnrichRecord } from './enrich';
import { routeTerrain, scaledParts } from './enrichApply';
import type { TerrainProfile } from './terrainOf';
import type { Span } from './offTruck';
import { fuelTimeline, type ClosedInterval } from './intervals';
import { gapsOf, noFuel, type TripSpan } from './gaps';
import type { DayFacts } from './dayFacts';
import { crossCheck, emptyMiles, loadedMiles, splitMiles, type GpsOf } from './miles';
import { orderLoads } from './order';
import { holdLate } from './held';
import { phasesOf, spanOf, statusOf } from './phases';
import { statementLine } from './statement';
import { trackOf, type Track } from './trackTrip';
import type { LoadPlaces } from '../trip/link';
import { fuelPlanOf, tripMoney } from './tripMoney';
import type { Anchors, Gap, Num, Phase, QualityNote, Trip, TripEdit, TripFuel, TripMoney, WorkModel } from './types';
import { buildWeeks } from './weekTotals';
import { weekOf } from './weekOf';
import { weekHours } from './weekHours';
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
  /** The moments seen at the pins as the bot keeps them (used where this device has no recording of them). */ seen?: Readonly<Record<string, TripEdit | null | undefined>>;
  /** The day facts of the recorded days (Part 7): stops, miles, time and idle of every trip and gap. */ facts: readonly DayFacts[];
  /** The loads' geocoded pickup and delivery places, for matching the recorded stops to loads (made in the pipeline). */ places?: readonly LoadPlaces[];
  /** Trip enrichment (Part 9) by `enrichKey`: the model's gallons per slice, parts, terrain, weather. */ enrich: Readonly<Record<string, EnrichRecord>>;
  /** Stops given directly (tests); default: the facts' stops, linked to loads by `places`. */ stops?: readonly Stop[];
  /** The track over a span given directly (tests); default: the facts'. None of either: no GPS figure anywhere. */ gps?: GpsOf | null;
  /** The mileage log's truck changes (ms) and times not in the truck; none: one truck, always in it. */
  truck?: { swaps: readonly number[]; offTruck: readonly Span[] };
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
  if (a.overlap) notes.push({ level: 'warn', text: 'Times overlap another trip', fix: 'Correct the pickup and delivery times on the trip' });
  const from = (m: Anchors['pickup']['arrive']): string | null => (m?.src === 'board' ? 'the appointment' : m?.src === 'statement' ? 'the statement' : null);
  const start = from(a.pickup.arrive), end = from(a.delivery.depart);
  if (start) notes.push({ level: 'info', text: `Arrived at the shipper: from ${start}` });
  if (a.held) notes.push({ level: 'info', text: 'Past the delivery appointment and not delivered yet: still on the road', fix: 'Tap Delivered when the load is off' });
  else if (end) notes.push({ level: 'info', text: `Left the receiver: from ${end}`, fix: 'Tap Delivered next time' });
  return notes;
}

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (d: string): string => SHORT.format(new Date(`${d}T12:00:00Z`));
const MILES_FROM: Record<string, string> = { board: 'the load board’s', route: 'the truck route’s', statement: 'the statement’s' };

/** "No recording on Dec 4: these miles are the load board's", when the track covers too little of the loaded phase. */
function recordingNote(track: Track, fromTs: number, toTs: number, used: Num | null): QualityNote | null {
  const g = track.gps(fromTs, toTs);
  // no track at all in it: the Trip screen says "no recording in the app for this trip"
  if (!g || g.coverage >= WORK.miles.minCoverage) return null;
  const missing = track.missingDates(fromTs, toTs);
  const where = missing.length ? `No recording on ${missing.map(shortDate).join(', ')}` : `The recording covers ${Math.round(g.coverage * 100)} % of the drive`;
  const miles = used ? `these miles are ${MILES_FROM[used.src] ?? 'from elsewhere'}` : 'the miles are not known';
  return { level: 'info', text: `${where}: ${miles}`, fix: 'Keep the Trip Logger phone on power and running' };
}

/** The whole model. Trips in trip order; weeks newest first (the current week is always there). */
export function buildWork(input: WorkInput): WorkModel {
  const { now, settlements } = input;
  const track = input.facts.length ? trackOf({ facts: input.facts, places: input.places ?? [], fillups: input.fillups, offTruck: input.truck?.offTruck ?? [] }) : null;
  const stops = input.stops ?? track?.stops ?? [];
  const gpsOf = input.gps ?? track?.gps ?? null;
  const timeOf = (p: { startTs: number; endTs: number | null }): Phase['time'] | null => {
    const end = Math.min(p.endTs ?? now, now);
    return track && p.startTs < now ? track.time(p.startTs, end) : null;
  };
  const loads = applySettledLoads(input.loads, settlements);
  // the trip's times: the owner's own (hand correction, Picked up / Delivered), then what the Trip Logger saw at the load's
  // exact pins, then the load's appointments. The pins are looked at in the order the trips run without the recording.
  const statementDate = (l: Load): string | null => statementLine(settlements, l.loadNo)?.line.pickupDate ?? null;
  const plain = orderLoads(loads, new Map(loads.map((l) => [l.id, anchorsOf(l, input.edits[l.id], { statementDate: statementDate(l) })])));
  const seen = track ? seenAtPins(plain.dated.map((o) => o.load), track.samples, now) : new Map<string, Seen>();
  const seenOf = (id: string): TripEdit | null => seen.get(id)?.moments ?? input.seen?.[id] ?? null;
  // past its appointment with nothing saying it was delivered, a load stays on the road (held.ts): its timeline runs on,
  // while the trip still shows the appointment as its delivery time (`asGiven`)
  const asGiven = new Map(loads.map((l) => [l.id, anchorsOf(l, input.edits[l.id], { statementDate: statementDate(l), seen: seenOf(l.id) })]));
  const anchors = holdLate(asGiven, now);
  const ordered = orderLoads(loads, anchors);

  const trips: Trip[] = ordered.dated.map(({ load, anchors: a, order }) => {
    const span = spanOf(a, now)!;
    const phases = phasesOf(a, now).map((p) => ({ ...p, time: timeOf(p) ?? p.time }));
    const loadedPhase = phases[1]!;
    const loadedEnd = Math.min(loadedPhase.endTs ?? now, now);
    const gps = gpsOf && loadedPhase.startTs < loadedEnd ? gpsOf(loadedPhase.startTs, loadedEnd) : null;
    const miles = loadedMiles(load, input.estimates[load.id]?.loadedMiles, gps);
    const weight = weightOf(load);
    const week = weekOf(load, span.startTs);
    const notes = momentNotes(a);
    if (seen.get(load.id)?.sharedStart && a.pickup.arrive?.src === 'gps') notes.push({ level: 'info', text: 'Picked up where the last load was dropped: the switch time is estimated', fix: 'Correct the pickup and delivery times on the trip' });
    // the GPS is checked against the load's miles only once the drive is over: half a trip is not a wrong trip
    const check = loadedPhase.endTs === null ? null : crossCheck(miles.loaded, gps, miles.loaded?.src === 'route' ? 'the truck route’s' : "the load's");
    if (check) notes.push(check);
    const gapNote = track && loadedPhase.startTs < loadedEnd ? recordingNote(track, loadedPhase.startTs, loadedEnd, miles.loaded) : null;
    if (gapNote) notes.push(gapNote);
    if (weight.cargoLb.src === 'assumed') notes.push({ level: 'info', text: 'Weight assumed', fix: 'Tap ⚖️ Weight in the bot' });
    return {
      id: load.id, load, order, weekKey: week?.key ?? null, weekSrc: week?.src ?? null, status: statusOf(a, now),
      pickup: a.pickup, delivery: a.held ? asGiven.get(load.id)?.delivery ?? a.delivery : a.delivery, startTs: span.startTs, endTs: span.endTs,
      phases, stops: stops.filter((s) => inSpan(s, span.startTs, span.endTs ?? now)),
      miles, weight, fuel: noTripFuel(), money: noMoney(load), terrain: routeTerrain(input.estimates[load.id]), weather: null,
      driving: track && loadedPhase.startTs < loadedEnd ? track.driving(loadedPhase.startTs, loadedEnd) : null, before: null, notes,
    };
  });

  const spans: TripSpan[] = ordered.dated.map((o) => { const t = momentTimes(o.anchors)!; return { id: o.load.id, startTs: t[0], endTs: t[3] }; });
  const byId = new Map(trips.map((t) => [t.id, t]));
  const gaps: Gap[] = gapsOf(spans, now, WORK.weekZone).map((g) => {
    const next = g.toTripId ? byId.get(g.toTripId)!.load : null;
    const end = g.endTs ?? now;
    const gps = gpsOf && g.startTs < end ? gpsOf(g.startTs, end) : null;
    // a gap of no length (overlapping trips) is empty (§3.2)
    const miles = end > g.startTs ? emptyMiles(next, gps) : null;
    const split = splitMiles(miles, g.pieces, gpsOf);
    return { ...g, emptyMiles: miles, stops: stops.filter((s) => inSpan(s, g.startTs, end)), pieces: g.pieces.map((p, i) => ({ ...p, emptyMiles: split[i]!, time: timeOf(p) ?? p.time })) };
  });
  for (const g of gaps) {
    const t = g.toTripId ? byId.get(g.toTripId) : undefined;
    if (t && g.endTs !== null) t.before = { emptyMiles: g.emptyMiles, hours: (g.endTs - g.startTs) / H };
  }

  // Part 9: the enrichment made for each closed trip's and gap's span
  const records = new Map<string, EnrichRecord>();
  const profiles: Record<string, TerrainProfile> = {};
  for (const t of trips) {
    const r = t.startTs !== null && t.endTs !== null ? recordFor(input.enrich, enrichKey('trip', t.id), t.startTs, t.endTs) : null;
    if (!r) continue;
    records.set(t.id, r);
    if (r.terrain) t.terrain = r.terrain;
    if (r.profile) profiles[t.id] = r.profile;
    t.weather = r.weather;
  }
  for (const g of gaps) {
    const r = g.endTs !== null && g.toTripId ? recordFor(input.enrich, enrichKey('gap', g.toTripId), g.startTs, g.endTs) : null;
    if (r) for (const p of g.pieces) records.set(`${p.gapId}@${p.startTs}`, r);
  }
  const fuel = fuelOf(input, trips, gaps, ordered.dated.map((o) => momentTimes(o.anchors)!), track, records);
  for (const t of trips) { const r = records.get(t.id); if (r?.parts) t.fuel.parts = scaledParts(r.parts, t.fuel.gal); }
  const today = dateIn(now, WORK.weekZone);
  // money (§4.6): each trip on the ledger's rules, its fuel from the allocation above
  const ledger = ledgerInputs((id) => byId.get(id)?.fuel ?? null, input.costs ?? defaultCosts(), settledLookup(settlements, loads));
  for (const t of trips) t.money = tripMoney(t, { ledger, now });
  const weeks = buildWeeks({
    trips, gaps, fillups: input.fillups, closed: fuel.closed, swaps: input.truck?.swaps ?? [], ledger, now, today, thisWeek: mondayOfDate(today),
    settledWeeks: new Set(settlements.map((s) => mondayOfDate(s.periodStart))), gpsOf,
  });
  // §6.2 section 8: the calendar week cut out of every trip's phases and the week's gap pieces
  for (const w of weeks) if (w.status !== 'future') w.hours = weekHours(w.key, trips, w.between.pieces, now, track?.time ?? null, input.truck?.offTruck ?? []);
  const live = trips.filter((t) => t.status !== 'booked' && t.status !== 'closed');
  return {
    trips, gaps, weeks, undated: ordered.undated, intervals: fuel.intervals, current: live[live.length - 1] ?? null, seen,
    openGap: gaps.find((g) => g.endTs === null) ?? null, today,
    engine: track?.engine, track: track ? { samples: track.samples, segments: track.segments } : null, fillTs: fuel.fillTs, profiles,
  };
}

/**
 * A trip's miles as the fuel sees them. A trip still on the road has driven only part of its loaded miles: the GPS miles
 * since the pickup when the track covers the drive so far, else the share of the miles the clock gives. Its miles window
 * ends now. (The whole trip's miles spread over the miles driven so far gave a trip one third done the fuel weight of the
 * whole trip, and took fuel from the trips that shared its fill-up.)
 */
export function drivenSoFar(miles: number | null, fromTs: number, toTs: number, now: number, gpsOf: GpsOf | null): Pick<FuelSpan, 'miles' | 'milesFromTs' | 'milesToTs'> {
  if (miles === null || toTs <= now || now <= fromTs) return { miles: now <= fromTs && toTs > now && miles !== null ? 0 : miles, milesFromTs: fromTs, milesToTs: toTs };
  const g = gpsOf ? gpsOf(fromTs, now) : null;
  const driven = g && g.coverage >= WORK.miles.minCoverage ? g.miles : (miles * (now - fromTs)) / (toTs - fromTs);
  return { miles: Math.min(miles, driven), milesFromTs: fromTs, milesToTs: now };
}

/** What the saved plan says the miles still ahead of a trip under way will burn, in dollars; null without a plan. */
export function aheadOf(plan: { usd: number | null } | null, loadedMiles: number | null, driven: number | null): number | null {
  if (!plan || plan.usd === null || loadedMiles === null || !(loadedMiles > 0) || driven === null) return null;
  return plan.usd * Math.max(0, 1 - driven / loadedMiles);
}

/** §4.4: the fuel of every trip and gap piece, set in place. Returns the closed intervals and their shares. */
function fuelOf(input: WorkInput, trips: readonly Trip[], gaps: readonly Gap[], moments: readonly [number, number, number, number][], track: Track | null, records: ReadonlyMap<string, EnrichRecord>): { closed: ClosedInterval[]; intervals: IntervalAlloc[]; fillTs: number[] } {
  const { now } = input;
  const plan: FuelPlan = input.fuelPlan ?? { mpg: planningFuel(input.fillups, undefined, null, undefined, truckAt(now)).mpg, idleGalPerH: TRUCK.priors.idleFuelGalPerH, runMph: TRIP.engineHours.fallbackRunMph };
  // with a track, fill-up times are read on the zone the truck was in that day (as the track's links read them)
  const timeline = fuelTimeline(input.fillups, track?.zone ?? WORK.weekZone, input.truck?.swaps ?? []);
  const pieceId = (p: Gap['pieces'][number]): string => `${p.gapId}@${p.startTs}`;
  const gps = input.gps ?? track?.gps ?? null;
  const spans: FuelSpan[] = [];
  trips.forEach((t, i) => {
    if (t.startTs === null || t.startTs >= now) return;
    const m = moments[i]!;
    spans.push({ id: t.id, startTs: t.startTs, endTs: Math.min(t.endTs ?? now, now), ...drivenSoFar(t.miles.loaded?.v ?? null, m[1], m[2], now, gps) });
  });
  for (const p of gaps.flatMap((g) => g.pieces)) spans.push({ id: pieceId(p), startTs: p.startTs, endTs: p.endTs, miles: p.emptyMiles?.v ?? null, milesFromTs: p.startTs, milesToTs: p.endTs });
  const tiers: Tier[] = records.size ? [modelTier(records, gps), milesTier(plan)] : [milesTier(plan)];
  const all = allocate(timeline, spans, plan, tiers, gps, track?.idle ?? null);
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
    // a tank shared by hours says nothing about miles per gallon
    t.fuel = { ...r.fuel, mpg: loaded !== null && r.fuel.gal !== null && r.fuel.gal > 0 && t.status === 'closed' && r.fuel.method !== 'time' ? loaded / r.fuel.gal : null, fillupIds: r.fillupIds, parts: null };
    if (t.status !== 'closed') t.fuel.aheadUsd = aheadOf(fuelPlanOf(input.estimates[t.id]), loaded, spans.find((s) => s.id === t.id)?.miles ?? null);
  }
  for (const p of gaps.flatMap((g) => g.pieces)) p.fuel = res.get(pieceId(p))!.fuel;
  const fillTs = [...new Set([...timeline.closed.flatMap((k) => [k.fromTs, k.toTs]), ...(timeline.open.fromTs === null ? [] : [timeline.open.fromTs])])].sort((a, b) => a - b);
  return { closed: timeline.closed, intervals: all.intervals, fillTs };
}
