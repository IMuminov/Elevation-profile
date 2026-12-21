// The bot keeps the derived data (docs/WEEKS_TRIPS_PLAN.md §5.3, Part 10). The corrections, the trip enrichment, the
// costs (with the costs added by hand) and the mileage log are read with the loads (`hydrate`, the `work` field of
// GET /api/loads) and written when they change here (`flush`, a moment after the change); the day facts are uploaded
// after they are made. A bot without these calls (no `work`, 404) leaves everything on this device.
//   Costs: one copy with a revision. The bot's copy wins on a read when its revision is newer and nothing is waiting
//   here; a change made here is sent with the revision it was made on; when the bot answers 409, its copy is taken, the
//   change made here is applied to it once (`rebaseCosts`) and sent again.
//   Corrections: per load; one changed here wins until the bot has it, else the bot's copy wins.
//   Enrichment: per record; the newer `madeAt` wins either way.
// Every dependency is injected (the stores, the calls, the clock).
import { WORK } from '../config';
import type { LoadsAuth } from '../loads/auth';
import { parseLog, type MileageLog } from '../loads/mileage';
import { parseCosts, type CostSettings } from '../money/costs';
import { BotWorkError, type RemoteFacts } from './botWork';
import type { DayFacts } from './dayFacts';
import { EDIT_MOMENTS, parseEdits, sameEdit, type EditsStore } from './editsStore';
import type { EnrichRecord } from './enrich';
import { parseEnrich, type EnrichStore, type KeyValue } from './enrichStore';
import type { TripEdit } from './types';

export interface CostsCopy { costs: CostSettings; mileage: MileageLog }
export interface RemoteCosts extends CostsCopy { rev: number }
export interface RemoteWork { edits: Record<string, TripEdit>; /** The moments seen at the pins (an older bot: none). */ seen: Record<string, TripEdit>; enrich: Record<string, EnrichRecord>; costs: RemoteCosts | null }

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The bot's copy of the costs (`{ v, rev, costs, mileage }`), read field by field; `local` fills a mileage log it has none of. */
export function parseRemoteCosts(x: unknown, local: MileageLog): RemoteCosts | null {
  if (!isObj(x) || !Number.isInteger(x.rev) || (x.rev as number) < 1 || !isObj(x.costs)) return null;
  return { rev: x.rev as number, costs: parseCosts(x.costs), mileage: isObj(x.mileage) ? parseLog(x.mileage) : local };
}

