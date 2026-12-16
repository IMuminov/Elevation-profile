// The outbox's list of changes: pure functions (PLAN §8).
import { SYNC } from '../config';
import type { Change } from './types';

export function enqueue(q: Change[], c: Change): Change[] {
  return [...q, c];
}

/** The next change to send: the oldest `waiting` one. Refused ones do not block the rest. */
export function next(q: Change[]): Change | null {
  return q.find((c) => c.state === 'waiting') ?? null;
}

export type Outcome = { kind: 'sent' } | { kind: 'retry' } | { kind: 'login' } | { kind: 'refused'; message: string };

/** HTTP result → outcome: no answer, 5xx, 408, 429 → retry; 401 → login; any other 4xx → refused; 2xx → sent. */
export function outcomeOf(status: number | null, message: string): Outcome {
  if (status === null || status >= 500 || status === 408 || status === 429) return { kind: 'retry' };
  if (status === 401) return { kind: 'login' };
  if (status >= 200 && status < 300) return { kind: 'sent' };
  return { kind: 'refused', message: message || 'The bot did not accept this change.' };
}

/** sent → removed; retry / login → one more try; refused → kept with the bot's message. */
export function settle(q: Change[], id: string, o: Outcome): Change[] {
  if (o.kind === 'sent') return q.filter((c) => c.id !== id);
  return q.map((c) => {
    if (c.id !== id) return c;
    if (o.kind === 'refused') return { ...c, tries: c.tries + 1, state: 'refused', message: o.message };
    return { ...c, tries: c.tries + 1 };
  });
}

export function discard(q: Change[], id: string): Change[] {
  return q.filter((c) => c.id !== id);
}

/** A refused change goes back to waiting (after the owner pressed Try again). */
export function reopen(q: Change[], id: string): Change[] {
  return q.map((c) => (c.id === id && c.state === 'refused' ? { ...c, state: 'waiting', message: undefined } : c));
}

const fuelupId = (c: Change): string | null => {
  if (c.kind === 'fuelup.add') return typeof (c.body as { id?: unknown } | null)?.id === 'string' ? (c.body as { id: string }).id : null;
  if (c.kind === 'fuelup.delete') return /^\/fuelups\/([^/]+)\/delete$/.exec(c.path)?.[1] ?? null;
  return null;
};

/**
 * A delete of a fill-up whose add was never tried removes both (the bot never has to hear of it). An add that is being
 * sent (`sending`) or was tried before (it may have reached the bot although no answer came back) is kept, and so is
 * the delete: the bot answers a delete of an unknown fill-up with 200, so sending both is always safe.
 */
export function compact(q: Change[], sending: string | null = null): Change[] {
  const drop = new Set<string>();
  for (const del of q) {
    if (del.kind !== 'fuelup.delete' || del.state !== 'waiting') continue;
    const id = fuelupId(del);
    const add = q.find((c) => c.kind === 'fuelup.add' && c.state === 'waiting' && c.tries === 0 && c.id !== sending && fuelupId(c) === id && c.createdAt <= del.createdAt);
    if (id && add) { drop.add(add.id); drop.add(del.id); }
  }
  return q.filter((c) => !drop.has(c.id));
}

/** How long to wait before the next try: 0, 5 s, 15 s, 60 s, then 60 s. */
export function backoffMs(tries: number): number {
  const t = SYNC.backoffMs;
  return t[Math.min(Math.max(0, tries), t.length - 1)] ?? 0;
}
