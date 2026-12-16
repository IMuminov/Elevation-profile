// GPS into trips with no hand work (docs/WEEKS_TRIPS_PLAN.md §5.2). Started with the app and on every bot read:
//   1. the bot's days from the first trip's start to today that have no facts here, or whose facts were made from fewer
//      rows than the bot now has: read the raw day (the copy on this device when it is whole, else the bot's), prepare
//      it, keep its facts. Newest first, at most `WORK.pipeline.daysPerRun` days a run, one at a time (the model is
//      rebuilt as each day's facts are kept); while days are left the next run follows straight away;
//   2. raw copies (from the bot) older than the newest `WORK.pipeline.keepRawDays` days are dropped once they have facts;
//   Before a raw day is read, the bot's copy of its facts is used when it was made from as many rows (Part 10): a
//   device that never read a raw day still shows the trips;
//   3. the loads' pickup and delivery addresses near the recorded days are looked up (`buildLoadPlaces`, with a cache
//      kept between visits), so the recorded stops match the loads.
// A chip shows the progress ("Reading Dec 9 from the truck phone · 3 of 7 days"). Skipped when the browser asks to
// save data; the chip then offers "Read now". Every dependency is injected.
import { WORK } from '../config';
import type { Load } from '../loads/api';
import type { BotDayInfo } from '../trip/parse';
import { buildLoadPlaces, relevantLoads, type GeoCache, type Search } from '../trip/loadPlaces';
import type { LoadPlaces } from '../trip/link';
import type { DayData } from '../trip/tripData';
import type { DaySummary, RecordedDay } from '../trip/types';
import { anchorsOf, momentTimes } from './anchors';
import { addDays } from './clock';
import type { RemoteFacts } from './botWork';
import { factsOf, type DayFacts } from './dayFacts';

export interface PipelineDeps {
  /** The bot's day list; null when not logged in (nothing to read). */
  botDays(): Promise<BotDayInfo[]> | null;
  botDay(date: string, device: string): Promise<RecordedDay>;
  /** The zone `botDays` and `botDay` cut days in. Facts and raw copies cut in another zone (an older version cut days
   *  in the device's own) are read again: two days cut on different clocks overlap or leave a hole between them. */
  zone?: string;
  facts: { all(): Promise<readonly DayFacts[]>; put(f: DayFacts): Promise<void> };
  /** The facts the bot keeps (Part 10): read before a raw day is; none, or a call that fails: raw days only. */
  remote?: { list(): Promise<RemoteFacts[]>; get(device: string, date: string): Promise<DayFacts | null> };
  /** The raw days kept on this device (`TripStore`). */
  raw: { list(): Promise<DaySummary[]>; get(deviceId: string, date: string): Promise<RecordedDay | null>; save(days: readonly RecordedDay[]): Promise<unknown>; remove(key: string): Promise<void> };
  prepare(day: RecordedDay): DayData;
  loads(): readonly Load[];
  search: Search;
  /** Query → place; `saveGeo` is called after new lookups so the cache outlives the visit. */
  geo: GeoCache;
  saveGeo?(): void;
  /** Today's date on the clock the bot lists days in. */
  today(): string;
  /** A date on the same clock. */
  dateOf(ts: number): string;
  saveData?(): boolean;
  now?(): number;
  /** Waits between rounds of address lookups (tests: at once). */
  wait?(ms: number): Promise<void>;
}

export type PipelineState = 'idle' | 'reading' | 'paused' | 'done';
export interface PipelineStatus { state: PipelineState; text: string; done: number; total: number }

export interface Pipeline {
  /** One pass (§5.2). `force`: also when the browser saves data and within `minIntervalMs` of the last. Resolves to the days read. */
  run(force?: boolean): Promise<number>;
  status(): PipelineStatus;
  /** The loads' places found so far. */
  places(): readonly LoadPlaces[];
  subscribe(fn: () => void): () => void;
}

