// Between loads (docs/WEEKS_TRIPS_PLAN.md §3.2): the gaps from the end of one trip to the start of the next, the open
// one up to now, each cut at every Monday 00:00 of the week clock into pieces that belong to one week. Pure.
import { weekAt } from './clock';
import { noTime } from './phases';
import type { FuelShare, Gap, GapPiece } from './types';

/** A trip as the gaps see it: its start and its planned end (left the receiver), in trip order. */
export interface TripSpan { id: string; startTs: number; endTs: number }

/** Fuel with nothing known yet (filled in by the fuel allocation). */
export const noFuel = (): FuelShare => ({
  gal: null, usd: null, measuredShare: 0, method: null, pendingGal: 0, pendingUsd: 0,
  idleS: null, idleGal: null, idleUsd: null, intervalIds: [],
});

/** `gap` cut at every Monday 00:00 on the clock of `weekZone`. An open gap runs to `now`. A gap of no length has no pieces. */
export function piecesOf(gap: Pick<Gap, 'id' | 'startTs' | 'endTs'>, weekZone: string, now: number): GapPiece[] {
  const end = gap.endTs ?? Math.max(now, gap.startTs);
  const pieces: GapPiece[] = [];
  let t = gap.startTs;
  while (t < end) {
    const w = weekAt(t, weekZone);
    const pieceEnd = Math.min(end, w.endTs);
    pieces.push({ gapId: gap.id, weekKey: w.key, startTs: t, endTs: pieceEnd, emptyMiles: null, time: noTime(), fuel: noFuel() });
    t = pieceEnd;
  }
  return pieces;
}

/**
 * The gaps between `trips` (in order, not overlapping: see `orderLoads`) up to `now`. Nothing before the first trip's
 * start counts; no gap follows a trip still under way. The newest gap is open (`endTs` null): to the next booked trip
 * when there is one, else to nobody yet (`toTripId` null).
 */
export function gapsOf(trips: readonly TripSpan[], now: number, weekZone: string): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 0; i < trips.length; i++) {
    const from = trips[i]!;
    if (from.endTs > now) break;
    const next = trips[i + 1];
    const startTs = from.endTs;
    const endTs = next && next.startTs <= now ? Math.max(startTs, next.startTs) : null;
    const id = `gap:${from.id}`;
    gaps.push({ id, fromTripId: from.id, toTripId: next?.id ?? null, startTs, endTs, emptyMiles: null, stops: [], pieces: piecesOf({ id, startTs, endTs }, weekZone, now) });
    if (endTs === null) break;
  }
  return gaps;
}
