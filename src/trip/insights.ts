// Insights and money (PLAN Part 10, pure): the weekly card, the cost of each load, the cost per mile and the break-even
// rate. Fuel comes from the fuel model (Estimated; gallons × the fill-up price); everything else the owner typed. Only
// numbers the model or the owner produced are used; the sentences are templates.
import { TRIP } from '../config';
import { dieselPriceAt } from '../fuel/dieselPrice';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import { mondayOf } from '../loads/weeks';
import { M_PER_MI } from '../util/units';
import { weeklyFixedTotal, type CostSettings } from '../money/costs';
import { afterCut, companyCut, daysSoFar, defFromGallons, netOf } from '../money/ledger';
import { buildMeasured, fuelScales, type FuelScale } from './modelTotals';
import type { TripResult } from './tripData';
import type { TripModelRun } from './tripModel';
import type { Stop } from './types';

/** Costs in dollars; null when no fill-up price exists (gallons are still known). */
/** `truckMileage`: the carrier's charge per truck mile × the miles (as in the ledger); 0 until a statement gives the rate. */
export interface Money { fuel: number | null; def: number; tolls: number; maint: number; truckMileage: number; fixed: number; variable: number | null; total: number | null }

export interface WeekInsight {
  key: string; days: number; fromTs: number; toTs: number;
  miles: number; loadedMiles: number; deadheadMiles: number; unknownMiles: number;
  gal: number; baselineGal: number; mpg: number | null; baselineMpg: number | null;
  /** Share of `gal` that is a usable fill-up interval's measured fuel (the model only splits it); the rest is modelled. */
  measuredShare: number;
  /** MPG lost to each cause, removed one after the other in Part 8's order, so they add up to baseline − actual. */
  loss: { wind: number; terrain: number; idle: number; speed: number; stopGo: number } | null;
  idle: { hours: number; gal: number; usd: number | null; unknownGal: number };
  terrain: { gal: number; usd: number | null };
  pricePerGal: number | null;
  /** Fill-up intervals that ended in this week, measured. */
  measured: { mpg: number; gallons: number; miles: number; n: number } | null;
  costs: Money | null;
  /** Days of this week the weekly fixed costs are counted for: 7 for a past week, the days so far for this week. */
  fixedDays: number;
  costPerMile: number | null;
  /** The rate per mile that covers everything, over all miles and over loaded miles only. */
  breakEvenPerMile: number | null; breakEvenPerLoadedMile: number | null;
  /** Loads delivered this week: their rate after the company cut, and per mile of THOSE loads' loaded miles. */
  revenue: { usd: number; grossUsd: number; loads: number; perLoadedMile: number | null } | null;
  noWeatherShare: number;
}

export interface LoadInsight {
  loadId: string; loadNo: string | null;
  loadedMiles: number; deadheadMiles: number; hours: number;
  gal: number; pricePerGal: number | null;
  /** Share of `gal` scaled to a fill-up interval's measured fuel. */
  measuredShare: number;
  fuel: number | null; def: number | null; tolls: number; maint: number;
  /** The load's rate (load board) and the company's cut of it (LOADS_UI.companyCutPercent). */
  rate: number | null; cut: number | null;
  /** Rate minus the company cut, fuel, DEF and tolls: the ledger's load net (maintenance and fixed costs are taken off per week). */
  net: number | null; netPerMile: number | null; netPerLoadedMile: number | null; netPerHour: number | null;
  flags: string[];
}

const mi = (m: number): number => m / M_PER_MI;
const midIn = (s: { startTs: number; endTs: number }, from: number, to: number): boolean => (s.startTs + s.endTs) / 2 >= from && (s.startTs + s.endTs) / 2 <= to;
const per = (a: number | null, b: number): number | null => (a !== null && b > 0 ? a / b : null);

function money(gal: number, price: number | null, miles: number, tolls: number, fixed: number, c: CostSettings, mileagePerMi: number | null = null): Money {
  const fuel = price === null ? null : gal * price;
  const def = defFromGallons(gal, c);
  const maint = miles * c.maintPerMile;
  const truckMileage = miles * (mileagePerMi ?? 0);
  const variable = fuel === null ? null : fuel + def + tolls + maint + truckMileage;
  return { fuel, def, tolls, maint, truckMileage, fixed, variable, total: variable === null ? null : variable + fixed };
}