/** The bot's day for each date (the device with the most points), when it is in [from, to] and has no facts made from as many rows. Newest first. */
export function daysToRead(bot: readonly BotDayInfo[], facts: readonly DayFacts[], from: string, to: string, zone: string | null = null): BotDayInfo[] {
  const best = new Map<string, BotDayInfo>();
  for (const b of bot) {
    if (b.date < from || b.date > to || b.points <= 0) continue;
    const x = best.get(b.date);
    if (!x || b.points > x.points) best.set(b.date, b);
  }
  const rows = new Map<string, number>();
  // facts of a day cut on another clock are not this day's
  for (const f of facts) if (zone === null || f.tz === zone) rows.set(f.date, Math.max(rows.get(f.date) ?? 0, f.rows));
  return [...best.values()].filter((b) => (rows.get(b.date) ?? -1) < b.points).sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Recent days the bot has (from `from`, within the newest `keep` days up to `today`) with no copy saved on this device,
 * newest first. A day's facts can come from another device (the bot keeps them), and then its copy was never saved
 * here; but Weeks → Data → Recorded days lists the copies saved on this device, so the phone and the website listed
 * different days. Fetching these keeps the same recent days on every device. Pure.
 */
export function rawToFetch(bot: readonly BotDayInfo[], raw: readonly DaySummary[], from: string, today: string, keep: number = WORK.pipeline.keepRawDays): BotDayInfo[] {
  const oldest = addDays(today, -(keep - 1));
  const lo = from > oldest ? from : oldest;
  const have = new Set(raw.filter((d) => d.points > 0).map((d) => `${d.deviceId}\u0001${d.date}`));
  const best = new Map<string, BotDayInfo>();
  for (const b of bot) {
    if (b.date < lo || b.date > today || b.points <= 0) continue;
    const x = best.get(b.date);
    if (!x || b.points > x.points) best.set(b.date, b);
  }
  return [...best.values()].filter((b) => !have.has(`${b.device}\u0001${b.date}`)).sort((a, b) => b.date.localeCompare(a.date));
}

/** Raw copies from the bot that are older than the newest `keep` days and have facts: dropped (the bot keeps them). */
export function rawToDrop(raw: readonly DaySummary[], facts: readonly DayFacts[], today: string, keep: number = WORK.pipeline.keepRawDays): string[] {
  const oldest = addDays(today, -(keep - 1));
  const have = new Set(facts.map((f) => `${f.deviceId}\u0001${f.date}`));
  return raw.filter((d) => d.source === 'bot' && d.date < oldest && have.has(`${d.deviceId}\u0001${d.date}`)).map((d) => d.key);
}

/** The first trip's start without the track: the earliest first moment of any load (−1 day: the truck can arrive early). */
export function firstTripTs(loads: readonly Load[]): number | null {
  let first: number | null = null;
  for (const l of loads) {
    const t = momentTimes(anchorsOf(l, null));
    if (t && (first === null || t[0] < first)) first = t[0];
  }
  return first === null ? null : first - 86_400_000;
}

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Reading Dec 9 from the truck phone · 3 of 7 days". */
export const readingText = (date: string, n: number, total: number): string =>
  `Reading ${SHORT.format(new Date(`${date}T12:00:00Z`))} from the truck phone · ${n} of ${total} day${total === 1 ? '' : 's'}`;
export const LOOKING_TEXT = 'Looking up the load addresses';
export const PAUSED_TEXT = 'Saving data: the truck phone’s days are not read';

export function createPipeline(deps: PipelineDeps): Pipeline {
  const now = deps.now ?? Date.now;
  const subs = new Set<() => void>();
  let st: PipelineStatus = { state: 'idle', text: '', done: 0, total: 0 };
  let places: LoadPlaces[] = [];
  let running: Promise<number> | null = null;
  let last = -Infinity;
  /** Days read by the runs that follow one another, for the chip's "3 of 7"; none is read twice in one chain. */
  let chainDone = 0;
  const chainSeen = new Set<string>();
  const set = (s: PipelineStatus): void => { st = s; for (const fn of [...subs]) fn(); };

  /** The bot's facts of the day when made from at least as many rows as the bot now has, else null. */
  async function remoteDay(b: BotDayInfo, remote: readonly RemoteFacts[]): Promise<DayFacts | null> {
    if (!deps.remote || !remote.some((r) => r.device === b.device && r.date === b.date && r.rows >= b.points)) return null;
    const f = await deps.remote.get(b.device, b.date).catch(() => null);
    if (!f || f.date !== b.date || f.deviceId !== b.device || f.rows < b.points) return null;
    if (deps.zone && f.tz !== deps.zone) return null;
    await deps.facts.put(f);
    return f;
  }

  async function readDay(b: BotDayInfo, raw: readonly DaySummary[], keepFrom: string, remote: readonly RemoteFacts[]): Promise<DayFacts> {
    const kept = await remoteDay(b, remote);
    if (kept) {
      // the facts were worked out on another device; a recent day still gets its copy here, or Weeks → Data →
      // Recorded days on this device would miss it while the other device lists it
      if (b.date >= keepFrom && !raw.some((d) => d.date === b.date && d.deviceId === b.device && d.points > 0)) await deps.raw.save([await deps.botDay(b.date, b.device)]);
      return kept;
    }
    const local = raw.find((d) => d.date === b.date && d.deviceId === b.device && d.points >= b.points);
    let day = local ? await deps.raw.get(local.deviceId, local.date) : null;
    if (day && deps.zone && day.source === 'bot' && day.tz !== deps.zone) day = null; // a copy cut on another clock
    if (!day) {
      day = await deps.botDay(b.date, b.device);
      if (b.date >= keepFrom) await deps.raw.save([day]);
    }
    // the bot's count of the day's rows when it was read: a merged day can hold fewer points (repeated rows), and the
    // next run must not read it again for that
    const facts = { ...factsOf(deps.prepare(day), now()), rows: Math.max(day.points.length, b.points) };
    await deps.facts.put(facts);
    return facts;
  }

  /**
   * The loads' places near the recorded days. `network` false: from the kept lookups only (at the start of a pass, so the
   * model has them before any day is read). With the network: rounds of `geocodePerRun` lookups, `geocodePauseMs` apart,
   * until every address was asked or `geocodeRounds` ran (Part 13: one round a pass left most loads without a place).
   */
  async function findPlaces(facts: readonly DayFacts[], network: boolean): Promise<void> {
    const times = facts.flatMap((f) => [...f.samples.map((s) => s.t0), ...f.stops.map((s) => s.startTs)]);
    if (!times.length) return;
    const near = relevantLoads(deps.loads(), Math.min(...times), Math.max(...times), Infinity);
    const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let round = 1; ; round++) {
      // a polite pace for the public geocoder: at most `geocodePerRun` new lookups a round
      let budget: number = network ? WORK.pipeline.geocodePerRun : 0;
      let later = 0;
      const search: Search = (q) => { if (budget-- > 0) return deps.search(q); later++; return Promise.reject(new Error('later')); };
      const before = deps.geo.size;
      const got = await buildLoadPlaces(near, search, deps.geo);
      if (deps.geo.size !== before) deps.saveGeo?.();
      places = got.places;
      for (const fn of [...subs]) fn();
      if (!network || !later || round >= WORK.pipeline.geocodeRounds) return;
      set({ state: 'reading', text: LOOKING_TEXT, done: 0, total: 0 });
      await wait(WORK.pipeline.geocodePauseMs);
    }
  }

  /** One run: up to `daysPerRun` days. Returns the days read and whether more are left. */
  async function pass(): Promise<{ n: number; more: boolean; looked: boolean }> {
    if (!places.length) await findPlaces(await deps.facts.all(), false).catch(() => undefined);
    const listing = deps.botDays();
    const first = firstTripTs(deps.loads());
    let n = 0, more = false;
    if (listing && first !== null) {
      const today = deps.today();
      const days = await listing;
      const todo = daysToRead(days, await deps.facts.all(), deps.dateOf(first), today, deps.zone ?? null).filter((b) => !chainSeen.has(b.date));
      const batch = todo.slice(0, WORK.pipeline.daysPerRun);
      const keepFrom = addDays(today, -(WORK.pipeline.keepRawDays - 1));
      const raw = await deps.raw.list();
      // then the recent days whose facts are here but whose copy is not (worked out on another device), in the same budget
      const copies = rawToFetch(days, raw, deps.dateOf(first), today).filter((b) => !chainSeen.has(`copy ${b.date}`) && !todo.some((x) => x.date === b.date));
      const fetch = copies.slice(0, Math.max(0, WORK.pipeline.daysPerRun - batch.length));
      more = todo.length > batch.length || copies.length > fetch.length;
      const total = chainDone + todo.length + copies.length;
      const remote = batch.length && deps.remote ? await deps.remote.list().catch(() => []) : [];
      for (const [i, b] of batch.entries()) {
        chainSeen.add(b.date);
        set({ state: 'reading', text: readingText(b.date, chainDone + i + 1, total), done: chainDone + i, total });
        try { await readDay(b, raw, keepFrom, remote); n++; } catch { more = false; /* read again next time */ }
      }
      for (const [i, b] of fetch.entries()) {
        chainSeen.add(`copy ${b.date}`);
        set({ state: 'reading', text: readingText(b.date, chainDone + batch.length + i + 1, total), done: chainDone + batch.length + i, total });
        try { await deps.raw.save([await deps.botDay(b.date, b.device)]); n++; } catch { more = false; /* read again next time */ }
      }
      chainDone += batch.length + fetch.length;
      for (const key of rawToDrop(await deps.raw.list(), await deps.facts.all(), today)) await deps.raw.remove(key).catch(() => undefined);
    }
    if (!more) {
      await findPlaces(await deps.facts.all(), true).catch(() => undefined);
      set({ state: chainDone ? 'done' : 'idle', text: '', done: chainDone, total: chainDone });
      chainDone = 0;
      chainSeen.clear();
    }
    return { n, more, looked: !!listing && first !== null };
  }

  function start(): Promise<number> {
    last = now();
    running = pass()
      // a run with no login or no load yet (the loads not read) does not count: the run after the loads arrive goes ahead
      .then(({ n, more, looked }) => { if (!looked) last = -Infinity; if (more) setTimeout(() => { running = null; void start(); }, 0); return n; })
      .catch(() => { chainDone = 0; chainSeen.clear(); set({ state: 'idle', text: '', done: 0, total: 0 }); return 0; })
      .finally(() => { running = null; });
    return running;
  }

  return {
    run(force = false) {
      if (running) return running;
      if (!force && deps.saveData?.()) { set({ state: 'paused', text: PAUSED_TEXT, done: 0, total: 0 }); return Promise.resolve(0); }
      if (!force && now() - last < WORK.pipeline.minIntervalMs) return Promise.resolve(0);
      return start();
    },
    status: () => st,
    places: () => places,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}
