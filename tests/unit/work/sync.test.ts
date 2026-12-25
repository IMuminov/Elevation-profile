// Part 10: the bot keeps the derived data. The costs' three-way merge, the bodies, which facts are sent, and the sync
// against a fake bot that behaves like load-board-bot src/work.js (revisions, 409 with the stored copy, 404 when it
// lacks the calls). Two "devices" share one fake bot. Everything made up.
import { describe, expect, it } from 'vitest';
import type { LoadsAuth } from '../../../src/loads/auth';
import { createMileageStore, emptyLog, type MileageLog } from '../../../src/loads/mileage';
import { createCostStore, defaultCosts, type CostSettings } from '../../../src/money/costs';
import { BotWorkError, parseRemoteFacts, type RemoteFacts } from '../../../src/work/botWork';
import type { DayFacts } from '../../../src/work/dayFacts';
import { createEditsStore, parseEdit } from '../../../src/work/editsStore';
import type { EnrichRecord } from '../../../src/work/enrich';
import { createEnrichStore } from '../../../src/work/enrichStore';
import { createWorkSync, editBody, factsToSend, parseRemoteWork, rebaseCosts, type CostsCopy, type SyncApi } from '../../../src/work/sync';
import { FIXTURE_FACTS } from './helpers';

const AUTH: LoadsAuth = { kind: 'tg', value: 'x' };
const memory = (): { getItem(k: string): string | null; setItem(k: string, v: string): void } => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } };
};
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const costs = (over: Partial<CostSettings> = {}): CostSettings => ({ ...defaultCosts(), ...over });
const oneOff = (id: string, usd: number) => ({ id, date: '2026-12-08', name: `Cost ${id}`, usd, kind: 'parking' as const });
const record = (loadId: string, madeAt: number): EnrichRecord => ({
  v: 1, kind: 'trip', loadId, fp: `fp${madeAt}`, madeAt, fromTs: 1, toTs: 2, idleGalPerH: 0.8, slices: [{ fromTs: 1, toTs: 2, gal: 3, onS: 10 }],
  parts: null, terrain: null, profile: null, weather: null,
});
const facts = (date: string, rows: number, deviceId = 'P1'): DayFacts => ({ ...FIXTURE_FACTS[0]!, date, rows, deviceId });

describe('the costs merged three ways', () => {
  const base: CostsCopy = { costs: costs({ fixedWeekly: { truckPayment: 500, insurance: 200, permits: 0, iftaFee: 0, other: 0 }, oneOffs: [oneOff('a', 10), oneOff('b', 20)] }), mileage: emptyLog() };

  it('my change applied to theirs: a field each, rows added on both sides, a row removed here', () => {
    const mine = clone(base);
    mine.costs.fixedWeekly.insurance = 250;
    mine.costs.oneOffs = [oneOff('b', 20), oneOff('c', 30)]; // removed a, added c
    const theirs = clone(base);
    theirs.costs.fixedWeekly.truckPayment = 550;
    theirs.costs.oneOffs.push(oneOff('d', 40));
    theirs.mileage.readings.push({ id: 'r2', date: '2026-12-12', miles: 7000 });
    const m = rebaseCosts(base, mine, theirs);
    expect(m.costs.fixedWeekly).toMatchObject({ truckPayment: 550, insurance: 250 });
    expect(m.costs.oneOffs.map((o) => o.id).sort()).toEqual(['b', 'c', 'd']);
    expect(m.mileage.readings.map((r) => r.id)).toContain('r2');
  });

  it('a row changed here wins over the same row unchanged there; nothing changed here: theirs', () => {
    const mine = clone(base);
    mine.costs.oneOffs[1] = oneOff('b', 25);
    expect(rebaseCosts(base, mine, base).costs.oneOffs.find((o) => o.id === 'b')?.usd).toBe(25);
    const theirs = clone(base);
    theirs.costs.maintPerMile = 0.2;
    expect(rebaseCosts(base, clone(base), theirs)).toEqual(theirs);
  });
});

