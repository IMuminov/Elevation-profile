// On time or late, and why (the owner's own habits, or what had to happen). The parts add up exactly to
// arrival − target: after = shipper late + shipper held + slower driving + stops on the way − spare. Pure.
import { DRIVER } from '../config';
import type { LoadCase } from './cases';
import { figuresFor } from './facility';
import type { Target } from './loadBand';
import { drivenRoute, roadStops, stopsTotalS, usualMovingS } from './route';
import type { Habits } from './types';
import { dur } from './words';

export type Outcome = 'early' | 'onTime' | 'late';
export interface Timing {
  outcome: Outcome;
  /** Seconds after the aim (a date with no time: after the end of that day); negative: before. */ afterTargetS: number;
  /** Seconds after the latest on-time moment. */ afterDeadlineS: number;
}
export type Cause = 'notEnoughTime' | 'shipperLate' | 'shipperHeld' | 'road' | 'stops';
export interface Parts {
  /** Null: unknown (no pickup time, or the usual time at the shipper is not learned). */ shipperLateS: number | null; shipperHeldS: number | null;
  roadS: number; stopsS: number; spareS: number; usualServiceS: number | null;
}
export interface OnTimeResult {
  loadId: string; delivery: Timing; pickup: Timing | null;
  /** Null: why is not worked out (no recording, or speeds or stops not learned yet). */ parts: Parts | null;
  roadName: 'rain' | 'snow' | 'traffic or slow roads';
  /** The biggest cause of a late load. */ verdict: Cause | null;
  /** Left the shipper no later than the slack after the usual time (null: unknown). */ pickupOnTime: boolean | null;
  text: string;
}

export function timingOf(t: Target, ts: number): Timing {
  return {
    outcome: t.aimTs !== null && ts < t.aimTs ? 'early' : ts <= t.deadlineTs ? 'onTime' : 'late',
    afterTargetS: (ts - (t.aimTs ?? t.deadlineTs)) / 1000, afterDeadlineS: (ts - t.deadlineTs) / 1000,
  };
}

function partsOf(c: LoadCase, habits: Habits, rate: { perHourS: number } | null): Parts | null {
  const { row, target, arrivedTs, leftTs } = c;
  if (!row || !target || arrivedTs === null || leftTs === null || c.movingS === null || c.roadStoppedS === null) return null;
  const moving = usualMovingS(drivenRoute(row), habits.speed, row.heavy);
  const holeAt = habits.speed.moving.value;
  if (moving === null || holeAt === null || !rate) return null;
  const usualMoving = moving + (c.holeM > 0 ? c.holeM / holeAt : 0);
  const stops = roadStops(usualMoving, habits, rate);
  if (!stops) return null;
  const needS = usualMoving + stopsTotalS(stops);
  const targetTs = target.aimTs ?? target.deadlineTs;
  const service = figuresFor(habits.facility, 'shipper', c.shipperPin).service.value;
  const base = { roadS: c.movingS - usualMoving, stopsS: c.roadStoppedS - stopsTotalS(stops) };
  if (service === null || c.apptTs === null || c.arrivedShipperTs === null) {
    return { ...base, shipperLateS: null, shipperHeldS: null, usualServiceS: service, spareS: (targetTs - leftTs) / 1000 - needS };
  }
  const expectedLeave = Math.max(c.apptTs, c.arrivedShipperTs) + service * 1000;
  return {
    ...base, usualServiceS: service,
    shipperLateS: Math.max(0, (c.arrivedShipperTs - c.apptTs) / 1000), shipperHeldS: (leftTs - expectedLeave) / 1000,
    spareS: (targetTs - c.apptTs) / 1000 - service - needS,
  };
}

const causeValues = (p: Parts): [Cause, number][] => [
  ['notEnoughTime', -p.spareS], ['shipperLate', p.shipperLateS ?? 0], ['shipperHeld', p.shipperHeldS ?? 0], ['road', p.roadS], ['stops', p.stopsS],
];

function sentence(cause: Cause, s: number, c: LoadCase, p: Parts, road: string): string {
  switch (cause) {
    case 'notEnoughTime': return `Not enough time given: ${dur(s)} short even with an on-time pickup.`;
    case 'shipperLate': return `Got to the shipper ${dur(s)} after the appointment.`;
    case 'shipperHeld': return c.apptTs !== null && c.leftTs !== null && p.usualServiceS !== null
      ? `The shipper held you ${dur(s)} (left ${dur((c.leftTs - c.apptTs) / 1000)} after the appointment; usually ${dur(p.usualServiceS)}).`
      : `The shipper held you ${dur(s)}.`;
    case 'road': return road === 'traffic or slow roads' ? `Road conditions cost ${dur(s)}: traffic or slow roads.` : `Road conditions cost ${dur(s)}: ${road}.`;
    case 'stops': return `Your stops took ${dur(s)} longer than a pushed load needs.`;
  }
}

function textOf(r: Omit<OnTimeResult, 'text'>, c: LoadCase): string {
  const d = r.delivery;
  const head = d.outcome === 'late' ? `Late ${dur(d.afterDeadlineS)}.` : d.outcome === 'early' ? `Early by ${dur(d.afterTargetS)}.` : 'On time.';
  if (d.outcome !== 'late') return head;
  const p = r.parts;
  if (!p) return `${head} Why: not learned yet.`;
  const listed = causeValues(p).filter(([, v]) => v >= DRIVER.onTime.listMin * 60).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => sentence(k, v, c, p, r.roadName));
  const made = [p.shipperHeldS ?? 0, p.roadS, p.stopsS].filter((v) => v < 0).reduce((a, v) => a - v, 0);
  if (made >= DRIVER.onTime.listMin * 60) listed.push(`You made up ${dur(made)}.`);
  if (p.shipperHeldS === null) listed.push('The time at the shipper is unknown.');
  return [head, ...listed].join(' ');
}

/** Null without a recorded arrival at the receiver and a readable delivery time. */
export function judgeLoad(c: LoadCase, habits: Habits, rate: { perHourS: number } | null): OnTimeResult | null {
  if (!c.target || c.arrivedTs === null) return null;
  const delivery = timingOf(c.target, c.arrivedTs);
  const parts = partsOf(c, habits, rate);
  const w = c.trip.weather;
  const roadName = (w?.snowS ?? 0) >= DRIVER.onTime.wetS ? 'snow' : (w?.wetS ?? 0) >= DRIVER.onTime.wetS ? 'rain' : 'traffic or slow roads';
  const worst = parts ? causeValues(parts).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0] : undefined;
  const r: Omit<OnTimeResult, 'text'> = {
    loadId: c.trip.id, delivery, parts, roadName,
    pickup: c.pickupTarget && c.arrivedShipperTs !== null ? timingOf(c.pickupTarget, c.arrivedShipperTs) : null,
    verdict: delivery.outcome === 'late' ? worst?.[0] ?? null : null,
    pickupOnTime: parts?.shipperHeldS == null || parts.shipperLateS === null ? null
      : parts.shipperHeldS + parts.shipperLateS <= DRIVER.onTime.pickupSlackMin * 60,
  };
  return { ...r, text: textOf(r, c) };
}
