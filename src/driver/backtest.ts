// The report card: each past load predicted again from only what was known when the truck left the shipper, and the
// idle of each fill-up interval from only the shares known before it. Yields between loads. Pure.
import { DRIVER } from '../config';
import { learnHabits } from './build';
import { arrivalS, estimate, type Method, type PastMargin, type Scored } from './arrival';
import type { LoadCase } from './cases';
import { idleShare } from './idle';
import { weightOfAge } from './stats';
import { drivenRoute, pushedStopRate, routeLength } from './route';
import type { Band, DashIdle, Row } from './types';

export interface Score { loads: number; offByS: number | null; /** Positive: predicts late (too long). */ leansS: number | null }
export interface PastPrediction { loadId: string; band: Band | null; predictedArrivalTs: number | null; actualArrivalTs: number }
export interface ReportCard {
  overall: Record<Method, Score>; byBand: Partial<Record<Band, Record<Method, Score>>>;
  /** Worked out afterwards, not what was said at the time. */ predictions: PastPrediction[];
  idle: { intervals: number; offByS: number | null; leansS: number | null };
}
export interface Backtested { card: ReportCard; scored: Scored[]; margins: PastMargin[] }

const METHODS: readonly Method[] = ['plain', 'pace', 'buildUp', 'arrival'];
const mid = (xs: number[]): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : null;
};
const scoreOf = (xs: readonly Scored[], m: Method): Score => {
  const e = xs.flatMap((x) => { const v = x.errorS[m]; return v === undefined ? [] : [v]; });
  return { loads: e.length, offByS: mid(e.map(Math.abs)), leansS: mid(e) };
};
const scoresOf = (xs: readonly Scored[]): Record<Method, Score> => Object.fromEntries(METHODS.map((m) => [m, scoreOf(xs, m)])) as Record<Method, Score>;

/** Cruise minutes summed into 0.25 m/s steps, so learning again for every load stays cheap. */
export function thinCruise(rows: readonly Row[]): Row[] {
  return rows.map((r) => {
    const bins = new Map<number, number>();
    for (const c of r.speed.cruise) { const k = Math.round(c.v * 4) / 4; bins.set(k, (bins.get(k) ?? 0) + c.movingS); }
    return { ...r, speed: { ...r.speed, cruise: [...bins].map(([v, movingS]) => ({ v, movingS })) } };
  });
}

export interface BacktestInput {
  cases: readonly LoadCase[]; rows: readonly Row[]; dash: readonly DashIdle[]; cruiseSettingMps: number | null;
  yieldFn?: () => Promise<void>;
}

export async function runBacktest(i: BacktestInput): Promise<Backtested> {
  const rows = thinCruise(i.rows);
  const scored: Scored[] = [], margins: PastMargin[] = [], predictions: PastPrediction[] = [];
  const cases = i.cases.filter((c) => c.row && c.arrivedTs !== null).sort((a, b) => a.row!.legStartTs - b.row!.legStartTs);
  // a load finished after the truck left again is not known yet, so it waits here
  const waiting: { at: number; scored: Scored; margin: PastMargin | null }[] = [];
  for (const c of cases) {
    const left = c.row!.legStartTs, actual = (c.arrivedTs! - left) / 1000, band = c.label?.band ?? null;
    const known = waiting.filter((w) => w.at <= left);
    const past = known.map((w) => w.scored), pastMargins = known.flatMap((w) => (w.margin ? [w.margin] : []));
    const history = rows.filter((r) => r.endTs <= left);
    const habits = learnHabits(history, { now: left, dash: i.dash.filter((d) => d.toTs <= left), cruiseSettingMps: i.cruiseSettingMps });
    const route = drivenRoute(c.row!);
    const e = estimate({
      habits, rate: pushedStopRate(habits, history, left), band, distanceM: routeLength(route) + c.holeM, route, heavy: c.row!.heavy, past,
    });
    const targetTs = c.target ? c.target.aimTs ?? c.target.deadlineTs : null;
    const final = e.earliestS === null ? null
      : arrivalS(e.earliestS, targetTs === null ? null : band, targetTs === null ? 0 : (targetTs - left) / 1000, pastMargins).arrivalS;
    const errorS: Scored['errorS'] = {};
    for (const [m, v] of [['plain', e.plainS], ['pace', e.paceS], ['buildUp', e.buildUpS], ['arrival', final]] as const) if (v !== null) errorS[m] = v - actual;
    const s: Scored = { band, errorS };
    scored.push(s);
    const margin = band !== null && targetTs !== null ? { band, marginS: (targetTs - c.arrivedTs!) / 1000, w: weightOfAge(c.row!.endTs, left) } : null;
    if (margin) margins.push(margin);
    waiting.push({ at: c.row!.endTs, scored: s, margin });
    predictions.push({ loadId: c.trip.id, band, predictedArrivalTs: final === null ? null : left + final * 1000, actualArrivalTs: c.arrivedTs! });
    await i.yieldFn?.();
  }
  const idleErrors: number[] = [];
  for (const d of i.dash) {
    const history = rows.filter((r) => r.endTs <= d.fromTs);
    if (!history.length) continue;
    const habits = learnHabits(history, { now: d.fromTs, dash: i.dash.filter((x) => x.toTs <= d.fromTs), cruiseSettingMps: i.cruiseSettingMps });
    let p = 0, covered = 0;
    for (const r of rows) {
      covered += Math.max(0, Math.min(r.endTs, d.toTs) - Math.max(r.startTs, d.fromTs));
      for (const s of r.stops) {
        const secs = Math.max(0, Math.min(s.endTs, d.toTs) - Math.max(s.startTs, d.fromTs)) / 1000;
        if (secs > 0) p += secs * (idleShare(habits.idle, s.place, s.weather)?.share ?? 0);
      }
    }
    if (p > 0 && covered >= DRIVER.idle.intervalCover * (d.toTs - d.fromTs)) idleErrors.push(p * habits.idle.dashFactor - d.idleS);
    await i.yieldFn?.();
  }
  const bands = [...new Set(scored.flatMap((s) => (s.band ? [s.band] : [])))];
  return {
    scored, margins,
    card: {
      overall: scoresOf(scored), byBand: Object.fromEntries(bands.map((b) => [b, scoresOf(scored.filter((s) => s.band === b))])),
      predictions, idle: { intervals: idleErrors.length, offByS: mid(idleErrors.map(Math.abs)), leansS: mid(idleErrors) },
    },
  };
}
