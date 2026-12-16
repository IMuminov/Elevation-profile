// The four moments of a trip (docs/WEEKS_TRIPS_PLAN.md §3.1): arrived at / left the shipper, arrived at / left the
// receiver. Owner, 2026-12-16: they come ONLY from what the owner gives: a time typed by hand (the trip's correction),
// the Picked up / Delivered time (bot or app), else the load's own appointment times as sent to the bot. Nothing is
// worked out from the Trip Logger's recording. Then made to run forward. Pure.
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { parseStopWhen, stopInstant, wallToEpoch } from '../loads/time';
import type { Anchors, At, Src, TripEdit } from './types';

/** Extra evidence that is not on the load itself. */
export interface AnchorExtras {
  /** The date ('YYYY-MM-DD') of the statement line that lists the load: read at noon on the week clock when the load has no dates. */
  statementDate?: string | null;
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

/** The four moments of `load`: the hand correction, else the Picked up / Delivered time, else the load's appointment. */
export function anchorsOf(load: Load, edit: TripEdit | null | undefined, extras: AnchorExtras = {}): Anchors {
  const statement = extras.statementDate && /^\d{4}-\d{2}-\d{2}$/.test(extras.statementDate)
    ? wallToEpoch(extras.statementDate, WORK.statementMinutes, WORK.weekZone) : null;

  const deliveryDepart = first(
    at(edit?.deliveryEndTs, 'override'),
    at(parsed(load.deliveredAt), 'button'),
    at(appointment(load.delivery, 'end'), 'board'),
    // A statement line has a pickup date only, so it stands in only for a load with no dates of its own.
    parseStopWhen(load.pickup?.when) ? null : at(statement, 'statement'),
  );
  const deliveryArrive = first(
    at(edit?.deliveryTs, 'override'),
    at(appointment(load.delivery, 'start'), 'board'),
    deliveryDepart,
  );
  const pickupDepart = first(
    at(edit?.pickupEndTs, 'override'),
    at(parsed(load.pickedUpAt), 'button'),
    at(appointment(load.pickup, 'end'), 'board'),
  );
  const pickupArrive = first(
    at(edit?.pickupTs, 'override'),
    at(appointment(load.pickup, 'start'), 'board'),
    pickupDepart,
  );

  const { moments, moved } = runForward([pickupArrive, pickupDepart, deliveryArrive, deliveryDepart]);
  const [pa, pd, da, dd] = moments as [At | null, At | null, At | null, At | null];
  return { pickup: { arrive: pa, depart: pd }, delivery: { arrive: da, depart: dd }, outOfOrder: moved, overlap: false };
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
