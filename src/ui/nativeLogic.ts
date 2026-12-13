import { NATIVE } from '../config';

/** Pure helpers behind the native-feeling UI kit, so the gestures and history rules are unit-tested. */

/** An edge swipe goes back when it starts at the left edge, travels far enough, and is more across than down. */
export function isEdgeSwipeBack(startX: number, dx: number, dy: number): boolean {
  return startX >= 0 && startX < NATIVE.edgeSwipeStartPx && dx > NATIVE.edgeSwipeMinPx && Math.abs(dx) > Math.abs(dy);
}

/**
 * A side swipe across a page: 1 = the finger went right to left (the next one), -1 = left to right (the previous one),
 * 0 = not a page swipe (too short, too slow, or more down than across).
 */
export function pageSwipeStep(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  if (!(ms >= 0 && ms <= NATIVE.pageSwipeMaxMs)) return 0;
  if (Math.abs(dx) < NATIVE.pageSwipeMinPx || Math.abs(dx) < NATIVE.pageSwipeRatio * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/** A sheet drag closes it past the distance, or when flicked down fast enough. */
export function shouldDismissSheet(dy: number, velocityPxPerMs: number): boolean {
  return dy > NATIVE.sheetDismissPx || (dy > 24 && velocityPxPerMs > NATIVE.sheetDismissVelocity);
}

/**
 * How many screens a stack of `depth` pushed screens must drop when the browser moves to history entry `target`
 * (0 = the page itself). Going forward never re-creates screens, so it drops none.
 */
export function popsFor(depth: number, target: number): number {
  return Math.max(0, depth - Math.max(0, target));
}

/** The stack depth recorded in a history state for stack `id`; any other state means "back at the page" (0). */
export function depthOfState(state: unknown, id: string): number {
  if (typeof state !== 'object' || state === null) return 0;
  const s = state as { epStack?: unknown; depth?: unknown; stacks?: unknown };
  if (s.epStack === id && typeof s.depth === 'number') return s.depth;
  // a stack inside another one's screen (Weeks → Data → Recorded days on a wide screen: the day pane has its own):
  // the entry keeps the depths of the stacks it was pushed over, so going back in the inner one leaves the outer as is
  if (typeof s.stacks === 'object' && s.stacks !== null) {
    const d = (s.stacks as Record<string, unknown>)[id];
    if (typeof d === 'number') return d;
  }
  return 0;
}

/** The history state of a push: stack `id` at `depth`, over the depths the current entry records for the other stacks. */
export function pushState(current: unknown, id: string, depth: number): { epStack: string; depth: number; stacks: Record<string, number> } {
  const stacks: Record<string, number> = {};
  if (typeof current === 'object' && current !== null) {
    const c = current as { epStack?: unknown; depth?: unknown; stacks?: unknown };
    if (typeof c.stacks === 'object' && c.stacks !== null) {
      for (const [k, v] of Object.entries(c.stacks as Record<string, unknown>)) if (typeof v === 'number') stacks[k] = v;
    }
    if (typeof c.epStack === 'string' && typeof c.depth === 'number') stacks[c.epStack] = c.depth;
  }
  stacks[id] = depth;
  return { epStack: id, depth, stacks };
}

/** The share of each value in a stacked bar, in percent. Negative and non-finite values count as 0; all zero gives zeros. */
export function barShares(values: readonly number[]): number[] {
  const v = values.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const total = v.reduce((a, b) => a + b, 0);
  return total > 0 ? v.map((x) => (x / total) * 100) : v.map(() => 0);
}

/** Reads a remembered segment: only a value in `allowed` is accepted, anything else (or a broken store) gives `fallback`. */
export function readSegment<T extends string>(storage: Pick<Storage, 'getItem'> | null, key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = storage?.getItem(NATIVE.segmentKeyPrefix + key) ?? null;
    return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeSegment(storage: Pick<Storage, 'setItem'> | null, key: string, value: string): void {
  try {
    storage?.setItem(NATIVE.segmentKeyPrefix + key, value);
  } catch {
    /* storage unavailable: the segment just is not remembered */
  }
}
