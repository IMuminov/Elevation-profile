// Fill-up ↔ stop (PLAN Part 5.1, pure). The bot's fill-up time has no zone: it is read in `tz` (the device's own zone
// when null) and a date-only fill-up is placed at midday and marked approximate.
import { TRIP } from '../config';
import { validZone, wallClock, type Fillup } from '../fuel/fillups';
import { wallToEpoch } from '../loads/time';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Step } from './steps';
import type { Stop } from './types';

/** The zone fill-up times are read in: one zone, null (this device's), or the zone of each local date (a trip that
 *  crosses time zones: the bot's times are local wall-clock times where the truck was). */
export type ZoneOf = string | null | ((date: string) => string | null);
export const zoneOn = (tz: ZoneOf, date: string): string | undefined => (typeof tz === 'function' ? tz(date) : tz) ?? undefined;

export interface FillupInstant { ts: number; /** false: only the date was given. */ exact: boolean }

/** The zone a fill-up's wall-clock time is on: its own (saved by the bot from its place), else `tz`'s for that date. */
const fillupZoneOn = (f: Pick<Fillup, 'tz'>, tz: ZoneOf, date: string): string | undefined => (validZone(f.tz) ? f.tz : zoneOn(tz, date));

/** When a fill-up happened, as epoch ms. Null when the bot's time is unreadable. */
export function fillupInstant(f: Pick<Fillup, 'when' | 'whenIsNow' | 'tz'>, tz: ZoneOf): FillupInstant | null {
  const w = wallClock(f);
  if (!w) return null;
  const exact = f.whenIsNow || /T\d{2}:\d{2}/.test(f.when);
  if (f.whenIsNow) return { ts: Date.parse(f.when), exact: true };
  const minutes = exact ? Number(w.slice(11, 13)) * 60 + Number(w.slice(14, 16)) : TRIP.link.dateOnlyHour * 60;
  return { ts: wallToEpoch(w.slice(0, 10), minutes, fillupZoneOn(f, tz, w.slice(0, 10))), exact };
}

export type LinkFlagKind = 'unlogged-fillup' | 'fillup-no-stop';
export interface LinkFlag { kind: LinkFlagKind; message: string; ts: number; fillupId?: string; stopStartTs?: number }

const fillupAt = (f: Fillup): LngLat | null => (f.location.lat !== null && f.location.lng !== null ? [f.location.lng, f.location.lat] : null);

/** The window a fill-up can fall in: ± the configured minutes, the whole local day when only the date is known. */
function windowOf(f: Fillup, inst: FillupInstant, tz: ZoneOf): [number, number] {
  if (inst.exact) { const w = TRIP.link.fillupWindowMin * 60_000; return [inst.ts - w, inst.ts + w]; }
  const day = wallClock(f)!.slice(0, 10);
  const start = wallToEpoch(day, 0, fillupZoneOn(f, tz, day));
  return [start, start + 86_400_000];
}

export interface FillupLinkResult { stops: Stop[]; flags: LinkFlag[]; linked: Map<string, number> }

/**
 * Marks the stop of each fill-up (kind 'fuel', `fillupId`) and raises the two flags. `fuelPlaces` are places known to be
 * fuel stops (OSM amenity=fuel with HGV, supplied by the caller); past fill-up places count too. `steps` tell whether the
 * track covers the time of a fill-up that has no stop.
 */
export function linkFillups(
  stops: readonly Stop[], fillups: readonly Fillup[], steps: readonly Step[], tz: ZoneOf, fuelPlaces: readonly LngLat[] = [],
): FillupLinkResult {
  const out = stops.map((s) => ({ ...s }));
  const flags: LinkFlag[] = [];
  const linked = new Map<string, number>();
  const used = new Set<number>();
  const L = TRIP.link;
  const ordered = [...fillups].map((f) => ({ f, inst: fillupInstant(f, tz) })).filter((x): x is { f: Fillup; inst: FillupInstant } => x.inst !== null)
    .sort((a, b) => a.inst.ts - b.inst.ts);

  for (const { f, inst } of ordered) {
    const [from, to] = windowOf(f, inst, tz);
    const at = fillupAt(f);
    let best = -1, bestScore = Infinity;
    out.forEach((s, i) => {
      if (used.has(i) || s.endTs < from || s.startTs > to) return;
      const dist = at ? haversine(at, [s.lng, s.lat]) : null;
      if (dist !== null && dist > L.fillupRadiusM) return;
      const gap = inst.ts < s.startTs ? s.startTs - inst.ts : inst.ts > s.endTs ? inst.ts - s.endTs : 0;
      const score = gap + (dist ?? 0) * 1000; // time first (ms), place breaks ties
      if (score < bestScore) { bestScore = score; best = i; }
    });
    if (best >= 0) {
      used.add(best);
      out[best] = { ...out[best]!, kind: 'fuel', fillupId: f.id };
      linked.set(f.id, best);
    } else if (steps.some((st) => st.t1 >= from && st.t0 <= to)) {
      flags.push({
        kind: 'fillup-no-stop', ts: inst.ts, fillupId: f.id,
        message: `Fill-up of ${Math.round(f.gallons * 10) / 10} gal has no stop at that time and place in the track: check the time and place.`,
      });
    }
  }

  const known: LngLat[] = [...fuelPlaces, ...ordered.map((x) => fillupAt(x.f)).filter((p): p is LngLat => p !== null)];
  out.forEach((s, i) => {
    const mins = (s.endTs - s.startTs) / 60_000;
    if (used.has(i) || s.fillupId || s.kind === 'fuel' || mins < L.fuelStopMinMin || mins > L.fuelStopMaxMin) return;
    if (known.some((p) => haversine(p, [s.lng, s.lat]) <= L.fillupRadiusM)) {
      flags.push({ kind: 'unlogged-fillup', ts: s.startTs, stopStartTs: s.startTs, message: `A ${Math.round(mins)} min stop at a fuel place has no fill-up logged: possible unlogged fill-up.` });
    }
  });
  return { stops: out, flags: flags.sort((a, b) => a.ts - b.ts), linked };
}
