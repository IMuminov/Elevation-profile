// "Correct the pickup and delivery times" (docs/WEEKS_TRIPS_PLAN.md §9 Part 12, §3.1 first column): the four moments
// of a trip, each with the time used now and its source, and the recorded stops near it offered as choices. What the
// sheet saves is a hand correction (`TripEdit`), one moment at a time; each can be cleared. Pure.
import { WORK } from '../config';
import { wallToEpoch } from '../loads/time';
import type { Stop } from '../trip/types';
import type { EditMoment } from './editsStore';
import type { At, Gap, Trip, TripEdit } from './types';

export interface MomentChoice { ts: number; stop: Stop }
export interface CorrectionRow {
  key: EditMoment;
  label: string;
  /** The time used now and where it came from; null: no source has it. */
  current: At | null;
  /** The hand correction of this moment, when there is one. */
  corrected: number | null;
  /** Recorded stops near the moment: their start for an arrival, their end for a departure. */
  choices: MomentChoice[];
}

const LABELS: Record<EditMoment, string> = {
  pickupTs: 'Arrived at the shipper', pickupEndTs: 'Left the shipper', deliveryTs: 'Arrived at the receiver', deliveryEndTs: 'Left the receiver',
};
const KIND: Record<EditMoment, 'pickup' | 'delivery'> = { pickupTs: 'pickup', pickupEndTs: 'pickup', deliveryTs: 'delivery', deliveryEndTs: 'delivery' };
const ARRIVE: Record<EditMoment, boolean> = { pickupTs: true, pickupEndTs: false, deliveryTs: true, deliveryEndTs: false };

/** The recorded stops a trip's moments can be picked from: its own and those of the gaps on either side of it. */
export function stopsAround(t: Trip, gaps: readonly Gap[]): Stop[] {
  const seen = new Set<string>();
  const out: Stop[] = [];
  for (const s of [...t.stops, ...gaps.filter((g) => g.toTripId === t.id || g.fromTripId === t.id).flatMap((g) => g.stops)]) {
    const k = `${s.startTs}:${s.endTs}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out.sort((a, b) => a.startTs - b.startTs);
}

/**
 * The stops offered for one moment: within `WORK.corrections.nearH` of the time used now (any, when there is none),
 * the stop the Trip Logger matched to this load's pickup or delivery first, then the nearest; at most `choices`.
 */
export function choicesFor(key: EditMoment, current: number | null, stops: readonly Stop[], loadId: string): MomentChoice[] {
  const near = WORK.corrections.nearH * 3_600_000;
  const mine = (s: Stop): boolean => s.kind === KIND[key] && s.loadId === loadId;
  return stops
    .map((stop) => ({ ts: ARRIVE[key] ? stop.startTs : stop.endTs, stop }))
    .filter((c) => current === null || Math.abs(c.ts - current) <= near)
    .sort((a, b) => Number(mine(b.stop)) - Number(mine(a.stop)) || (current === null ? a.ts - b.ts : Math.abs(a.ts - current) - Math.abs(b.ts - current)))
    .slice(0, WORK.corrections.choices);
}

export function correctionRows(t: Trip, edit: TripEdit | null | undefined, stops: readonly Stop[]): CorrectionRow[] {
  const current: Record<EditMoment, At | null> = { pickupTs: t.pickup.arrive, pickupEndTs: t.pickup.depart, deliveryTs: t.delivery.arrive, deliveryEndTs: t.delivery.depart };
  return (Object.keys(LABELS) as EditMoment[]).map((key) => ({
    key, label: LABELS[key], current: current[key], corrected: edit?.[key] ?? null,
    choices: choicesFor(key, current[key]?.ts ?? null, stops, t.load.id),
  }));
}

const inputFmt = new Map<string, Intl.DateTimeFormat>();

/** An instant as a `datetime-local` value ('YYYY-MM-DDTHH:mm') on the clock of `zone`. */
export function toLocalInput(ts: number, zone: string = WORK.weekZone): string {
  let f = inputFmt.get(zone);
  if (!f) inputFmt.set(zone, (f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })));
  const v: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ts))) v[p.type] = p.value;
  return `${v.year}-${v.month}-${v.day}T${v.hour}:${v.minute}`;
}

/** A `datetime-local` value on the clock of `zone` back to an instant; null when it is empty or not a time. */
export function fromLocalInput(value: string, zone: string = WORK.weekZone): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) return null;
  const hh = Number(m[2]), mm = Number(m[3]);
  if (hh > 23 || mm > 59) return null;
  return wallToEpoch(m[1]!, hh * 60 + mm, zone);
}

const sameMinute = (a: number, b: number): boolean => Math.floor(a / 60_000) === Math.floor(b / 60_000);

/**
 * The correction the sheet saves: a moment whose box holds a time is corrected, unless the box still holds the time a
 * source (not a correction) gave it; an empty box has no correction. Null: nothing is corrected.
 */
export function editFromInputs(rows: readonly CorrectionRow[], values: Readonly<Partial<Record<EditMoment, number | null>>>): TripEdit | null {
  const out: TripEdit = { v: 1 };
  for (const r of rows) {
    const v = values[r.key] ?? null;
    if (v === null) continue;
    if (r.corrected === null && r.current !== null && sameMinute(v, r.current.ts)) continue;
    out[r.key] = v;
  }
  return Object.keys(out).length > 1 ? out : null;
}
