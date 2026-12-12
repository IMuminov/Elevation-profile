import { describe, expect, it } from 'vitest';
import { FX } from '../../../src/config';
import { createFxService, isStale, parseCbu, parseErApi, parseSaved, uzsThousands, type FxRate } from '../../../src/money/fx';
import { moneyIn, rateLine } from '../../../src/today/counters';

const AT = new Date(2026, 11, 12, 9, 0).getTime();
const CBU = [{ id: 1, Ccy: 'USD', Nominal: '1', Rate: '12172.12', Date: '12.12.2026' }];
const ER = { result: 'success', rates: { USD: 1, UZS: 12150.5 }, time_last_update_unix: Math.floor(AT / 1000) };

describe('parsers', () => {
  it('reads the bank: rate per one dollar and its day', () => {
    expect(parseCbu(CBU, AT)).toEqual({ uzsPerUsd: 12172.12, date: '2026-12-12', source: 'CBU', fetchedAt: AT });
  });
  it('reads the fallback', () => expect(parseErApi(ER, AT)?.uzsPerUsd).toBe(12150.5));
  it('turns down nonsense', () => {
    expect(parseCbu([{ Ccy: 'USD', Rate: 'abc' }], AT)).toBeNull();
    expect(parseCbu([{ Ccy: 'USD', Rate: '1.2' }], AT)).toBeNull();
    expect(parseCbu({}, AT)).toBeNull();
    expect(parseErApi({ result: 'error' }, AT)).toBeNull();
    expect(parseSaved('{bad')).toBeNull();
    expect(parseSaved(null)).toBeNull();
  });
});

describe('isStale', () => {
  const r: FxRate = { uzsPerUsd: 12000, date: '2026-12-12', source: 'CBU', fetchedAt: AT };
  it('fresh the same day, stale the next day or when there is none', () => {
    expect(isStale(r, AT + 10 * 3_600_000)).toBe(false);
    expect(isStale(r, AT + 16 * 3_600_000)).toBe(true);
    expect(isStale(null, AT)).toBe(true);
  });
});

function memStorage(init: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

describe('createFxService', () => {
  it('fetches the bank once a day and keeps the rate on the device', async () => {
    let now = AT;
    const calls: string[] = [];
    const storage = memStorage();
    const svc = createFxService({ getJson: (u) => { calls.push(u); return Promise.resolve(CBU); }, storage, now: () => now });
    expect(svc.get()).toBeNull();
    await svc.refresh();
    expect(svc.get()?.uzsPerUsd).toBe(12172.12);
    await svc.refresh();
    expect(calls).toEqual([FX.cbuUrl]);
    expect(parseSaved(storage.data[FX.storageKey] ?? null)?.uzsPerUsd).toBe(12172.12);
    now += 24 * 3_600_000;
    await svc.refresh();
    expect(calls).toHaveLength(2);
  });
  it('starts from the saved rate, falls back when the bank fails, keeps the old rate when both fail', async () => {
    const saved: FxRate = { uzsPerUsd: 12000, date: '2026-12-11', source: 'CBU', fetchedAt: AT - 24 * 3_600_000 };
    const storage = memStorage({ [FX.storageKey]: JSON.stringify(saved) });
    const fallback = createFxService({ getJson: (u) => (u === FX.cbuUrl ? Promise.reject(new Error('down')) : Promise.resolve(ER)), storage, now: () => AT });
    expect(fallback.get()?.uzsPerUsd).toBe(12000);
    expect((await fallback.refresh())?.source).toBe('ER-API');
    const none = createFxService({ getJson: () => Promise.reject(new Error('offline')), storage: memStorage({ [FX.storageKey]: JSON.stringify(saved) }), now: () => AT });
    expect((await none.refresh())?.uzsPerUsd).toBe(12000);
  });
});

describe('so\'m text', () => {
  const rate: FxRate = { uzsPerUsd: 12172.12, date: '2026-12-12', source: 'CBU', fetchedAt: AT };
  it('UZS rounded to the nearest thousand, with K and comma separators', () => {
    expect(uzsThousands(21_000)).toBe('21K UZS');
    expect(uzsThousands(12_345_678.4)).toBe('12,346K UZS');
    expect(uzsThousands(21_499)).toBe('21K UZS');
    expect(uzsThousands(-2_500)).toBe('−3K UZS');
  });
  it('converts a dollar amount at the rate, or keeps dollars', () => {
    expect(moneyIn(100, { kind: 'uzs', rate })).toBe('1,217K UZS');
    expect(moneyIn(100, { kind: 'usd' })).toBe('$100.00');
  });
  it('names the rate, its source and day', () => {
    expect(rateLine(rate)).toBe("1 $ = 12,172.12 UZS · Central Bank of Uzbekistan, 12.12.2026");
  });
});
