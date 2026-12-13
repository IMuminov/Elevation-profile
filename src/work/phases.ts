// A trip's three phases and its status (docs/WEEKS_TRIPS_PLAN.md §3.1): pickup (on site at the shipper), loaded
// (driving to the receiver), delivery (on site at the receiver). Pure.
import { momentTimes } from './anchors';
import type { Anchors, Phase, PhaseKind, TimeSplit, TripStatus } from './types';

/** A time split with nothing known (no track). */
export const noTime = (): TimeSplit => ({ movingS: null, stoppedS: null, idleS: null, offS: null, unknownS: null, unrecordedS: null });

const KINDS: readonly PhaseKind[] = ['pickup', 'loaded', 'delivery'];

/** The three phases, touching, in order. The phase under way at `now` has no end yet. Empty for an undated trip. */
export function phasesOf(anchors: Anchors, now: number): Phase[] {
  const t = momentTimes(anchors);
  if (!t) return [];
  return KINDS.map((kind, i) => {
    const startTs = t[i]!;
    const end = t[i + 1]!;
    return { kind, startTs, endTs: startTs <= now && now < end ? null : end, time: noTime() };
  });
}

/** Where the trip stands at `now`. An undated trip is `booked`. */
export function statusOf(anchors: Anchors, now: number): TripStatus {
  const t = momentTimes(anchors);
  if (!t || now < t[0]) return 'booked';
  if (now < t[1]) return 'at-pickup';
  if (now < t[2]) return 'loaded';
  if (now < t[3]) return 'at-delivery';
  return 'closed';
}

/** The trip's start and end (arrived at the shipper, left the receiver); the end is null while the trip is under way. */
export function spanOf(anchors: Anchors, now: number): { startTs: number; endTs: number | null } | null {
  const t = momentTimes(anchors);
  if (!t) return null;
  return { startTs: t[0], endTs: t[0] <= now && now < t[3] ? null : t[3] };
}
