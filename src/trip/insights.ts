// Insights and money (PLAN Part 10, pure): the weekly card, the cost of each load, the cost per mile and the break-even
// rate. Fuel comes from the fuel model (Estimated; gallons × the fill-up price); everything else the owner typed. Only
// numbers the model or the owner produced are used; the sentences are templates.
import { TRIP } from '../config';
import { dieselPriceAt } from '../fuel/dieselPrice';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import { mondayOf } from '../loads/weeks';
import { M_PER_MI } from '../util/units';
import { FIXED_KEYS, type CostSettings } from './costSettings';
import { build, type Waterfall } from './modelTotals';
import type { TripResult } from './tripData';
import type { TripModelRun } from './tripModel';
import type { Stop } from './types';

/** Costs in dollars; null when no fill-up price exists (gallons are still known). */
export interface Money { fuel: number | null; def: number | null; tolls: number; maint: number; fixed: number; variable: number | null; total: number | null }

export interface WeekInsight {
  key: string; days: number; fromTs: number; toTs: number;
  miles: number; loadedMiles: number; deadheadMiles: number; unknownMiles: number;
  gal: number; baselineGal: number; mpg: number | null; baselineMpg: number | null;
  /** MPG lost to each cause, removed one after the other in Part 8's order, so they add up to baseline − actual. */
  loss: { wind: number; terrain: number; idle: number; speed: number; stopGo: number } | null;
  idle: { hours: number; gal: number; usd: number | null; unknownGal: number };
  terrain: { gal: number; usd: number | null };
  pricePerGal: number | null;
  /** Fill-up intervals that ended in this week, measured. */
  measured: { mpg: number; gallons: number; miles: number; n: number } | null;
  costs: Money | null;
  costPerMile: number | null;
  /** The rate per mile that covers everything, over all miles and over loaded miles only. */
  breakEvenPerMile: number | null; breakEvenPerLoadedMile: number | null;
  revenue: { usd: number; loads: number; perLoadedMile: number | null } | null;
  noWeatherShare: number;
}

export interface LoadInsight {
  loadId: string; loadNo: string | null;
  loadedMiles: number; deadheadMiles: number; hours: number;
  gal: number; pricePerGal: number | null;
  fuel: number | null; def: number | null; tolls: number; maint: number;
  rate: number | null;
  /** Rate minus fuel, DEF, tolls and the maintenance reserve (fixed costs not shared out). */
  net: number | null; netPerMile: number | null; netPerLoadedMile: number | null; netPerHour: number | null;
  flags: string[];
}

const mi = (m: number): number => m / M_PER_MI;
const midIn = (s: { startTs: number; endTs: number }, from: number, to: number): boolean => (s.startTs + s.endTs) / 2 >= from && (s.startTs + s.endTs) / 2 <= to;
const per = (a: number | null, b: number): number | null => (a !== null && b > 0 ? a / b : null);

function money(gal: number, price: number | null, miles: number, tolls: number, fixed: number, c: CostSettings): Money {
  const defPrice = c.defPerGal ?? TRIP.costs.defPerGalAssumed;
  const fuel = price === null ? null : gal * price;
  const def = price === null ? null : gal * TRIP.costs.defShareOfDiesel * defPrice;
  const maint = miles * c.maintPerMile;
  const variable = fuel === null || def === null ? null : fuel + def + tolls + maint;
  return { fuel, def, tolls, maint, fixed, variable, total: variable === null ? null : variable + fixed };
}