describe('bodies and lists', () => {
  it('a correction is sent whole: moments it lacks are cleared', () => {
    expect(editBody({ v: 1, pickupTs: 5 })).toEqual({ v: 1, pickupTs: 5, clear: ['pickupEndTs', 'deliveryTs', 'deliveryEndTs'] });
    expect(editBody(null).clear).toHaveLength(4);
    expect(parseEdit({ v: 1, pickupTs: 'x' })).toBeNull();
  });

  it('facts are sent when the bot lacks them or holds them from fewer rows', () => {
    const remote: RemoteFacts[] = [{ device: 'P1', date: '2026-12-01', rows: 100, madeAt: 1 }, { device: 'P1', date: '2026-12-02', rows: 50, madeAt: 1 }];
    expect(factsToSend([facts('2026-12-01', 100), facts('2026-12-02', 60), facts('2026-12-03', 10)], remote).map((f) => f.date)).toEqual(['2026-12-02', '2026-12-03']);
    expect(parseRemoteFacts({ facts: [{ device: 'P1', date: '2026-12-01', rows: 1, madeAt: 1 }, { device: 'P1', date: 'bad' }] })).toHaveLength(1);
  });

  it('an older bot sends no work', () => {
    expect(parseRemoteWork(undefined, emptyLog())).toBeNull();
    expect(parseRemoteWork({ edits: { L1: { v: 1, pickupTs: 1 }, L2: { v: 9 } }, enrich: { bad: {} }, costs: null }, emptyLog()))
      .toEqual({ edits: { L1: { v: 1, pickupTs: 1 } }, seen: {}, enrich: {}, costs: null });
  });
});

// ---- a fake bot with the rules of load-board-bot src/work.js and src/facts.js ----
interface FakeBot {
  api: SyncApi; work(): unknown; calls: string[];
  costs: { rev: number; costs: unknown; mileage: unknown } | null; edits: Record<string, unknown>; seen: Record<string, unknown>; enrich: Record<string, EnrichRecord>; facts: RemoteFacts[];
}
function fakeBot(opts: { missing?: boolean } = {}): FakeBot {
  const bot: FakeBot = {
    calls: [], costs: null, edits: {}, seen: {}, enrich: {}, facts: [],
    work: () => (opts.missing ? undefined : clone({ edits: bot.edits, seen: bot.seen, enrich: bot.enrich, costs: bot.costs })),
    api: {
      async postEdit(_a, id, body) {
        bot.calls.push(`edit ${id}`);
        if (opts.missing) throw new BotWorkError('missing', '404');
        const b = body as Record<string, unknown> & { clear: string[] };
        const next: Record<string, unknown> = { ...(bot.edits[id] as object | undefined), v: 1 };
        for (const k of ['pickupTs', 'pickupEndTs', 'deliveryTs', 'deliveryEndTs']) if (b[k] !== undefined) next[k] = b[k];
        for (const k of b.clear) delete next[k];
        if (Object.keys(next).length > 1) bot.edits[id] = next; else delete bot.edits[id];
        return { saved: true };
      },
      async postSeen(_a, id, body) {
        bot.calls.push(`seen ${id}`);
        if (opts.missing) throw new BotWorkError('missing', '404');
        bot.seen[id] = clone(body);
        return { saved: true };
      },
      async postEnrich(_a, id, r) {
        bot.calls.push(`enrich ${id}`);
        if (opts.missing) throw new BotWorkError('missing', '404');
        const rec = r as EnrichRecord;
        bot.enrich[`${rec.kind}:${rec.loadId}`] = clone(rec);
        return { saved: true };
      },
      async postCosts(_a, body) {
        bot.calls.push(`costs ${body.baseRev}`);
        if (opts.missing) throw new BotWorkError('missing', '404');
        const rev = bot.costs?.rev ?? 0;
        if (body.baseRev !== rev) throw new BotWorkError('conflict', '409', clone(bot.costs));
        bot.costs = { rev: rev + 1, costs: clone(body.costs), mileage: clone(body.mileage) };
        return clone(bot.costs);
      },
      async putFacts(_a, f) {
        bot.calls.push(`facts ${f.date}`);
        if (opts.missing) throw new BotWorkError('missing', '404');
        bot.facts = [...bot.facts.filter((x) => !(x.device === f.deviceId && x.date === f.date)), { device: f.deviceId, date: f.date, rows: f.rows, madeAt: f.madeAt }];
      },
      async listFacts() {
        bot.calls.push('list facts');
        if (opts.missing) throw new BotWorkError('missing', '404');
        return clone(bot.facts);
      },
    },
  };
  return bot;
}

/** One device: its own stores and storage, the shared bot; nothing runs later by itself (`flush` is called). */
function device(bot: FakeBot, local: DayFacts[] = []) {
  const storage = memory();
  const costStore = createCostStore(storage);
  const mileage = createMileageStore(storage);
  const edits = createEditsStore(storage, 'edits');
  const seen = createEditsStore(storage, 'seen');
  const enrich = createEnrichStore(storage, 'enrich');
  const subs = new Set<() => void>();
  const sync = createWorkSync({
    auth: () => AUTH, api: bot.api, edits, seen, enrich, costs: costStore, mileage, storage, later: () => undefined,
    facts: { all: async () => local, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); } },
  });
  return { sync, costStore, mileage, edits, seen, enrich, storage, read: () => sync.hydrate(bot.work()), addFacts: (f: DayFacts) => { local.push(f); for (const fn of subs) fn(); } };
}
const withCost = (c: CostSettings, o: ReturnType<typeof oneOff>): CostSettings => ({ ...c, oneOffs: [...c.oneOffs, o] });

