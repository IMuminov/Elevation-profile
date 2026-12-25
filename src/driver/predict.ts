// A load still ahead: at the shipper, on the road, at the receiver; the arrival with its range and why; the idle. Pure.
import { DRIVER } from '../config';
import { exactPinOf } from '../loads/pin';
import { parseStopWhen, stopInstant } from '../loads/time';
import { M_PER_MI, type Units } from '../util/units';
import type { Trip } from '../work/types';
import { arrivalS, estimate, rangeFor, type Estimate, type PastMargin, type Scored } from './arrival';
import { isPushing } from './bands';
import { figuresFor } from './facility';
import { idlePlan, type IdlePlan } from './fuelPlan';
import { realTs, targetOf } from './loadBand';
import type { RouteSplit } from './route';
import type { Habits, LoadLabel, WeatherBin } from './types';
import { BAND_NAMES, dur, when } from './words';

export interface Prediction {
  loadId: string; label: LoadLabel | null;
  /** ① */ shipper: { arriveTs: number | null; leaveTs: number | null; /** The usual time at the shipper is not learned yet. */ beforeLoading: boolean; often: [number, number] | null };
  /** ② */ earliestTs: number | null; arrivalTs: number | null; range: [number, number] | null; road: Estimate | null;
  /** ③ */ freeAtTs: number | null;
  idle: IdlePlan | null;
  /** One line of why, or why there is no time yet. */ text: string;
}
export interface PredictInput {
  trip: Trip; label: LoadLabel | null; habits: Habits; rate: { perHourS: number } | null;
  past: readonly Scored[]; margins: readonly PastMargin[];
  /** The planned route from the start (the shipper, or the truck now). */ route: RouteSplit | null;
  /** Metres already driven since leaving the shipper. */ drivenM: number | null;
  sinceRestS?: number; weather: WeatherBin; idleGalPerH: number; now: number; units: Units;
}

export function predictLoad(i: PredictInput): Prediction {
  const { trip, habits, now, label } = i;
  const { pickup, delivery } = trip.load;
  const shipper = figuresFor(habits.facility, 'shipper', exactPinOf(pickup)?.at ?? null);
  const receiver = figuresFor(habits.facility, 'receiver', exactPinOf(delivery)?.at ?? null);
  const appt = parseStopWhen(pickup?.when)?.minutes != null ? stopInstant(pickup, 'start') : null;
  const departed = realTs(trip.pickup.depart), arrived = realTs(trip.pickup.arrive);
  const tapped = Date.parse(trip.load.pickedUpAt ?? '');
  const service = shipper.service.value;

  let arriveTs = arrived, leaveTs = departed, beforeLoading = false;
  if (leaveTs === null) {
    if (arriveTs === null && appt !== null) arriveTs = Math.max(now, appt - Math.max(0, shipper.earlyBy.value ?? 0) * 1000);
    if (Number.isFinite(tapped) && shipper.afterPickup.value !== null) leaveTs = Math.max(now, tapped + shipper.afterPickup.value * 1000);
    else if (appt !== null && arriveTs !== null) {
      beforeLoading = service === null;
      leaveTs = Math.max(now, Math.max(arriveTs, appt) + (service ?? 0) * 1000);
    }
  }
  const out: Prediction = {
    loadId: trip.id, label, shipper: { arriveTs, leaveTs, beforeLoading, often: shipper.serviceRange },
    earliestTs: null, arrivalTs: null, range: null, road: null, freeAtTs: null, idle: null, text: '',
  };
  const miles = trip.load.miles.loaded ?? trip.miles.loaded?.v ?? null;
  const target = targetOf(delivery);
  const none = (text: string): Prediction => ({ ...out, text });
  if (leaveTs === null) return none('No pickup time to start from.');
  if (miles === null || !(miles > 0)) return none('No miles for this load.');

  const driven = departed !== null && i.drivenM !== null ? i.drivenM : 0;
  const start = departed !== null && driven > 0 ? now : leaveTs;
  const distanceM = Math.max(0, miles * M_PER_MI - driven);
  const band = label?.band ?? null;
  const gross = trip.weight?.grossLb.v;
  const road = estimate({
    habits, rate: i.rate, band, distanceM, route: i.route, past: i.past,
    heavy: gross === undefined ? null : gross > DRIVER.heavyGrossLb, ...(i.sinceRestS === undefined ? {} : { sinceRestS: i.sinceRestS }),
  });
  out.road = road;
  if (road.earliestS === null) return none('Not learned yet: needs more recorded loads.');
  out.earliestTs = start + road.earliestS * 1000;
  const targetTs = target ? target.aimTs ?? target.deadlineTs : null;
  const a = arrivalS(road.earliestS, targetTs === null ? null : band, targetTs === null ? 0 : (targetTs - start) / 1000, i.margins);
  out.arrivalTs = a.arrivalS === null ? null : start + a.arrivalS * 1000;
  const r = rangeFor(band, i.past);
  if (r && out.arrivalTs !== null) out.range = [out.arrivalTs + r[0] * 1000, out.arrivalTs + r[1] * 1000];

  const word = band ? `${BAND_NAMES[band]}: ` : '';
  if (out.arrivalTs === null) out.text = `Earliest ${when(out.earliestTs, delivery)}.${target?.aimTs != null ? ` The window opens ${when(target.aimTs, delivery)}.` : ''}`;
  else if (band === null) out.text = 'Earliest arrival, driving through. Set your tightness numbers to see more.';
  else if (isPushing(band)) out.text = `${word}driving through, quick stops only.`;
  else if (a.margin) {
    const side = a.margin.marginS >= 0 ? 'before' : 'after';
    out.text = `${word}you usually get there about ${dur(a.margin.marginS)} ${side} ${target?.kind === 'date' ? 'the end of that day' : 'it opens'}.`;
  } else out.text = 'Arrival at your usual pace.';
  if (out.arrivalTs !== null && r === null) out.text += ' Range after more loads like this.';

  const receiverAppt = target?.aimTs ?? null;
  const reach = out.arrivalTs ?? out.earliestTs;
  const serviceR = receiver.service.value;
  if (serviceR !== null) out.freeAtTs = Math.max(reach, receiverAppt ?? reach) + serviceR * 1000;
  const early = (from: number, to: number | null): number => (to === null ? 0 : Math.max(0, (to - from) / 1000));
  const shipperWait = departed === null && arriveTs !== null ? early(arriveTs, appt) + Math.max(0, service ?? 0) : 0;
  // time to spare before arriving is waited out at truck stops
  const spare = out.arrivalTs === null ? 0 : (out.arrivalTs - out.earliestTs) / 1000;
  out.idle = idlePlan({
    shipper: shipperWait, receiver: early(reach, receiverAppt) + Math.max(0, serviceR ?? 0),
    quick: road.stops?.quickS ?? 0, truckStop: (road.stops?.truckS ?? 0) + spare, longRest: road.stops?.restS ?? 0,
  }, habits.idle, i.weather, i.idleGalPerH);
  return out;
}