export { daysSoFar };

/** Where one delivered load's miles lie on the track: loaded from the pickup, deadhead before it. */
export interface LoadSpan {
  loadId: string; delivery: Stop; pickup: Stop | null;
  loadedFrom: number; loadedTo: number;
  /** Deadhead window (previous delivery or recording start → pickup), null when there is none. */
  deadhead: [number, number] | null;
  /** Start of the load's time (for per-hour figures). */
  startTs: number;
  flags: string[];
}

/**
 * Each delivered load's windows. Loaded = pickup arrival → delivery departure. Without a pickup on the track the loaded
 * miles start at the previous delivery (never earlier, so two loads never share miles), else at the recording start.
 */
export function loadSpans(r: Pick<TripResult, 'range' | 'links'>): LoadSpan[] {
  if (!r.range) return [];
  const [start] = r.range;
  const stops = r.links.stops;
  const deliveries = stops.filter((s) => s.kind === 'delivery' && s.loadId);
  return deliveries.map((del) => {
    const id = del.loadId!;
    const pick = stops.filter((s) => s.kind === 'pickup' && s.loadId === id && s.startTs <= del.startTs).sort((a, b) => b.startTs - a.startTs)[0] ?? null;
    const prev = deliveries.filter((d) => d !== del && d.endTs <= (pick?.startTs ?? del.startTs)).sort((a, b) => b.endTs - a.endTs)[0];
    const dhFrom = prev?.endTs ?? start;
    const loadedFrom = pick?.startTs ?? dhFrom;
    const flags: string[] = [];
    if (!pick) flags.push(prev
      ? 'The pickup is not on the recorded days: the loaded miles are counted from the previous delivery, and there is no deadhead.'
      : 'The pickup is not on the recorded days: the loaded miles start where the recording starts, and there is no deadhead.');
    else if (!prev) flags.push('Deadhead is counted from the start of the recorded days (no earlier delivery is on them).');
    return { loadId: id, delivery: del, pickup: pick, loadedFrom, loadedTo: del.endTs, deadhead: pick && pick.startTs > dhFrom ? [dhFrom, pick.startTs] : null, startTs: dhFrom, flags };
  });
}

/**
 * One insight per Monday–Sunday week that holds a selected day (days are the recorded days of the trip). `today` is a local
 * date. `mileagePerMi`: the carrier's truck mileage rate (the ledger's `mileageRate()`), charged on the recorded miles; with
 * it a typed weekly "Truck mileage" row is not counted, as in the ledger.
 */