/** One insight per Monday–Sunday week that holds a selected day (days are the recorded days of the trip). */
export function weekInsights(run: TripModelRun, r: TripResult, fills: readonly Fillup[], loads: readonly Load[], c: CostSettings): WeekInsight[] {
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
  return [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, w]) => {
    const wf = build(`week:${key}`, key, w.from, w.to, run, r.links.stops);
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
    const deliveries = r.links.stops.filter((s) => s.kind === 'delivery' && s.loadId && s.endTs >= w.from && s.endTs <= w.to);
    const tolls = deliveries.reduce((t, s) => t + (c.tolls[s.loadId!] ?? 0), 0);
    const fixed = FIXED_KEYS.reduce((t, k) => t + c.fixedWeekly[k], 0) * (w.dates.size / TRIP.costs.daysPerWeek);
    const costs = gal > 0 ? money(gal, price, miles, tolls, fixed, c) : null;
    const rates = deliveries.map((s) => rateOf.get(s.loadId!)).filter((x): x is number => typeof x === 'number');
    const ints = r.intervals.filter((i) => i.usable && i.mpg !== null && i.toTs >= w.from && i.toTs <= w.to);
    const mMiles = ints.reduce((t, i) => t + ((i.mpgSource === 'odometer' ? i.milesOdometer : i.milesGps) ?? 0), 0), mGal = ints.reduce((t, i) => t + i.gallonsMeasured, 0);
    return {
      key, days: w.dates.size, fromTs: w.from, toTs: w.to, miles, loadedMiles, deadheadMiles, unknownMiles, gal, baselineGal: p.baseline,
      mpg: gal > 0 ? miles / gal : null, baselineMpg: p.baseline > 0 ? miles / p.baseline : null, loss,
      idle: { hours: idleHours, gal: p.idle, usd: price === null ? null : p.idle * price, unknownGal: wf.idleUnknownGal },
      terrain: { gal: p.terrain, usd: price === null ? null : p.terrain * price },
      pricePerGal: price, measured: ints.length && mGal > 0 ? { mpg: mMiles / mGal, gallons: mGal, miles: mMiles, n: ints.length } : null,
      costs, costPerMile: costs?.total != null ? per(costs.total, miles) : null,
      breakEvenPerMile: costs?.total != null ? per(costs.total, miles) : null,
      breakEvenPerLoadedMile: costs?.total != null ? per(costs.total, loadedMiles) : null,
      revenue: rates.length ? { usd: rates.reduce((t, x) => t + x, 0), loads: rates.length, perLoadedMile: per(rates.reduce((t, x) => t + x, 0), loadedMiles) } : null,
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
  if (!r.range) return [];
  const [start] = r.range;
  const byId = new Map(loads.map((l) => [l.id, l]));
  const stops = r.links.stops;
  const deliveries = stops.filter((s) => s.kind === 'delivery' && s.loadId);
  const out: LoadInsight[] = [];
  for (const del of deliveries) {
    const id = del.loadId!;
    const pick = stops.find((s) => s.kind === 'pickup' && s.loadId === id);
    const prev = deliveries.filter((d) => d.loadId !== id && d.endTs <= (pick?.startTs ?? del.startTs)).sort((a, b) => b.endTs - a.endTs)[0];
    const loadedFrom = pick?.startTs ?? start;
    const dhFrom = prev?.endTs ?? start;
    const loaded: Waterfall = build('l', 'loaded', loadedFrom, del.endTs, run, stops);
    const dh: Waterfall | null = pick && pick.startTs > dhFrom ? build('d', 'deadhead', dhFrom, pick.startTs, run, stops) : null;
    const gal = loaded.parts.total + (dh?.parts.total ?? 0);
    const loadedMiles = mi(loaded.distanceM), deadheadMiles = dh ? mi(dh.distanceM) : 0;
    const price = dieselPriceAt(fills, del.endTs)?.pricePerGal ?? null;
    const tolls = c.tolls[id] ?? 0;
    const m = money(gal, price, loadedMiles + deadheadMiles, tolls, 0, c);
    const load = byId.get(id);
    const rate = typeof load?.rate === 'number' ? load.rate : null;
    const net = rate !== null && m.variable !== null ? rate - m.variable : null;
    const hours = (del.endTs - dhFrom) / 3_600_000;
    const flags: string[] = [];
    if (!pick) flags.push('The pickup is not on the recorded days: the loaded miles start where the recording starts, and there is no deadhead.');
    else if (!prev) flags.push('Deadhead is counted from the start of the recorded days (no earlier delivery is on them).');
    if (run.segments.some((s) => midIn(s, loadedFrom, del.endTs) && s.massKind === 'loaded-assumed')) flags.push('The load\'s weight could not be read: 20,000 lb of cargo assumed.');
    if (price === null) flags.push('No fill-up price yet, so dollars are not shown.');
    out.push({
      loadId: id, loadNo: load?.loadNo ?? null, loadedMiles, deadheadMiles, hours, gal, pricePerGal: price,
      fuel: m.fuel, def: m.def, tolls, maint: m.maint, rate, net,
      netPerMile: per(net, loadedMiles + deadheadMiles), netPerLoadedMile: per(net, loadedMiles), netPerHour: per(net, hours), flags,
    });
  }
  return out.sort((a, b) => a.loadId.localeCompare(b.loadId));
}

const f2 = (v: number): string => v.toFixed(2);
const usd0 = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`;

/** The weekly sentence, from the week's numbers only: "7.4 mpg (ground) vs 7.9 baseline: −0.30 wind and weather, …". */
export function weekSentence(w: WeekInsight): string {
  if (w.mpg === null || w.baselineMpg === null || !w.loss) return 'Not enough driving in this week to work out its fuel.';
  const l = w.loss, parts: string[] = [];
  const add = (v: number, text: string): void => { if (Math.abs(v) >= 0.005) parts.push(`${v > 0 ? '−' : '+'}${f2(Math.abs(v))} ${text}`); };
  add(l.wind, 'wind and weather');
  add(l.idle, `idle (${w.idle.hours.toFixed(1)} h, ${w.idle.gal.toFixed(1)} gal${w.idle.usd !== null ? `, ${usd0(w.idle.usd)}` : ''})`);
  add(l.speed, `time over ${TRIP.model.targetGpsMph} mph`);
  add(l.stopGo, 'stop-and-go');
  return `${w.mpg.toFixed(1)} mpg (ground) vs ${w.baselineMpg.toFixed(1)} baseline${parts.length ? `: ${parts.join(', ')}` : ''}. Terrain ${w.terrain.gal.toFixed(1)} gal${w.terrain.usd !== null ? ` (${usd0(w.terrain.usd)})` : ''}.`;
}
