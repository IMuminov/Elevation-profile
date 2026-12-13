// The audit of the work model on the owner's own data (docs/WEEKS_TRIPS_PLAN.md Part 13). Pure: it reads a built
// `WorkModel` and checks the invariants I1–I4 and I8 (§3.5), lists every trip's sources and the week cross-check table
// (§4.1). The text it prints is meant to be pasted into a public repository's review, so it holds NO dollar amount, no
// load number, no broker and no place: trips are T1, T2… in order, gaps G1…, fill-up intervals K1…; differences are
// percentages; only dates, sources, shares and counts are printed.
import { WORK } from '../config';

const AUDIT = WORK.audit;
import type { LoadPlaces } from '../trip/loadLink';
import { auditStops, type TripStops } from './auditStops';
import type { At, Num, Trip, Week, WorkModel } from './types';

export type InvariantId = 'I1' | 'I2' | 'I3' | 'I4' | 'I8';
export interface Check { id: InvariantId; title: string; checked: number; failures: string[]; skipped: string[] }
export interface TripAudit {
  label: string; week: string | null; weekSrc: string | null; status: string;
  /** Pickup arrive, pickup depart, delivery arrive, delivery depart: the source of each, `—` when missing. */ moments: [string, string, string, string];
  loadedMiles: string; /** GPS against the miles used, percent; null without GPS. */ gpsDiffPct: number | null; coverage: number | null;
  weight: string; fuelMethod: string; measuredShare: number; rate: boolean; net: boolean; notes: number;
}
export interface WeekAudit {
  key: string; status: string; trips: number; emptySrc: string;
  /** Against loaded + empty miles, percent; null when either side is missing. */ gpsPct: number | null; dashPct: number | null; carrierPct: number | null;
  emptyShare: number | null; work: boolean; tankNotes: number;
}
export interface AuditReport { checks: Check[]; trips: TripAudit[]; weeks: WeekAudit[]; tally: Record<string, Record<string, number>>; undated: number;
  /** Why each pickup and delivery was or was not matched to a recorded stop. */ stops: TripStops[] }

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
/** Difference as a share of `base`, percent; tiny bases count against the tolerance as-is. */
const pct = (a: number, base: number): number => ((a - base) / Math.max(Math.abs(base), 1)) * 100;
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;
const srcOf = (x: At | Num | null): string => (x ? x.src + ('est' in x && x.est ? '≈' : '') : '—');
const fmtMin = (ms: number): string => `${Math.round(ms / 60_000)} min`;

function labels(m: WorkModel): { trip: Map<string, string>; gap: Map<string, string> } {
  const trip = new Map(m.trips.map((t, i) => [t.id, `T${i + 1}`]));
  const gap = new Map(m.gaps.map((g, i) => [g.id, `G${i + 1}`]));
  return { trip, gap };
}

/** I1: phases and gaps, cut at `now`, touch end to start from the first trip's start to `now`. */
function tiling(m: WorkModel, now: number, L: ReturnType<typeof labels>): Check {
  const c: Check = { id: 'I1', title: 'Trips and gaps tile the time', checked: 0, failures: [], skipped: [] };
  const spans: { s: number; e: number; who: string }[] = [];
  for (const t of m.trips) for (const p of t.phases) if (p.startTs < now) spans.push({ s: p.startTs, e: Math.min(p.endTs ?? now, now), who: `${L.trip.get(t.id)} ${p.kind}` });
  for (const g of m.gaps) spans.push({ s: g.startTs, e: Math.min(g.endTs ?? now, now), who: L.gap.get(g.id)! });
  spans.sort((a, b) => a.s - b.s || a.e - b.e);
  if (!spans.length) { c.skipped.push('no trip has started'); return c; }
  let at = spans[0]!.s, prev = 'start';
  for (const x of spans) {
    c.checked++;
    if (x.e < x.s) c.failures.push(`${x.who} ends before it starts (${fmtMin(x.s - x.e)})`);
    if (x.s > at) c.failures.push(`hole of ${fmtMin(x.s - at)} between ${prev} and ${x.who}`);
    else if (x.s < at) c.failures.push(`${x.who} overlaps ${prev} by ${fmtMin(at - x.s)}`);
    at = Math.max(at, x.e); prev = x.who;
  }
  if (at !== now) c.failures.push(`the last span ends ${fmtMin(Math.abs(now - at))} ${at < now ? 'before' : 'after'} now`);
  for (const g of m.gaps) {
    const len = Math.min(g.endTs ?? now, now) - g.startTs;
    const pieces = sum(g.pieces.map((p) => p.endTs - p.startTs));
    if (g.endTs !== null && pieces !== len) c.failures.push(`${L.gap.get(g.id)}: its week pieces cover ${fmtMin(pieces)} of ${fmtMin(len)}`);
  }
  return c;
}

