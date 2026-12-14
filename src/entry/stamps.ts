// Picked up / Delivered: which loads a tap applies to (pure), and how an undo works. Mirrors `stampCandidates` in the
// bot's src/stamp.js: a load with neither tap yet, whose pickup day is not more than 14 days ago, waits for "Picked up";
// one that was picked up and not delivered, or is due today, waits for "Delivered".
import type { Load } from '../loads/api';
import { stopInstant } from '../loads/time';
import type { Outbox } from '../sync/outbox';

export type StampKind = 'pickedUp' | 'delivered';
export const STAMP_MAX_PAST_DAYS = 14;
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
  return [...tapped, ...due];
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
