// Made-up habits and loads for the lateness, prediction and facts tests. No figure here is anyone's.
import { learnHabits, type DriverInput } from '../../../src/driver/build';
import type { LoadCase } from '../../../src/driver/cases';
import { targetOf } from '../../../src/driver/loadBand';
import type { Habit, Habits } from '../../../src/driver/types';
import { H, LIMITS, load, loadStop, row, speed, stop, T0, track, trip } from './kit';

export const habitOf = (value: number | null, loads = 3): Habit => ({ value, average: value, loads });

/** 20 m/s everywhere, 1 h at the shipper, 360 s of truck stops per driving hour, no quick stops, no rests needed. */
export function habits(): Habits {
  const h = learnHabits([], { now: T0 });
  h.speed.moving = habitOf(20);
  h.speed.cruiseBlendedMps = 25;
  h.facility.shipper.service = habitOf(3600);
  h.facility.receiver.service = habitOf(1800);
  h.stops.pushedStopSPerDrivingHour = habitOf(360);
  h.rests.longestRestFreeS = 100 * 3600;
  return h;
}
export const RATE = { perHourS: 360 };

/** 720 km: 10 h of usual driving, 1 h of stops, so 11 h on the road. Appointment 14:00 UTC, delivery 12 h after the usual leaving. */
export const APPT = Date.parse('2026-03-02T14:00:00Z');
export function lateCase(o: { shipperArrive?: number; leftAfterH?: number; movingH?: number; stoppedH?: number; delivery?: string; apptTs?: number | null } = {}): LoadCase {
  const left = APPT + (o.leftAfterH ?? 1) * H, moving = (o.movingH ?? 10) * 3600, stopped = (o.stoppedH ?? 1) * 3600;
  const arrived = left + (moving + stopped) * 1000;
  const l = load({ pickup: loadStop('03/02/2026 08:00'), delivery: loadStop(o.delivery ?? '03/02/2026 20:00') });
  const r = row('L1', {
    legStartTs: left, legEndTs: arrived, endTs: arrived, drivingS: moving,
    speed: speed({ all: { distanceM: 720_000, movingS: moving }, context: { facility: { distanceM: 0, movingS: 0 }, urban: { distanceM: 0, movingS: 0 }, open: { distanceM: 720_000, movingS: moving } } }),
  });
  return {
    trip: trip({ load: l, status: 'closed', weather: null }), row: r, label: null, target: targetOf(l.delivery), arrivedTs: arrived,
    pickupTarget: targetOf(l.pickup), apptTs: o.apptTs === undefined ? APPT : o.apptTs, arrivedShipperTs: o.shipperArrive ?? APPT, leftTs: left,
    shipperPin: null, holeS: 0, holeM: 0, movingS: moving, roadStoppedS: stopped,
  };
}

const at = (ts: number) => ({ ts, src: 'gps' as const });

/** `n` loads two days apart, 300 miles at 60 mph; `over` changes the driving of one of them. */
export function history(n: number, over: { index: number; mph: number } | null = null): DriverInput {
  const made = Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2026, 2, 2 + i * 2));
    const day = `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/2026`;
    const left = d.getTime() + 16 * H;
    const mph = over?.index === i ? over.mph : 60;
    const minutes = Math.round((300 / mph) * 60);
    const samples = track([[minutes, mph]], left);
    const arrived = left + minutes * 60_000;
    const t = trip({
      id: `L${i}`, status: 'closed', load: load({ id: `L${i}`, pickup: loadStop(`${day} 08:00`), delivery: loadStop(`${day} 18:00`), miles: { deadhead: null, loaded: 300, total: null } }),
      pickup: { arrive: at(left - 2 * H), depart: at(left) }, delivery: { arrive: at(arrived), depart: at(arrived + H) },
      miles: { loaded: null, gps: 300, coverage: 1 }, startTs: left - 2 * H, endTs: arrived + H, weekKey: `w${i}`,
      weight: { cargoLb: { v: 1000, src: 'board', est: false }, grossLb: { v: 2000, src: 'board', est: false } },
      stops: [stop(left - 2 * H, left, { engineSource: 'sensor', onS: 3600, offS: 3600 })], weather: null,
    });
    return { t, samples };
  });
  return {
    model: { trips: made.map((m) => m.t), gaps: [], profiles: {}, track: { samples: made.flatMap((m) => m.samples), segments: [] } },
    facts: [], enrich: {}, truckStops: [], fillups: [], bands: LIMITS, now: Date.UTC(2026, 2, 2 + n * 2 + 2),
  };
}