export function weekInsights(run: TripModelRun, r: TripResult, fills: readonly Fillup[], loads: readonly Load[], c: CostSettings, today: string, mileagePerMi: number | null = null): WeekInsight[] {
  const byWeek = new Map<string, { dates: Set<string>; from: number; to: number }>();
  for (const d of r.days) {
    if (!d.steps.length) continue;
    const key = mondayOf(d.day.date);
    const w = byWeek.get(key) ?? { dates: new Set<string>(), from: Infinity, to: -Infinity };
    w.dates.add(d.day.date);
    w.from = Math.min(w.from, d.steps[0]!.t0); w.to = Math.max(w.to, d.steps[d.steps.length - 1]!.t1);
    byWeek.set(key, w);
  }
  const rateOf = new Map(loads.map((l) => [l.id, l.rate]));
  const scales = fuelScales(run, r);
  const spans = loadSpans(r);
  return [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, w]) => {
    const wf = buildMeasured(`week:${key}`, key, w.from, w.to, run, r.links.stops, scales);
    const segs = run.segments.filter((s) => midIn(s, w.from, w.to));
    const sum = (f: (s: (typeof segs)[number]) => number): number => segs.reduce((t, s) => t + f(s), 0);
    const miles = mi(wf.distanceM);
    const kind = (k: (x: string) => boolean): number => mi(sum((s) => (k(s.massKind) ? s.distanceM : 0)));
    const loadedMiles = kind((k) => k === 'loaded' || k === 'loaded-assumed'), deadheadMiles = kind((k) => k === 'deadhead'), unknownMiles = kind((k) => k === 'unknown');
    const p = wf.parts, gal = p.total;
    const price = dieselPriceAt(fills, w.to)?.pricePerGal ?? null;
    let loss: WeekInsight['loss'] = null;
    if (gal > 0 && p.baseline > 0 && miles > 0) {
      let g = gal, prev = miles / g;
      const step = (part: number): number => { g -= part; const m = miles / g; const d = m - prev; prev = m; return d; };
      loss = { wind: step(p.wind), terrain: step(p.terrain), idle: step(p.idle), speed: step(p.speed), stopGo: step(p.stopGo) };
    }
    const idleHours = sum((s) => s.work.standingS) / 3600 + stopOnHours(r.links.stops, w.from, w.to);
    const delivered = spans.filter((s) => s.delivery.endTs >= w.from && s.delivery.endTs <= w.to);
    const tolls = delivered.reduce((t, s) => t + (c.tolls[s.loadId] ?? 0), 0);
    const fixedDays = daysSoFar(key, today);
    const fixed = weeklyFixedTotal(c, mileagePerMi !== null) * (fixedDays / TRIP.costs.daysPerWeek);
    const costs = gal > 0 ? money(gal, price, miles, tolls, fixed, c, mileagePerMi) : null;
    const paid = delivered.map((s) => ({ s, rate: rateOf.get(s.loadId) })).filter((x): x is { s: LoadSpan; rate: number } => typeof x.rate === 'number');
    const paidMiles = mi(paid.reduce((t, x) => t + buildMeasured('l', 'l', x.s.loadedFrom, x.s.loadedTo, run, r.links.stops, []).distanceM, 0));
    const ints = r.intervals.filter((i) => i.usable && i.mpg !== null && i.toTs >= w.from && i.toTs <= w.to);
    const mMiles = ints.reduce((t, i) => t + ((i.mpgSource === 'odometer' ? i.milesOdometer : i.milesGps) ?? 0), 0), mGal = ints.reduce((t, i) => t + i.gallonsMeasured, 0);
    const gross = paid.reduce((t, x) => t + x.rate, 0);
    return {
      key, days: w.dates.size, fromTs: w.from, toTs: w.to, miles, loadedMiles, deadheadMiles, unknownMiles, gal, baselineGal: p.baseline,
      mpg: gal > 0 ? miles / gal : null, baselineMpg: p.baseline > 0 ? miles / p.baseline : null, measuredShare: wf.measuredShare, loss,
      idle: { hours: idleHours, gal: p.idle, usd: price === null ? null : p.idle * price, unknownGal: wf.idleUnknownGal },
      terrain: { gal: p.terrain, usd: price === null ? null : p.terrain * price },
      pricePerGal: price, measured: ints.length && mGal > 0 ? { mpg: mMiles / mGal, gallons: mGal, miles: mMiles, n: ints.length } : null,
      costs, fixedDays, costPerMile: costs?.total != null ? per(costs.total, miles) : null,
      breakEvenPerMile: costs?.total != null ? per(costs.total, miles) : null,
      breakEvenPerLoadedMile: costs?.total != null ? per(costs.total, loadedMiles) : null,
      revenue: paid.length ? { usd: afterCut(gross), grossUsd: gross, loads: paid.length, perLoadedMile: per(afterCut(gross), paidMiles) } : null,
      noWeatherShare: wf.noWeatherShare,
    };
  });
}

function stopOnHours(stops: readonly Stop[], from: number, to: number): number {
  let s = 0;
  for (const st of stops) for (const e of st.engineSpans) if (e.state === 'on') s += Math.max(0, Math.min(e.endTs, to) - Math.max(e.startTs, from)) / 1000;
  return s / 3600;
}

