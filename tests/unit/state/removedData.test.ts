// The one-time removal of a removed feature's saved data.
import { describe, expect, it } from 'vitest';
import { removeRetiredData } from '../../../src/state/removedData';

function storage(seed: Record<string, string>) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

function factory(deleted: string[], fail = false): IDBFactory {
  return {
    deleteDatabase(name: string) {
      const request = { onsuccess: null as (() => void) | null, onerror: null as (() => void) | null };
      queueMicrotask(() => {
        if (fail) return request.onerror?.();
        deleted.push(name);
        request.onsuccess?.();
      });
      return request;
    },
  } as unknown as IDBFactory;
}

describe('removeRetiredData', () => {
  it('removes the old keys and databases once, and leaves everything else', async () => {
    const s = storage({ 'history:1': '{}', 'history:null': '{}', 'ep:wx-route-rests': 'off', 'ep:fillups': '[]' });
    const deleted: string[] = [];
    expect(await removeRetiredData(s, factory(deleted))).toBe(true);
    expect(deleted).toEqual(['ep-history-index', 'ep-departure-forecasts']);
    expect([...s.map.keys()].sort()).toEqual(['ep:fillups', 'ep:removed-data-1']);
    expect(await removeRetiredData(s, factory(deleted))).toBe(true);
    expect(deleted).toHaveLength(2);
  });
  it('tries again on the next start when a database could not be deleted', async () => {
    const s = storage({});
    expect(await removeRetiredData(s, factory([], true))).toBe(false);
    expect(s.map.has('ep:removed-data-1')).toBe(false);
    expect(await removeRetiredData(s, null)).toBe(false);
  });
});
