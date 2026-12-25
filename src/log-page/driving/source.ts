// The road view's figures from what the app keeps already: the day facts, the loads' places, the listed truck stops,
// and the raw days still on this device for pulling away.
import { HABITS } from '../../config';
import { habitDays } from '../../habits/days';
import { recordedView, usualView, type HabitsView } from '../../habits/dayView';
import { launchesOf } from '../../habits/launches';
import { placeName, topPlaces, type KnownPlace } from '../../habits/places';
import { median, trendsOf, usualDay } from '../../habits/usual';
import type { Load, Stop as LoadStop } from '../../loads/api';
import { placeOf } from '../../loads/summary';
import type { TruckStop } from '../../stops/truckStops';
import type { LoadPlace, LoadPlaces } from '../../trip/loadLink';
import type { TripStore } from '../../trip/tripStore';
import type { LngLat } from '../../types';
import type { DayFacts } from '../../work/dayFacts';
import { withoutOffTruck, type Span } from '../../work/offTruck';
import { factsOnPlace } from '../../work/zones';

export interface HabitDeps {
  facts(): readonly DayFacts[];
  loads(): readonly Load[];
  places(): readonly LoadPlaces[];
  offTruck(): readonly Span[];
  /** The listed Pilot and Flying J stops. */ truckStops(): Promise<TruckStop[]>;
  raw: Pick<TripStore, 'list' | 'get'>;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?(): number;
  subscribe(fn: () => void): void;
}
export interface HabitSource {
  view(): HabitsView;
  /** Reads what the first view does without (truck stops, pulling away); `changed` after each. */ more(): Promise<void>;
  subscribe(fn: () => void): void;
}

/** The shippers and receivers whose exact address is known. */
export function knownPlaces(loads: readonly Load[], places: readonly LoadPlaces[]): KnownPlace[] {
  const by = new Map(loads.map((l) => [l.id, l]));
  const one = (s: LoadStop | null | undefined, p: LoadPlace): KnownPlace[] => {
    const street = s?.street?.trim(), city = placeOf(s)?.city;
    return p.at && (p.precision ?? null) === 'street' && street && city ? [{ at: p.at, name: street, city }] : [];
  };
  return places.flatMap((p) => { const l = by.get(p.loadId); return l ? [...one(l.pickup, p.pickup), ...one(l.delivery, p.delivery)] : []; });
}

type Launches = Record<string, { n: number; s: number[] }>;
function readLaunches(st: Pick<Storage, 'getItem'> | null): Launches {
  try {
    const x: unknown = JSON.parse(st?.getItem(HABITS.launch.storageKey) ?? '{}'), out: Launches = {};
    if (typeof x !== 'object' || x === null) return out;
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      const o = v as { n?: unknown; s?: unknown } | null;
      if (o && typeof o.n === 'number' && Array.isArray(o.s)) out[k] = { n: o.n, s: o.s.filter((y): y is number => typeof y === 'number') };
    }
    return out;
  } catch { return {}; }
}

export function createHabitSource(d: HabitDeps): HabitSource {
  const now = d.now ?? Date.now, st = d.storage === undefined ? localStorage : d.storage;
  const subs = new Set<() => void>();
  const emit = (): void => { for (const f of [...subs]) f(); };
  let stops: TruckStop[] = [];
  let launches = readLaunches(st);
  let made: { facts: readonly DayFacts[]; view: HabitsView; at: number } | null = null;
  const reset = (): void => { made = null; emit(); };
  d.subscribe(reset);

  function build(): HabitsView {
    const t = now();
    // nothing on the page looks further back than the places do
    const from = new Date(t - (HABITS.placeDays + 2) * 86_400_000).toISOString().slice(0, 10);
    const { days, stays } = habitDays(factsOnPlace(withoutOffTruck(d.facts().filter((f) => f.date >= from), d.offTruck())), t);
    const known = knownPlaces(d.loads(), d.places());
    const name = (p: LngLat) => placeName(p, known, stops);
    const usual = usualDay(days, t), s = Object.values(launches).flatMap((x) => x.s);
    const shown = days.slice(-HABITS.dayShields).reverse().map((x) => recordedView(x, stays, name));
    return {
      days: [...(usual ? [usualView(usual)] : []), ...shown], usual, trends: trendsOf(days, t),
      places: topPlaces(stays, t - HABITS.placeDays * 86_400_000, name), launchS: s.length >= HABITS.launch.minCount ? median(s) : null,
    };
  }

  /** The newest raw days, one at a time: they are megabytes each, so what is read is kept by its number of points. */
  async function readRaw(): Promise<void> {
    const have = (await d.raw.list()).slice(0, HABITS.launch.days), next: Launches = {};
    const off = d.offTruck();
    for (const x of have) {
      const kept = launches[x.key];
      if (kept?.n === x.points) { next[x.key] = kept; continue; }
      const day = await d.raw.get(x.deviceId, x.date).catch(() => null);
      if (day) next[x.key] = { n: x.points, s: launchesOf(day.points.filter((p) => !off.some((o) => p.ts >= o.fromTs && p.ts < o.toTs))) };
      await new Promise((ok) => { setTimeout(ok, 0); }); // the page stays smooth between two days
    }
    if (JSON.stringify(next) === JSON.stringify(launches)) return;
    launches = next;
    try { st?.setItem(HABITS.launch.storageKey, JSON.stringify(next)); } catch { /* storage full: read again next time */ }
    reset();
  }

  return {
    view() {
      const facts = d.facts();
      if (!made || made.facts !== facts || now() - made.at > 60_000) made = { facts, view: build(), at: now() };
      return made.view;
    },
    async more() {
      // without the list the places keep their addresses, and the rest of the page does not need it
      if (!stops.length) await d.truckStops().then((x) => { stops = x; reset(); }, () => undefined);
      await readRaw().catch(() => undefined);
    },
    subscribe(fn) { subs.add(fn); },
  };
}