/** The cost of each load that has a delivery stop on the track: its loaded miles and the deadhead before it, at the fill-up price. */
export function loadInsights(run: TripModelRun, r: TripResult, fills: readonly Fillup[], loads: readonly Load[], c: CostSettings): LoadInsight[] {
  const byId = new Map(loads.map((l) => [l.id, l]));
  const scales: FuelScale[] = fuelScales(run, r);
  const stops = r.links.stops;
  return loadSpans(r).map((sp): LoadInsight => {
    const id = sp.loadId;
    const loaded = buildMeasured('l', 'loaded', sp.loadedFrom, sp.loadedTo, run, stops, scales);
    const dh = sp.deadhead ? buildMeasured('d', 'deadhead', sp.deadhead[0], sp.deadhead[1], run, stops, scales) : null;
    const gal = loaded.parts.total + (dh?.parts.total ?? 0);
    const scaledGal = loaded.parts.total * loaded.measuredShare + (dh ? dh.parts.total * dh.measuredShare : 0);
    const loadedMiles = mi(loaded.distanceM), deadheadMiles = dh ? mi(dh.distanceM) : 0;
    const price = dieselPriceAt(fills, sp.delivery.endTs)?.pricePerGal ?? null;
    const tolls = c.tolls[id] ?? 0;
    const m = money(gal, price, loadedMiles + deadheadMiles, tolls, 0, c);
    const load = byId.get(id);
    const rate = typeof load?.rate === 'number' ? load.rate : null;
    const cut = rate === null ? null : companyCut(rate);
    const net = netOf({ rate, fuelUsd: m.fuel, defUsd: m.def, tollsUsd: tolls });
    const hours = (sp.delivery.endTs - sp.startTs) / 3_600_000;
    const flags = [...sp.flags];
    if (run.segments.some((s) => midIn(s, sp.loadedFrom, sp.loadedTo) && s.massKind === 'loaded-assumed')) flags.push('The load\'s weight could not be read: 20,000 lb of cargo assumed.');
    if (price === null) flags.push('No fill-up price yet, so fuel dollars are not shown.');
    return {
      loadId: id, loadNo: load?.loadNo ?? null, loadedMiles, deadheadMiles, hours, gal, pricePerGal: price, measuredShare: gal > 0 ? scaledGal / gal : 0,
      fuel: m.fuel, def: m.def, tolls, maint: m.maint, rate, cut, net,
      netPerMile: per(net, loadedMiles + deadheadMiles), netPerLoadedMile: per(net, loadedMiles), netPerHour: per(net, hours), flags,
    };
  }).sort((a, b) => a.loadId.localeCompare(b.loadId));
}

const f2 = (v: number): string => v.toFixed(2);
const usd0 = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`;

/** The weekly sentence, from the week's numbers only: "7.4 mpg (ground) vs 7.9 baseline: −0.30 wind and weather, …". */
export function weekSentence(w: WeekInsight): string {
  if (w.mpg === null || w.baselineMpg === null || !w.loss) return 'Not enough driving in this week to work out its fuel.';
  const l = w.loss, parts: string[] = [];
  const add = (v: number, text: string, always = false): void => { if (always || Math.abs(v) >= 0.005) parts.push(`${v > 0 ? '−' : '+'}${f2(Math.abs(v))} ${text}`); };
  add(l.wind, 'wind and weather');
  add(l.terrain, `terrain (${w.terrain.gal.toFixed(1)} gal${w.terrain.usd !== null ? `, ${usd0(w.terrain.usd)}` : ''})`, Math.abs(w.terrain.gal) >= 0.05);
  add(l.idle, `idle (${w.idle.hours.toFixed(1)} h, ${w.idle.gal.toFixed(1)} gal${w.idle.usd !== null ? `, ${usd0(w.idle.usd)}` : ''})`);
  add(l.speed, `time over ${TRIP.model.targetGpsMph} mph`);
  add(l.stopGo, 'stop-and-go');
  return `${w.mpg.toFixed(1)} mpg (ground) vs ${w.baselineMpg.toFixed(1)} baseline${parts.length ? `: ${parts.join(', ')}` : ''}.`;
}
