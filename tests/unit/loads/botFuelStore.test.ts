import { describe, expect, it } from 'vitest';
import type { LoadsAuth } from '../../../src/loads/auth';
import { BotFuelStore } from '../../../src/loads/botFuelStore';
import type { FuelRecord } from '../../../src/loads/fuelRecord';
import { LocalFuelStore, type KeyValue } from '../../../src/loads/fuelStore';

const mem = (): KeyValue => { const d = new Map<string, string>(); return { getItem: (k) => d.get(k) ?? null, setItem: (k, v) => void d.set(k, v) }; };
const rec = (id: string, over: Partial<FuelRecord> = {}): FuelRecord => ({
  v: 1, loadId: id, addressesHash: 'h1', gallons: 80, loadedMiles: 870, deadheadMiles: 0, mpg: 10.9, pricePerGal: 3.85, costUsd: 308,
  cruiseMph: 65, weightLb: 70000, modelVersion: 'm', approximate: false, calculatedAt: '2026-12-09T15:00:00.000Z', ...over,
});
const AUTH: LoadsAuth = { kind: 'tg', value: 'x' };

function setup(opts: { auth?: LoadsAuth | null; fail?: boolean; botHas?: Record<string, FuelRecord> } = {}) {
  const sent: Array<{ id: string; replace: boolean; record: FuelRecord }> = [];
  const bot = { ...(opts.botHas ?? {}) } as Record<string, FuelRecord>;
  let down = opts.fail ?? false;
  const local = new LocalFuelStore(mem());
  const store = new BotFuelStore(local, {
    auth: () => (opts.auth === undefined ? AUTH : opts.auth),
    send: async (_a, id, record, replace) => {
      if (down) throw new Error('offline');
      sent.push({ id, replace, record });
      const had = bot[id];
      if (had && had.addressesHash === record.addressesHash && !replace) return { saved: false, record: had };
      bot[id] = record;
      return { saved: true, record };
    },
  });
  return { store, local, sent, bot, setDown: (v: boolean) => { down = v; } };
}

describe('BotFuelStore', () => {
  it("shows the bot's estimates (another device's work) and replaces the local copy", async () => {
    const t = setup();
    await t.local.put(rec('a', { gallons: 1 }));
    t.store.hydrate({ a: rec('a', { gallons: 80 }), b: rec('b', { gallons: 50 }), junk: { nope: 1 } });
    await t.store.flush();
    expect(t.store.get('a')?.gallons).toBe(80);
    expect(t.store.get('b')?.gallons).toBe(50);
    expect(t.store.get('junk')).toBeNull();
    expect(t.sent).toEqual([]); // nothing to upload
  });

  it('saves a new estimate locally and on the bot (replace only when asked)', async () => {
    const t = setup();
    t.store.hydrate({});
    expect(await t.store.put(rec('a'))).toBe(true);
    await t.store.flush();
    expect(t.sent).toMatchObject([{ id: 'a', replace: false }]);
    expect(await t.store.put(rec('a', { gallons: 99 }))).toBe(false); // never overwritten
    await t.store.put(rec('a', { gallons: 99 }), { replace: true });
    await t.store.flush();
    expect(t.sent.at(-1)).toMatchObject({ id: 'a', replace: true });
    expect(t.bot['a']!.gallons).toBe(99);
  });

  it('uploads local estimates the bot does not have yet, once', async () => {
    const t = setup();
    await t.local.put(rec('old'));
    t.store.hydrate({});
    await t.store.flush();
    expect(t.sent).toHaveLength(1);
    t.store.hydrate({ old: rec('old') });
    await t.store.flush();
    expect(t.sent).toHaveLength(1);
  });

  it('adopts the bot\'s record when another device saved the same addresses first', async () => {
    const t = setup({ botHas: { a: rec('a', { gallons: 70, calculatedAt: '2026-12-08T00:00:00.000Z' }) } });
    t.store.hydrate({}); // this device has not seen the bot's record yet (a stale GET)
    await t.store.put(rec('a', { gallons: 80 }));
    await t.store.flush();
    expect(t.store.get('a')?.gallons).toBe(70);
  });

  it('keeps working offline and sends later; a pending change is not overwritten by the bot', async () => {
    const t = setup({ fail: true });
    t.store.hydrate({ a: rec('a', { gallons: 60 }) });
    await t.store.put(rec('a', { gallons: 90 }), { replace: true });
    await t.store.flush();
    expect(t.store.get('a')?.gallons).toBe(90);
    t.store.hydrate({ a: rec('a', { gallons: 60 }) }); // still offline: the bot's old figure must not undo ours
    await t.store.flush();
    expect(t.store.get('a')?.gallons).toBe(90);
    t.setDown(false);
    t.store.hydrate({ a: rec('a', { gallons: 60 }) });
    await t.store.flush();
    expect(t.bot['a']!.gallons).toBe(90);
  });

  it('uploads nothing when logged out or when the bot has no fuel storage yet', async () => {
    const out = setup({ auth: null });
    out.store.hydrate({});
    await out.store.put(rec('a'));
    await out.store.flush();
    expect(out.sent).toEqual([]);
    const old = setup();
    old.store.hydrate(undefined); // an older bot: GET /api/loads has no `fuel`
    await old.store.put(rec('a'));
    await old.store.flush();
    expect(old.sent).toEqual([]);
    expect(old.store.get('a')).not.toBeNull();
  });
});