/** I2: every closed fill-up interval's gallons and dollars are given out in full. */
function conserved(m: WorkModel): Check {
  const c: Check = { id: 'I2', title: 'Fuel is conserved', checked: 0, failures: [], skipped: [] };
  m.intervals.forEach((k, i) => {
    if (!k.slices.length) { c.skipped.push(`K${i + 1}: touches no trip or gap`); return; }
    c.checked++;
    const [g, u] = [sum(k.slices.map((s) => s.gal)), sum(k.slices.map((s) => s.usd))];
    if (!near(g, k.gal, AUDIT.galTol)) c.failures.push(`K${i + 1}: gallons given out ${pct(g, k.gal).toFixed(4)} % off`);
    if (!near(u, k.usd, AUDIT.usdTol)) c.failures.push(`K${i + 1}: dollars given out ${pct(u, k.usd).toFixed(4)} % off`);
  });
  if (!m.intervals.length) c.skipped.push('no closed fill-up interval');
  return c;
}

/** I3: every dated trip and every gap piece is in exactly one week, the week it names. */
function oneWeek(m: WorkModel, L: ReturnType<typeof labels>): Check {
  const c: Check = { id: 'I3', title: 'One week per trip and per gap piece', checked: 0, failures: [], skipped: [] };
  for (const t of m.trips) {
    c.checked++;
    const ws = m.weeks.filter((w) => w.trips.includes(t));
    if (ws.length !== 1) c.failures.push(`${L.trip.get(t.id)} is in ${ws.length} weeks`);
    else if (ws[0]!.key !== t.weekKey) c.failures.push(`${L.trip.get(t.id)} names week ${t.weekKey ?? '—'} but sits in ${ws[0]!.key}`);
  }
  for (const g of m.gaps) g.pieces.forEach((p, i) => {
    c.checked++;
    const ws = m.weeks.filter((w) => w.between.pieces.includes(p));
    if (ws.length !== 1 || ws[0]!.key !== p.weekKey) c.failures.push(`${L.gap.get(g.id)} piece ${i + 1} is in ${ws.length} weeks`);
  });
  return c;
}

/** I4: a week's totals are the sums over its trips and its gap pieces (the checks of `money.test.ts`). */
function sums(m: WorkModel): Check {
  const c: Check = { id: 'I4', title: 'A week is the sum of its trips and gap pieces', checked: 0, failures: [], skipped: [] };
  const usd = (w: Week, what: string, a: number, b: number): void => { c.checked++; if (!near(a, b, AUDIT.usdTol)) c.failures.push(`${w.key}: ${what} ${pct(a, b).toFixed(3)} % off`); };
  for (const w of m.weeks) {
    c.checked++;
    const loaded = sum(w.trips.map((t) => t.miles.loaded?.v ?? 0));
    if (!near(w.miles.loaded, loaded, AUDIT.milesTol)) c.failures.push(`${w.key}: loaded miles ${pct(w.miles.loaded, loaded).toFixed(3)} % off`);
    if (w.status !== 'settled') usd(w, 'gross', w.money.grossUsd, sum(w.trips.map((t) => t.money.grossUsd ?? 0)));
    if (w.between.fuelUsd !== null && w.between.pieces.every((p) => p.fuel.usd !== null)) usd(w, 'fuel between loads', w.between.fuelUsd, sum(w.between.pieces.map((p) => p.fuel.usd!)));
    if (w.money.fuelBurnedUsd !== null && w.trips.every((t) => t.money.fuelUsd !== null)) usd(w, 'fuel burned', w.money.fuelBurnedUsd, sum(w.trips.map((t) => t.money.fuelUsd!)) + (w.between.fuelUsd ?? 0));
    if (!w.work) { if (w.trips.length) c.skipped.push(`${w.key}: money of the work view (a trip has no net)`); continue; }
    const b = w.between;
    usd(w, 'the trips\' net', w.work.tripsUsd, sum(w.trips.map((t) => t.money.netUsd ?? 0)));
    if (b.costUsd !== null && b.truckUsd !== null && b.fixedUsd !== null) {
      usd(w, 'between loads', b.costUsd, (b.fuelUsd ?? 0) + b.truckUsd + b.fixedUsd);
      usd(w, 'truck mileage and maintenance', b.truckUsd + sum(w.trips.map((t) => t.money.truckUsd ?? 0)), w.money.truckMileageUsd + w.money.maintUsd);
      usd(w, 'fixed costs', b.fixedUsd + sum(w.trips.map((t) => t.money.fixedUsd ?? 0)), w.money.fixedUsd);
    }
    if (w.money.fuelBurnedUsd !== null) usd(w, 'tank', w.work.tankUsd, w.money.fuelBurnedUsd - w.money.fuelBoughtUsd);
  }
  return c;
}