describe('the sync with the bot', () => {
  it('a second device, logged in, gets the same added costs and mileage log, and sends nothing back', async () => {
    const bot = fakeBot();
    const a = device(bot);
    a.costStore.set(withCost(a.costStore.get(), oneOff('p1', 25)));
    const log: MileageLog = { ...emptyLog(), readings: [...emptyLog().readings, { id: 'r2', date: '2026-12-12', miles: 7000 }] };
    a.mileage.set(log);
    await a.read(); // the bot has none: this device's copy is sent
    expect(bot.costs?.rev).toBe(1);
    const b = device(bot);
    bot.calls.length = 0;
    await b.read();
    expect(b.costStore.get().oneOffs.map((o) => o.id)).toEqual(['p1']);
    expect(b.mileage.get().readings.map((r) => r.id)).toContain('r2');
    expect(bot.calls.filter((c) => c.startsWith('costs'))).toEqual([]);
    expect(b.sync.state()).toMatchObject({ costsRev: 1, costsDirty: false });
  });

  it('a change made here is sent with its revision; changed elsewhere meanwhile: 409, the change re-applied once, both kept', async () => {
    const bot = fakeBot();
    const a = device(bot), b = device(bot);
    await a.read();
    await b.read();
    b.costStore.set(withCost(b.costStore.get(), oneOff('b1', 10)));
    await b.sync.flush();
    expect(bot.costs?.rev).toBe(2);
    a.costStore.set(withCost(a.costStore.get(), oneOff('a1', 30))); // a is still at revision 1
    bot.calls.length = 0;
    await a.sync.flush();
    expect(bot.calls).toEqual(['costs 1', 'costs 2']);
    expect(bot.costs?.rev).toBe(3);
    const ids = (c: unknown): string[] => ((c as CostSettings).oneOffs).map((o) => o.id).sort();
    expect(ids(bot.costs?.costs)).toEqual(['a1', 'b1']);
    expect(ids(a.costStore.get())).toEqual(['a1', 'b1']);
    await b.read();
    expect(ids(b.costStore.get())).toEqual(['a1', 'b1']);
  });

  it('the bot\'s copy wins on a read when its revision is newer and nothing waits here', async () => {
    const bot = fakeBot();
    const a = device(bot);
    await a.read();
    bot.costs = { rev: 5, costs: costs({ maintPerMile: 0.15 }), mileage: emptyLog() };
    await a.read();
    expect(a.costStore.get().maintPerMile).toBe(0.15);
    expect(a.sync.state().costsRev).toBe(5);
  });

  it('an older bot (no work, 404): everything stays on the device and nothing is sent', async () => {
    const bot = fakeBot({ missing: true });
    const a = device(bot);
    a.costStore.set(withCost(a.costStore.get(), oneOff('p1', 25)));
    a.edits.set('L1', { v: 1, pickupTs: 5 });
    await a.read();
    await a.sync.flush();
    expect(bot.calls).toEqual([]);
    expect(a.costStore.get().oneOffs).toHaveLength(1);
    expect(a.edits.all().L1).toEqual({ v: 1, pickupTs: 5 });
  });

  it('a bot that answers 404 to a call is not asked again this visit', async () => {
    const bot = fakeBot();
    const a = device(bot);
    await a.read();
    bot.api.postEdit = async () => { bot.calls.push('edit'); throw new BotWorkError('missing', '404'); };
    a.edits.set('L1', { v: 1, pickupTs: 5 });
    await a.sync.flush();
    a.edits.set('L2', { v: 1, pickupTs: 6 });
    await a.sync.flush();
    expect(bot.calls.filter((c) => c === 'edit')).toHaveLength(1);
    expect(a.sync.state().editsDirty.sort()).toEqual(['L1', 'L2']);
  });

  it('corrections: sent whole, cleared there when cleared here; the bot\'s win unless one waits here', async () => {
    const bot = fakeBot();
    const a = device(bot), b = device(bot);
    await a.read();
    a.edits.set('L1', { v: 1, pickupTs: 5, deliveryEndTs: 9 });
    await a.sync.flush();
    expect(bot.edits).toEqual({ L1: { v: 1, pickupTs: 5, deliveryEndTs: 9 } });
    await b.read();
    expect(b.edits.all()).toEqual({ L1: { v: 1, pickupTs: 5, deliveryEndTs: 9 } });
    a.edits.set('L1', { v: 1, pickupTs: 5 });
    await a.sync.flush();
    expect(bot.edits).toEqual({ L1: { v: 1, pickupTs: 5 } });
    b.edits.set('L2', { v: 1, deliveryTs: 7 }); // waits on b
    await b.read();
    expect(b.edits.all()).toEqual({ L1: { v: 1, pickupTs: 5 }, L2: { v: 1, deliveryTs: 7 } });
    expect(bot.edits.L2).toEqual({ v: 1, deliveryTs: 7 });
    a.edits.set('L1', null);
    await a.sync.flush();
    await b.read();
    expect(Object.keys(b.edits.all())).toEqual(['L2']);
  });

  it('trip records: the newer one wins either way; a record is sent once', async () => {
    const bot = fakeBot();
    bot.enrich['trip:L1'] = record('L1', 100);
    const a = device(bot);
    a.enrich.put('trip:L2', record('L2', 50));
    await a.read();
    expect(a.enrich.all()['trip:L1']?.madeAt).toBe(100);
    expect(bot.enrich['trip:L2']?.madeAt).toBe(50);
    bot.calls.length = 0;
    await a.sync.flush();
    expect(bot.calls.filter((c) => c.startsWith('enrich'))).toEqual([]);
    a.enrich.put('trip:L1', record('L1', 200));
    await a.sync.flush();
    expect(bot.enrich['trip:L1']?.madeAt).toBe(200);
    bot.enrich['trip:L1'] = record('L1', 150); // older than this device's: kept here
    await a.read();
    expect(a.enrich.all()['trip:L1']?.madeAt).toBe(200);
  });

  it('day facts: uploaded after they are made; not again when the bot has them from as many rows', async () => {
    const bot = fakeBot();
    const a = device(bot, [facts('2026-12-01', 100)]);
    await a.read();
    expect(bot.facts.map((f) => f.date)).toEqual(['2026-12-01']);
    a.addFacts(facts('2026-12-02', 80));
    await a.sync.flush();
    expect(bot.facts.map((f) => f.date).sort()).toEqual(['2026-12-01', '2026-12-02']);
    bot.calls.length = 0;
    await a.read();
    expect(bot.calls.filter((c) => c.startsWith('facts'))).toEqual([]);
  });

  it('nothing is sent before the bot was read this visit, nor when logged out', async () => {
    const bot = fakeBot();
    const a = device(bot);
    a.costStore.set(withCost(a.costStore.get(), oneOff('p1', 25)));
    await a.sync.flush();
    expect(bot.calls).toEqual([]);
    expect(a.sync.state().costsDirty).toBe(true);
    // the state outlives the visit
    const again = createWorkSync({ auth: () => null, api: bot.api, edits: a.edits, enrich: a.enrich, costs: a.costStore, mileage: a.mileage, storage: a.storage, later: () => undefined });
    expect(again.state().costsDirty).toBe(true);
    await again.hydrate(bot.work());
    expect(bot.calls).toEqual([]);
  });
});

