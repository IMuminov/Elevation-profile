// The fill-up intervals as the work model sees them (docs/WEEKS_TRIPS_PLAN.md §4.4). A closed interval runs between two
// full fill-ups: the later one's gallons (plus the partial and split receipts folded into it) were burned in it, and its
// dollars are what those receipts cost. After the newest full fill-up is the open stretch (pending); before the first
// one, the time nothing measures (estimate). Pure.
import type { Fillup } from '../fuel/fillups';
import { fillupInstant, type ZoneOf } from '../trip/fillupLink';
import { fillupIntervals, isPartial, type FillupInterval } from '../trip/intervals';

export interface ClosedInterval {
  /** `<from fill-up id>><to fill-up id>`, as `limitToPicked` keys them. */
  id: string;
  fromTs: number; toTs: number;
  gal: number; usd: number;
  /** The fill-ups whose gallons and dollars these are: every receipt after the earlier full fill-up up to the later one. */
  fillupIds: string[];
  /** The source interval (trip miles, engine hours, MPG, flags). */
  src: FillupInterval;
}

/** The time after the newest full fill-up (pending) or before the first one (estimate), priced at one fill-up's price. */
export interface Stretch { fromTs: number | null; toTs: number | null; pricePerGal: number | null; kind: 'pending' | 'estimate' }

export interface FuelTimeline {
  closed: ClosedInterval[];
  /** Before the first full fill-up: from nothing to it. Null without any fill-up. */ before: Stretch | null;
  /** After the newest full fill-up (or the whole time without a fill-up). */ open: Stretch;
}

/**
 * The closed intervals of `fillups` (`fillupIntervals`, no track: miles, engine hours and gallons are the dash's and the
 * receipts'), with their dollars, and the stretches around them. `tz` is the zone of a fill-up time without its own.
 */
export function fuelTimeline(fillups: readonly Fillup[], tz: ZoneOf, swaps?: readonly number[]): FuelTimeline {
  const timed = fillups.map((f) => ({ f, ts: fillupInstant(f, tz)?.ts ?? null }))
    .filter((x): x is { f: Fillup; ts: number } => x.ts !== null).sort((a, b) => a.ts - b.ts);
  const closed = fillupIntervals(fillups, [], tz, swaps).map((i): ClosedInterval => {
    // the receipts after the earlier full fill-up up to the later one: the later one, its partials, a split first receipt
    const own = timed.filter((x) => x.ts > i.fromTs && x.ts <= i.toTs);
    return {
      id: `${i.fromFillupId}>${i.toFillupId}`, fromTs: i.fromTs, toTs: i.toTs,
      gal: own.reduce((t, x) => t + x.f.gallons, 0), usd: own.reduce((t, x) => t + x.f.totalUsd, 0),
      fillupIds: own.map((x) => x.f.id), src: i,
    };
  });
  const price = (x: { f: Fillup } | undefined): number | null => (x ? x.f.pricePerGal : null);
  const fulls = timed.filter((x) => !isPartial(x.f));
  const first = closed[0], last = closed[closed.length - 1];
  // with one full fill-up and no interval yet, it starts the open stretch; with none, everything is open
  const openFrom = last ? last.toTs : fulls[0]?.ts ?? null;
  return {
    closed,
    before: first ? { fromTs: null, toTs: first.fromTs, pricePerGal: price(timed[0]), kind: 'estimate' }
      : openFrom !== null ? { fromTs: null, toTs: openFrom, pricePerGal: price(timed[0]), kind: 'estimate' } : null,
    open: { fromTs: openFrom, toTs: null, pricePerGal: price(timed[timed.length - 1]), kind: 'pending' },
  };
}