const whyNoNet = (t: Trip): string => (t.money.grossUsd === null ? 'no rate' : t.miles.loaded === null ? 'no loaded miles' : t.money.fuelUsd === null ? `no fuel figure, ${t.status}` : `no net, ${t.status}`);

/** I8: the paycheck's net equals the work's net, to the cent, whenever every trip has a net. */
function twoViews(m: WorkModel, L: ReturnType<typeof labels>): Check {
  const c: Check = { id: 'I8', title: 'Two views, one net', checked: 0, failures: [], skipped: [] };
  for (const w of m.weeks) {
    const lacking = w.trips.filter((t) => t.money.netUsd === null);
    if (lacking.length) {
      if (w.work) c.failures.push(`${w.key}: a work view although ${lacking.map((t) => L.trip.get(t.id)).join(', ')} has no net`);
      else c.skipped.push(`${w.key}: ${lacking.map((t) => `${L.trip.get(t.id)} (${whyNoNet(t)})`).join(', ')}`);
      continue;
    }
    c.checked++;
    const net = w.money.netUsd;
    if (!w.work || net === null) { c.failures.push(`${w.key}: every trip has a net but the week has no work view`); continue; }
    const v = w.work;
    const parts = v.tripsUsd - v.betweenUsd - v.otherCostsUsd + v.tankUsd;
    const base = Math.abs(w.money.grossUsd) || 1;
    if (!near(parts, net, AUDIT.centTol) || v.netUsd.toFixed(2) !== net.toFixed(2)) c.failures.push(`${w.key}: the two nets differ by ${(((parts - net) / base) * 100).toFixed(3)} % of the week's gross`);
  }
  return c;
}

function tripRow(t: Trip, label: string): TripAudit {
  const used = t.miles.loaded?.v ?? null;
  return {
    label, week: t.weekKey, weekSrc: t.weekSrc, status: t.status,
    moments: [srcOf(t.pickup.arrive), srcOf(t.pickup.depart), srcOf(t.delivery.arrive), srcOf(t.delivery.depart)],
    loadedMiles: srcOf(t.miles.loaded), gpsDiffPct: t.miles.gps !== null && used ? pct(t.miles.gps, used) : null, coverage: t.miles.coverage,
    weight: srcOf(t.weight.cargoLb), fuelMethod: t.fuel.method ?? '—', measuredShare: t.fuel.measuredShare,
    rate: t.money.grossUsd !== null, net: t.money.netUsd !== null, notes: t.notes.length,
  };
}

function weekRow(w: Week): WeekAudit {
  const used = w.miles.total;
  const vs = (x: number | null): number | null => (x !== null && used ? pct(x, used) : null);
  const emptySrc = [...new Set(w.between.pieces.map((p) => srcOf(p.emptyMiles)))].join('+') || '—';
  return {
    key: w.key, status: w.status, trips: w.trips.length, emptySrc, gpsPct: vs(w.miles.gps), dashPct: vs(w.miles.dash), carrierPct: vs(w.miles.carrier),
    emptyShare: w.rates.emptyShare, work: w.work !== null, tankNotes: w.fuel.notes.length,
  };
}

function tallyOf(trips: readonly TripAudit[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const add = (k: string, v: string): void => { const o = (out[k] ??= {}); o[v] = (o[v] ?? 0) + 1; };
  for (const t of trips) {
    (['pickup arrive', 'pickup depart', 'delivery arrive', 'delivery depart'] as const).forEach((k, i) => add(k, t.moments[i]!));
    add('loaded miles', t.loadedMiles); add('weight', t.weight); add('fuel method', t.fuelMethod); add('week', t.weekSrc ?? '—');
  }
  return out;
}

/** `places`: the loads' geocoded places the model was built with (the stop-matching section). */
export function auditWork(m: WorkModel, now: number, places: readonly LoadPlaces[] = []): AuditReport {
  const L = labels(m);
  const trips = m.trips.map((t) => tripRow(t, L.trip.get(t.id)!));
  return {
    checks: [tiling(m, now, L), conserved(m), oneWeek(m, L), sums(m), twoViews(m, L)],
    trips, weeks: m.weeks.map(weekRow), tally: tallyOf(trips), undated: m.undated.length,
    stops: auditStops(m, places, (t) => L.trip.get(t.id)!),
  };
}
