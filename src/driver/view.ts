// The one call a screen makes: everything to display, worked out on this device from the data the app already has.
// Nothing is stored or sent. It hands the screen back to the browser between loads (`yieldFn`). Pure but for that.
import { TRUCK } from '../truck/config';
import type { FillupInterval } from '../trip/intervals';
import type { Units } from '../util/units';
import { runBacktest, type ReportCard } from './backtest';
import { buildDriver, type DriverInput } from './build';
import { casesOf } from './cases';
import { driverFacts } from './facts';
import type { FactGroup } from './facts/kit';
import { samplesBetween } from './halts';
import { realTs } from './loadBand';
import { judgeLoad, type OnTimeResult } from './onTime';
import { predictLoad, type Prediction } from './predict';
import { pushedStopRate, type RouteSplit } from './route';
import type { Band, Habits, LoadLabel, Skipped, WeatherBin } from './types';

export interface DrivingInput extends DriverInput {
  units?: Units;
  /** The calibrated truck's idle rate (gal/h). */ idleGalPerH?: number;
  /** Fill-up intervals, for the fuel mileage facts. */ intervals?: readonly FillupInterval[];
  /** By load id: the planned route of a load ahead (`plannedRoute`), and the weather forecast for it. */
  routes?: ReadonlyMap<string, RouteSplit>; forecasts?: ReadonlyMap<string, WeatherBin>;
  /** Driving since the last long rest (s), for a load ahead. */ sinceRestS?: number;
  /** Called between chunks of work; the default lets the browser draw. */ yieldFn?: () => Promise<void>;
}

export interface WeekOnTime { early: number; onTime: number; late: number }
export interface DrivingView {
  labels: Map<string, LoadLabel>; weekBands: Map<string, Partial<Record<Band, number>>>;
  onTime: Map<string, OnTimeResult>; weekOnTime: Map<string, WeekOnTime>;
  facts: FactGroup[];
  /** Loads not finished yet, by id. */ predictions: Map<string, Prediction>;
  reportCard: ReportCard;
  /** Finished loads the habits are not learned from, with why. */ skipped: Skipped[];
  habits: Habits;
  /** The cruise speed for the fuel simulator (m/s); null: none measured and none set. */ cruiseMps: number | null;
}

const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export async function computeDriving(i: DrivingInput): Promise<DrivingView> {
  const yieldFn = i.yieldFn ?? pause;
  const units = i.units ?? 'imperial', galPerH = i.idleGalPerH ?? TRUCK.priors.idleFuelGalPerH;
  const cruiseSettingMps = i.cruiseSettingMps ?? null;
  await yieldFn();
  const data = buildDriver(i);
  await yieldFn();
  const { habits, rows, labels } = data;
  const samples = i.model.track?.samples ?? [], segments = i.model.track?.segments ?? [];
  const cases = casesOf(i.model.trips, rows, labels, samples);
  const rate = pushedStopRate(habits, rows, i.now);
  const onTime = new Map<string, OnTimeResult>(), weekOnTime = new Map<string, WeekOnTime>();
  for (const c of cases) {
    const r = judgeLoad(c, habits, rate);
    if (!r) continue;
    onTime.set(c.trip.id, r);
    if (!c.trip.weekKey) continue;
    const week = weekOnTime.get(c.trip.weekKey) ?? { early: 0, onTime: 0, late: 0 };
    week[r.delivery.outcome]++;
    weekOnTime.set(c.trip.weekKey, week);
  }
  await yieldFn();
  const facts = driverFacts({
    rows, cases, results: onTime, habits, labels, bands: i.bands, samples, segments, days: i.facts, trips: i.model.trips, gaps: i.model.gaps,
    intervals: i.intervals ?? [], cruiseSettingMps, idleGalPerH: galPerH, units, now: i.now,
  });
  await yieldFn();
  const { card, scored, margins } = await runBacktest({ cases, rows, dash: data.dash, cruiseSettingMps, yieldFn });
  const predictions = new Map<string, Prediction>();
  for (const trip of i.model.trips) {
    if (trip.status === 'closed' || trip.status === 'at-delivery') continue;
    const left = realTs(trip.pickup.depart);
    const drive = trip.status === 'loaded' && left !== null ? samplesBetween(samples, left, i.now) : [];
    predictions.set(trip.id, predictLoad({
      trip, label: labels.get(trip.id) ?? null, habits, rate, past: scored, margins, route: i.routes?.get(trip.id) ?? null,
      drivenM: drive.length ? drive.reduce((a, s) => a + s.m, 0) : null, weather: i.forecasts?.get(trip.id) ?? 'unknown',
      idleGalPerH: galPerH, now: i.now, units, ...(i.sinceRestS === undefined ? {} : { sinceRestS: i.sinceRestS }),
    }));
  }
  return {
    labels, weekBands: data.weekBands, onTime, weekOnTime, facts, predictions, reportCard: card,
    skipped: data.skipped, habits, cruiseMps: habits.speed.cruiseBlendedMps,
  };
}
