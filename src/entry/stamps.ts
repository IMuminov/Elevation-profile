// Picked up / Delivered: which loads a tap applies to (pure), and how an undo works. Mirrors `stampCandidates` and
// `stampConflict` in the bot's src/stamp.js: a load with neither tap yet, whose pickup day is not more than 14 days
// ago, waits for "Picked up"; one that was picked up and not delivered, or is due today, waits for "Delivered", but a
// load the truck has moved on from comes last. A time that does not fit is asked about before it is saved.
import type { Load } from '../loads/api';
import { stopInstant } from '../loads/time';
import type { Outbox } from '../sync/outbox';

export type StampKind = 'pickedUp' | 'delivered';
export const STAMP_MAX_PAST_DAYS = 14;
/** A load whose delivery date is more than this many days ago is listed last for Delivered (the bot's STALE_DELIVERY_DAYS). */
export const STAMP_STALE_DELIVERY_DAYS = 2;
const DAY = 86_400_000;

const valid = (v: string | undefined): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const dayOf = (l: Load): number | null => stopInstant(l.pickup, 'start');
const sorted = <T>(a: T[], key: (x: T) => number): T[] => [...a].sort((x, y) => key(x) - key(y));

/** The loads a button applies to, in the order the bot lists them. */
export function stampCandidates(kind: StampKind, loads: readonly Load[], now: number): Load[] {
  const recent = (l: Load): boolean => { const d = dayOf(l); return d === null || d >= now - STAMP_MAX_PAST_DAYS * DAY; };
  const nearest = (l: Load): number => { const d = dayOf(l); return d === null ? Infinity : Math.abs(d - now); };
  const open = loads.filter((l) => !valid(l.deliveredAt) && !l.pending);
  if (kind === 'pickedUp') return sorted(open.filter((l) => !valid(l.pickedUpAt) && recent(l)), nearest);
  const tapped = sorted(open.filter((l) => valid(l.pickedUpAt)), (l) => -Date.parse(l.pickedUpAt ?? ''));
  const due = sorted(open.filter((l) => !valid(l.pickedUpAt) && recent(l) && dayOf(l) !== null && (dayOf(l) ?? 0) <= now + DAY / 2), nearest);
  // a load the truck has moved on from (another load picked up after it, or delivery date long past): last (owner, 2026-12-16)
  const lastPickup = Math.max(-Infinity, ...loads.filter((l) => valid(l.pickedUpAt)).map((l) => Date.parse(l.pickedUpAt ?? '')));
  const stale = (l: Load): boolean => {
    if (valid(l.pickedUpAt) && Date.parse(l.pickedUpAt) < lastPickup) return true;
    const d = stopInstant(l.delivery, 'start');
    return d !== null && d < now - STAMP_STALE_DELIVERY_DAYS * DAY;
  };
  const all = [...tapped, ...due];
  return [...all.filter((l) => !stale(l)), ...all.filter(stale)];
}

export interface StampConflict { load: Load; at: number; tapped: boolean }

/** Another load that happened between this load's pickup and `ts`: the time is most likely on the wrong load, or
 *  wrong. This load's pickup is its Picked up time (for Delivered), else its pickup appointment; the other's, its Picked
 *  up time, else its appointment. An appointment counts a day either way, so loads on the same day never warn. */
export function stampConflict(load: Load, kind: StampKind, ts: number, loads: readonly Load[]): StampConflict | null {
  const exact = kind === 'delivered' && valid(load.pickedUpAt);
  const from = exact ? Date.parse(load.pickedUpAt ?? '') : dayOf(load);
  if (from === null || !(ts > from)) return null;
  let best: StampConflict | null = null;
  for (const o of loads) {
    if (o.id === load.id || o.pending) continue;
    const tapped = valid(o.pickedUpAt);
    const at = tapped ? Date.parse(o.pickedUpAt ?? '') : dayOf(o);
    if (at === null) continue;
    const slack = tapped ? 0 : DAY;
    if (at > from + (exact ? 0 : DAY) + slack && at < ts - slack && (!best || at > best.at)) best = { load: o, at, tapped };
  }
  return best;
}

/** The two buttons for Today: the first load each applies to (or none). */
export function stampChoices(loads: readonly Load[], now: number): { kind: StampKind; load: Load }[] {
  const out: { kind: StampKind; load: Load }[] = [];
  const p = stampCandidates('pickedUp', loads, now)[0];
  const d = stampCandidates('delivered', loads, now)[0];
  if (p) out.push({ kind: 'pickedUp', load: p });
  if (d) out.push({ kind: 'delivered', load: d });
  return out;
}

export const stampPath = (loadId: string): string => `/loads/${encodeURIComponent(loadId)}/stamp`;

/** One tap: the time now. Answers the change's id, for the Undo. */
export function stampNow(outbox: Pick<Outbox, 'add'>, load: Pick<Load, 'id'>, kind: StampKind, now: Date): Promise<string> {
  return outbox.add('load.stamp', stampPath(load.id), { kind, at: now.toISOString() });
}

/** Undo: a stamp still waiting in the outbox is simply dropped; one already sent is cleared with `at: null`. */
export async function undoStamp(outbox: Pick<Outbox, 'changes' | 'discard' | 'add'>, changeId: string, load: Pick<Load, 'id'>, kind: StampKind): Promise<'discarded' | 'cleared'> {
  if (outbox.changes().some((c) => c.id === changeId && c.state === 'waiting')) {
    await outbox.discard(changeId);
    return 'discarded';
  }
  await outbox.add('load.stamp', stampPath(load.id), { kind, at: null });
  return 'cleared';
}

/** "2026-12-14" + "08:12" on the device's clock -> an ISO instant, or an error in plain words. */
export function readStampTime(date: string, time: string, now: Date): { ok: true; at: string } | { ok: false; error: string } {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? new Date(`${date}T${time}:00`) : null;
  if (!d || Number.isNaN(d.getTime())) return { ok: false, error: 'Pick a date and a time.' };
  if (d.getTime() > now.getTime() + 5 * 60_000) return { ok: false, error: 'That time has not happened yet.' };
  return { ok: true, at: d.toISOString() };
}

/** "Fri 8:12 AM" for a saved time. */
export function stampLabel(iso: string | undefined): string {
  if (!valid(iso)) return '';
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

export const STAMP_WORD: Record<StampKind, string> = { pickedUp: 'Picked up', delivered: 'Delivered' };
