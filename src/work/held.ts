// A load past its delivery appointment is not delivered by the clock (owner, 2026-12-17: "as long as I'm on the route to
// delivery it should stay active"). When the only delivery time is the load's own appointment and it has passed, the
// trip is held open (its delivery moments stay ahead of now) until something says it ended: the Delivered time (bot or
// app), a time typed by hand, the Trip Logger seeing the truck leave the receiver's exact address, the next load
// starting, or `WORK.late.maxH` hours after the appointment (a load nobody ever closed must not stay live for ever). Pure.
import { WORK } from '../config';
import { momentTimes } from './anchors';
import type { Anchors, At } from './types';

const H = 3_600_000;

/** `nextStartTs`: when the next load (by start) begins, or null when there is none. */
export function heldOpen(a: Anchors, now: number, nextStartTs: number | null, c: { maxH: number; aheadMs: number } = WORK.late): Anchors {
  const depart = a.delivery.depart;
  const t = momentTimes(a);
  if (!t || !depart || depart.src !== 'board' || depart.ts > now || t[0] > now) return a;
  if (now - depart.ts > c.maxH * H) return a;
  if (nextStartTs !== null && nextStartTs <= now) return a;
  const ahead = now + c.aheadMs;
  // the arrival seen by the Trip Logger (or typed) stands: the truck is at the receiver; an appointment's does not
  const hold = (m: At | null): At | null => (m && m.src === 'board' && m.ts <= now ? { ts: ahead, src: 'board' } : m);
  return { ...a, delivery: { arrive: hold(a.delivery.arrive), depart: { ts: ahead, src: 'board' } }, held: true };
}

/** `heldOpen` for every load: each against the start of the load after it. `anchors` by load id. */
export function holdLate(anchors: ReadonlyMap<string, Anchors>, now: number): Map<string, Anchors> {
  const starts = [...anchors.values()].map((a) => momentTimes(a)?.[0] ?? null).filter((x): x is number => x !== null).sort((x, y) => x - y);
  const out = new Map<string, Anchors>();
  for (const [id, a] of anchors) {
    const t0 = momentTimes(a)?.[0] ?? null;
    const next = t0 === null ? null : starts.find((s) => s > t0) ?? null;
    out.set(id, heldOpen(a, now, next));
  }
  return out;
}
