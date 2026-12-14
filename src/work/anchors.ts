// The four moments of a trip (docs/WEEKS_TRIPS_PLAN.md §3.1): arrived at / left the shipper, arrived at / left the
// receiver, each from the first source that has it (a hand correction, the bot's button, the Trip Logger, the load's
// own times), then made to run forward. Pure.
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { parseStopWhen, stopInstant, wallToEpoch } from '../loads/time';
import type { Stop } from '../trip/types';
import type { Anchors, At, Src, TripEdit } from './types';

/** Extra evidence that is not on the load itself. */
export interface AnchorExtras {
  /** The date ('YYYY-MM-DD') of the statement line that lists the load: read at noon on the week clock when the load has no dates. */
  statementDate?: string | null;
  /** How long the loaded miles take to drive (ms). Used only when nothing gives the shipper a time: the truck is then
   *  taken to have left the shipper that long before it arrived at the receiver (`assumed`), so the loaded driving is
   *  in the trip and not between loads (Part 13). */
  loadedDriveMs?: number | null;
  /** The last recorded instant (ms). A stop that runs to it may still be going on: it gives an arrival, never a
   *  departure (a truck parked at the shipper overnight has not left loaded). A shipper stop left long before the
   *  appointment is a drop visit (`Anchors.drop`). */
  recordedUntil?: number | null;
}

const at = (ts: number | null | undefined, src: Src): At | null => (typeof ts === 'number' && Number.isFinite(ts) ? { ts, src } : null);
const first = (...xs: (At | null)[]): At | null => xs.find((x) => x !== null) ?? null;
const parsed = (iso: string | undefined): number | null => { const t = Date.parse(iso ?? ''); return Number.isNaN(t) ? null : t; };

/** An appointment's start; its end is its last written time, else its start (a single time or a date alone has no end). */
function appointment(stop: Load['pickup'], edge: 'start' | 'end'): number | null {
  const w = parseStopWhen(stop?.when);
  if (!w) return null;
  return stopInstant(stop, edge === 'end' && w.minutes !== null ? 'end' : 'start');
}

/** The load's GPS stops of one kind, in time order (a load with several pickups: the first shipper, the last receiver). */
/** A stop the truck has left: it ends before the last recorded instant (less `openStopSlackS`). */
const left = (s: Stop | undefined, recordedUntil: number | null | undefined): Stop | undefined =>
  s && (recordedUntil == null || s.endTs < recordedUntil - WORK.openStopSlackS * 1000) ? s : undefined;

const gpsStops = (stops: readonly Stop[], loadId: string, kind: 'pickup' | 'delivery'): Stop[] =>
  stops.filter((s) => s.kind === kind && s.loadId === loadId).sort((a, b) => a.startTs - b.startTs);

/** Moves each moment up to the one before it when it is earlier; says whether any was moved. */
export function runForward(moments: (At | null)[]): { moments: (At | null)[]; moved: boolean } {
  let last = -Infinity;
  let moved = false;
  const out = moments.map((m) => {
    if (!m) return null;
    if (m.ts < last) { moved = true; return { ...m, ts: last }; }
    last = m.ts;
    return m;
  });
  return { moments: out, moved };
}

/** The four moments of `load` by the table of §3.1, row by row. */
export function anchorsOf(load: Load, stops: readonly Stop[], edit: TripEdit | null | undefined, extras: AnchorExtras = {}): Anchors {
  const pick = gpsStops(stops, load.id, 'pickup');
  const del = gpsStops(stops, load.id, 'delivery');
  const pickStop = pick[0];
  const delStop = del[del.length - 1];
  // The shipper stop. Still going on (the truck waits there): an arrival, no departure yet. Left more than
  // `pickupEarlyLeaveH` before the appointment: a drop visit (empty trailer dropped, rest at a truck stop nearby, back for
  // the loaded one), not the trip: the trip starts at the stop of the return, else at the appointment.
  const pickupStart = appointment(load.pickup, 'start');
  const pickLeft = left(pickStop, extras.recordedUntil);
  const early = !!pickLeft && pickupStart !== null && pickLeft.endTs < pickupStart - WORK.pickupEarlyLeaveH * 3_600_000;
  const drop = early && pickLeft ? { startTs: pickLeft.startTs, endTs: pickLeft.endTs } : null;
  const pickArrive = early ? undefined : pickStop;
  const pickDepart = early ? undefined : pickLeft;
  const delLeft = left(delStop, extras.recordedUntil);
  const statement = extras.statementDate && /^\d{4}-\d{2}-\d{2}$/.test(extras.statementDate)
    ? wallToEpoch(extras.statementDate, WORK.statementMinutes, WORK.weekZone) : null;

  const deliveryDepart = first(
    at(edit?.deliveryEndTs, 'override'),
    at(parsed(load.deliveredAt), 'button'),
    at(delLeft?.endTs, 'gps'),
    at(appointment(load.delivery, 'end'), 'board'),
    // A statement line has a pickup date only, so it stands in only for a load with no dates of its own.
    parseStopWhen(load.pickup?.when) ? null : at(statement, 'statement'),
  );
  const deliveryArrive = first(
    at(edit?.deliveryTs, 'override'),
    at(delStop?.startTs, 'gps'),
    at(appointment(load.delivery, 'start'), 'board'),
    deliveryDepart,
  );
  const drive = extras.loadedDriveMs;
  const pickupDepart = first(
    at(edit?.pickupEndTs, 'override'),
    at(parsed(load.pickedUpAt), 'button'),
    at(pickDepart?.endTs, 'gps'),
    at(appointment(load.pickup, 'end'), 'board'),
    deliveryArrive && typeof drive === 'number' && drive > 0 ? at(deliveryArrive.ts - drive, 'assumed') : null,
  );
  const pickupArrive = first(
    at(edit?.pickupTs, 'override'),
    at(pickArrive?.startTs, 'gps'),
    at(appointment(load.pickup, 'start'), 'board'),
    pickupDepart,
  );

  const { moments, moved } = runForward([pickupArrive, pickupDepart, deliveryArrive, deliveryDepart]);
  const [pa, pd, da, dd] = moments as [At | null, At | null, At | null, At | null];
  return { pickup: { arrive: pa, depart: pd }, delivery: { arrive: da, depart: dd }, outOfOrder: moved, overlap: false, drop };
}

/** The four moments in order, as instants. A moment no source has takes the one before it (its phase is then empty), or the one after it at the start. Null: the load has no moment at all (undated). */
export function momentTimes(a: Anchors): [number, number, number, number] | null {
  const raw = [a.pickup.arrive, a.pickup.depart, a.delivery.arrive, a.delivery.depart].map((m) => m?.ts ?? null);
  const firstKnown = raw.find((t): t is number => t !== null);
  if (firstKnown === undefined) return null;
  let last = firstKnown;
  const out = raw.map((t) => { if (t !== null) last = t; return last; });
  return out as [number, number, number, number];
}

/** True when the trip has no moment at all. */
export const isUndated = (a: Anchors): boolean => momentTimes(a) === null;