describe('the moments seen at the pins', () => {
  it('are sent once, and a second device gets them from the bot', async () => {
    const bot = fakeBot();
    const a = device(bot);
    await a.read();
    a.seen.set('L1', { v: 1, pickupTs: 10, pickupEndTs: 20 });
    await a.sync.flush();
    expect(bot.seen).toEqual({ L1: { v: 1, pickupTs: 10, pickupEndTs: 20 } });
    await a.sync.flush();
    expect(bot.calls.filter((c) => c === 'seen L1')).toHaveLength(1);
    const b = device(bot);
    await b.read();
    expect(b.seen.all()).toEqual({ L1: { v: 1, pickupTs: 10, pickupEndTs: 20 } });
    expect(bot.calls.filter((c) => c === 'seen L1')).toHaveLength(1); // not sent back
  });
  it('an older bot without them: kept on the device, not tried again this visit', async () => {
    const bot = fakeBot();
    bot.api.postSeen = async () => { bot.calls.push('seen'); throw new BotWorkError('missing', '404'); };
    const a = device(bot);
    await a.read();
    a.seen.set('L1', { v: 1, deliveryTs: 5 });
    await a.sync.flush();
    await a.sync.flush();
    expect(bot.calls.filter((c) => c === 'seen')).toHaveLength(1);
    expect(a.seen.all().L1).toEqual({ v: 1, deliveryTs: 5 });
  });
});