/** The `work` field of GET /api/loads; null when the bot sent none (an older bot). */
export function parseRemoteWork(x: unknown, localMileage: MileageLog): RemoteWork | null {
  if (!isObj(x)) return null;
  const enrich: Record<string, EnrichRecord> = {};
  if (isObj(x.enrich)) for (const [k, v] of Object.entries(x.enrich)) { const r = parseEnrich(v); if (r) enrich[k] = r; }
  return { edits: parseEdits(x.edits), seen: parseEdits(x.seen), enrich, costs: parseRemoteCosts(x.costs, localMileage) };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Mine where I changed it from the base, else theirs. */
const pick = <T>(base: T, mine: T, theirs: T): T => (same(mine, base) ? theirs : mine);
function pickMap<T>(base: Readonly<Record<string, T>>, mine: Readonly<Record<string, T>>, theirs: Readonly<Record<string, T>>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
    const v = pick(base[k], mine[k], theirs[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
/** Rows by id: theirs, with the rows I added or changed put in and the rows I removed taken out. */
function pickRows<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[]): T[] {
  const out = new Map(theirs.map((r) => [r.id, r]));
  const b = new Map(base.map((r) => [r.id, r]));
  const m = new Set(mine.map((r) => r.id));
  for (const r of mine) if (!same(b.get(r.id), r)) out.set(r.id, r);
  for (const r of base) if (!m.has(r.id)) out.delete(r.id);
  return [...out.values()];
}

/** The change made here (base → mine) applied to the bot's copy (theirs). Pure. */
export function rebaseCosts(base: CostsCopy, mine: CostsCopy, theirs: CostsCopy): CostsCopy {
  const c = { base: base.costs, mine: mine.costs, theirs: theirs.costs };
  const costs = parseCosts({
    fixedWeekly: pickMap(c.base.fixedWeekly, c.mine.fixedWeekly, c.theirs.fixedWeekly),
    maintPerMile: pick(c.base.maintPerMile, c.mine.maintPerMile, c.theirs.maintPerMile),
    tolls: pickMap(c.base.tolls, c.mine.tolls, c.theirs.tolls),
    customWeekly: pickRows(c.base.customWeekly, c.mine.customWeekly, c.theirs.customWeekly),
    oneOffs: pickRows(c.base.oneOffs, c.mine.oneOffs, c.theirs.oneOffs),
  });
  const mileage = parseLog({
    start: pick(base.mileage.start, mine.mileage.start, theirs.mileage.start),
    readings: pickRows(base.mileage.readings, mine.mileage.readings, theirs.mileage.readings),
    swaps: pickRows(base.mileage.swaps, mine.mileage.swaps, theirs.mileage.swaps),
    offTruck: pickRows(base.mileage.offTruck, mine.mileage.offTruck, theirs.mileage.offTruck),
  });
  return { costs, mileage };
}

/** The body that puts the bot's correction exactly where this device's is (moments it lacks are cleared). */
export function editBody(edit: TripEdit | null | undefined): { v: 1; clear: string[] } & Partial<Record<(typeof EDIT_MOMENTS)[number], number>> {
  const out: { v: 1; clear: string[] } & Partial<Record<(typeof EDIT_MOMENTS)[number], number>> = { v: 1, clear: [] };
  for (const k of EDIT_MOMENTS) { const v = edit?.[k]; if (v !== undefined) out[k] = v; else out.clear.push(k); }
  return out;
}

/** The facts to upload: those the bot lacks or holds from fewer rows. */
export const factsToSend = (local: readonly DayFacts[], remote: readonly RemoteFacts[]): DayFacts[] =>
  local.filter((f) => !remote.some((r) => r.device === f.deviceId && r.date === f.date && r.rows >= f.rows));

/** What this device knows of the bot's copy, kept between visits. */
export interface SyncState {
  /** The costs' revision this device last had in step with the bot (0: never). */ costsRev: number;
  /** The copy at that revision (null: never in step). */ costsBase: CostsCopy | null;
  /** A change to the costs or the mileage log made here waits to be sent. */ costsDirty: boolean;
  /** Corrections changed here that wait to be sent. */ editsDirty: string[];
  /** In step with the bot at least once (a correction missing there was then removed elsewhere). */ seen: boolean;
}
const freshState = (): SyncState => ({ costsRev: 0, costsBase: null, costsDirty: false, editsDirty: [], seen: false });
export function parseSyncState(x: unknown): SyncState {
  if (!isObj(x)) return freshState();
  const base = isObj(x.costsBase) && isObj(x.costsBase.costs) && isObj(x.costsBase.mileage)
    ? { costs: parseCosts(x.costsBase.costs), mileage: parseLog(x.costsBase.mileage) } : null;
  return {
    costsRev: Number.isInteger(x.costsRev) && (x.costsRev as number) >= 0 ? (x.costsRev as number) : 0, costsBase: base,
    costsDirty: x.costsDirty === true, seen: x.seen === true,
    editsDirty: Array.isArray(x.editsDirty) ? x.editsDirty.filter((k): k is string => typeof k === 'string' && k.length > 0) : [],
  };
}

export interface SyncApi {
  postEdit(auth: LoadsAuth, loadId: string, body: unknown): Promise<unknown>;
  /** The moments seen at a load's pins (bot 2026-12-16e); an older bot answers 404. */
  postSeen?(auth: LoadsAuth, loadId: string, body: TripEdit): Promise<unknown>;
  postEnrich(auth: LoadsAuth, loadId: string, record: unknown): Promise<unknown>;
  postCosts(auth: LoadsAuth, body: { v: 1; baseRev: number; costs: unknown; mileage: unknown }): Promise<unknown>;
  putFacts(auth: LoadsAuth, facts: DayFacts): Promise<void>;
  listFacts(auth: LoadsAuth): Promise<RemoteFacts[]>;
}
interface Store<T> { get(): T; set(next: T): void; subscribe(fn: () => void): () => void }

export interface WorkSyncDeps {
  auth(): LoadsAuth | null;
  api: SyncApi;
  edits: EditsStore;
  /** The moments seen at the pins that are kept (none: not copied). */ seen?: EditsStore;
  enrich: EnrichStore;
  costs: Store<CostSettings>;
  mileage: Store<MileageLog>;
  /** The day facts made on this device (none: not uploaded). */ facts?: { all(): Promise<readonly DayFacts[]>; subscribe(fn: () => void): () => void };
  /** Where `SyncState` is kept (null: memory only). */ storage: KeyValue | null;
  /** Runs `fn` after `ms` (default: setTimeout). */ later?(fn: () => void, ms: number): void;
}

export interface WorkSync {
  /** The `work` field of a bot read (undefined: an older bot). Then sends what waits. */
  hydrate(work: unknown): Promise<void>;
  /** Sends what waits now (also run a moment after every change). */
  flush(): Promise<void>;
  state(): SyncState;
}

export function createWorkSync(d: WorkSyncDeps): WorkSync {
  const later = d.later ?? ((fn, ms) => { setTimeout(fn, ms); });
  let st: SyncState = freshState();
  try { st = parseSyncState(JSON.parse(d.storage?.getItem(WORK.storage.syncKey) ?? 'null')); } catch { /* fresh */ }
  const save = (): void => { try { d.storage?.setItem(WORK.storage.syncKey, JSON.stringify(st)); } catch { /* storage full */ } };
  /** The bot answered `work` this visit (else nothing is sent: it may not keep it). */
  let known = false;
  /** Calls the bot does not have (an older bot): not tried again this visit. */
  const missing = new Set<'edits' | 'seen' | 'enrich' | 'costs' | 'facts'>();
  /** The bot's copy of the moments seen at the pins, as last known. */
  let seenRemote: Record<string, TripEdit> = {};
  /** Enrichment the bot has: key → madeAt. */
  const sent = new Map<string, number>();
  let factsDirty = true;
  /** Writing what came from the bot into the stores: not a change made here. */
  let applying = false;
  let lastEdits = d.edits.all();
  let running: Promise<void> | null = null;
  let again = false;
  let queued = false;

  const copy = (): CostsCopy => ({ costs: d.costs.get(), mileage: d.mileage.get() });
  const apply = (fn: () => void): void => { applying = true; try { fn(); } finally { applying = false; lastEdits = d.edits.all(); } };
  const takeCosts = (c: CostsCopy): void => apply(() => {
    if (!same(d.costs.get(), c.costs)) d.costs.set(c.costs);
    if (!same(d.mileage.get(), c.mileage)) d.mileage.set(c.mileage);
  });
  const soon = (): void => {
    if (queued) return;
    queued = true;
    later(() => { queued = false; void flush(); }, WORK.sync.delayMs);
  };

  d.costs.subscribe(() => { if (!applying) { st.costsDirty = true; save(); soon(); } });
  d.mileage.subscribe(() => { if (!applying) { st.costsDirty = true; save(); soon(); } });
  d.edits.subscribe(() => {
    if (applying) return;
    const now = d.edits.all();
    const dirty = new Set(st.editsDirty);
    for (const k of new Set([...Object.keys(now), ...Object.keys(lastEdits)])) if (!sameEdit(now[k], lastEdits[k])) dirty.add(k);
    lastEdits = now;
    st.editsDirty = [...dirty];
    save();
    soon();
  });
  d.enrich.subscribe(() => { if (!applying) soon(); });
  d.seen?.subscribe(() => { if (!applying) soon(); });
  d.facts?.subscribe(() => { factsDirty = true; soon(); });

  /** Runs one call; false when the bot has no such call (then not tried again) or the call failed. */
  async function tryCall(kind: 'edits' | 'seen' | 'enrich' | 'costs' | 'facts', fn: () => Promise<unknown>): Promise<boolean> {
    try { await fn(); return true; } catch (e) {
      if (e instanceof BotWorkError && e.kind === 'missing') missing.add(kind);
      return false;
    }
  }

  async function sendCosts(auth: LoadsAuth): Promise<void> {
    const mine = copy();
    const post = (baseRev: number, c: CostsCopy): Promise<unknown> => d.api.postCosts(auth, { v: 1, baseRev, costs: c.costs, mileage: c.mileage });
    const adopt = (saved: unknown, c: CostsCopy): void => {
      const r = parseRemoteCosts(saved, c.mileage);
      st.costsRev = r?.rev ?? st.costsRev + 1;
      st.costsBase = c;
      st.costsDirty = !same(copy(), c); // changed again while it was being sent
    };
    try {
      adopt(await post(st.costsRev, mine), mine);
    } catch (e) {
      if (!(e instanceof BotWorkError)) return;
      if (e.kind === 'missing') { missing.add('costs'); return; }
      if (e.kind !== 'conflict') return;
      const theirs = parseRemoteCosts(e.stored, mine.mileage);
      if (!theirs) return;
      // never in step before: the bot's copy wins; else the change made here is applied to the bot's copy, once
      const merged = st.costsBase ? rebaseCosts(st.costsBase, mine, theirs) : { costs: theirs.costs, mileage: theirs.mileage };
      takeCosts(merged);
      st.costsRev = theirs.rev;
      st.costsBase = { costs: theirs.costs, mileage: theirs.mileage };
      st.costsDirty = !same(merged, st.costsBase);
      if (!st.costsDirty) return;
      try { adopt(await post(theirs.rev, merged), merged); } catch (e2) {
        if (e2 instanceof BotWorkError && e2.kind === 'missing') missing.add('costs');
        // a second conflict: left waiting, sent again after the next read
      }
    } finally { save(); }
  }

  async function pass(): Promise<void> {
    const auth = d.auth();
    if (!auth || !known) return;
    if (st.costsDirty && !missing.has('costs')) await sendCosts(auth);
    for (const id of [...st.editsDirty]) {
      if (missing.has('edits')) break;
      if (!(await tryCall('edits', () => d.api.postEdit(auth, id, editBody(d.edits.all()[id]))))) break;
      st.editsDirty = st.editsDirty.filter((k) => k !== id);
      save();
    }
    const seenStore = d.seen, postSeen = d.api.postSeen;
    if (seenStore && postSeen) {
      const send = Object.entries(seenStore.all()).filter(([k, v]) => !sameEdit(v, seenRemote[k])).slice(0, WORK.sync.enrichPerRun);
      for (const [k, v] of send) {
        if (missing.has('seen') || !(await tryCall('seen', () => postSeen(auth, k, v)))) break;
        seenRemote = { ...seenRemote, [k]: v };
      }
    }
    const todo = Object.entries(d.enrich.all()).filter(([k, r]) => (sent.get(k) ?? -Infinity) < r.madeAt).slice(0, WORK.sync.enrichPerRun);
    for (const [k, r] of todo) {
      if (missing.has('enrich') || !(await tryCall('enrich', () => d.api.postEnrich(auth, r.loadId, r)))) break;
      sent.set(k, r.madeAt);
    }
    if (d.facts && factsDirty && !missing.has('facts')) {
      factsDirty = false;
      let remote: RemoteFacts[] = [];
      if (!(await tryCall('facts', async () => { remote = await d.api.listFacts(auth); }))) { factsDirty = !missing.has('facts'); return; }
      const send = factsToSend(await d.facts.all(), remote);
      for (const f of send.slice(0, WORK.sync.factsPerRun)) {
        if (!(await tryCall('facts', () => d.api.putFacts(auth, f)))) { factsDirty = !missing.has('facts'); return; }
      }
      if (send.length > WORK.sync.factsPerRun) { factsDirty = true; soon(); }
    }
  }

  function flush(): Promise<void> {
    if (running) { again = true; return running; }
    running = pass().catch(() => undefined).finally(() => {
      running = null;
      if (again) { again = false; soon(); }
    });
    return running;
  }

  async function hydrate(work: unknown): Promise<void> {
    const r = parseRemoteWork(work, d.mileage.get());
    if (!r) return; // an older bot: everything stays here
    known = true;
    missing.clear();
    // costs
    if (r.costs && r.costs.rev > st.costsRev && !st.costsDirty) {
      const c = { costs: r.costs.costs, mileage: r.costs.mileage };
      takeCosts(c);
      st.costsRev = r.costs.rev;
      st.costsBase = c;
    } else if (!r.costs || r.costs.rev < st.costsRev) {
      // the bot has none (first time) or an older one than this device was in step with: this device's copy is sent
      st.costsRev = r.costs?.rev ?? 0;
      st.costsDirty = true;
    }
    // corrections: the bot's, except those changed here and not yet sent; the first time, this device's extra ones are sent
    const local = d.edits.all();
    const dirty = new Set(st.editsDirty);
    const next: Record<string, TripEdit> = {};
    for (const [k, e] of Object.entries(r.edits)) if (!dirty.has(k)) next[k] = e;
    for (const [k, e] of Object.entries(local)) {
      if (dirty.has(k)) next[k] = e;
      else if (!(k in r.edits) && !st.seen) { next[k] = e; dirty.add(k); }
    }
    st.editsDirty = [...dirty];
    if (!same(next, local)) apply(() => d.edits.replace(next));
    // the moments seen at the pins: the bot's fill in what this device has not worked out; this device's are sent
    seenRemote = r.seen;
    if (d.seen) {
      const mine = d.seen.all();
      const merged = { ...r.seen, ...mine };
      if (!same(merged, mine)) { const store = d.seen; apply(() => store.replace(merged)); }
    }
    // enrichment: the newer record wins
    sent.clear();
    for (const [k, rec] of Object.entries(r.enrich)) sent.set(k, rec.madeAt);
    apply(() => d.enrich.merge(r.enrich));
    st.seen = true;
    factsDirty = true;
    save();
    await flush();
  }

  return { hydrate, flush, state: () => st };
}
