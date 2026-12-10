import { describe, expect, it } from 'vitest';
import { buildFuelRecord, type FuelRecord } from '../../../src/loads/fuelRecord';
import { LocalFuelStore, type KeyValue } from '../../../src/loads/fuelStore';

const mem = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const rec = (id: string, gallons = 100): FuelRecord => buildFuelRecord({
  load: { id, loadNo: null, broker: null, rate: null, weight: null, equipment: null, commodity: null,
    pickup: { when: null, address: 'a', zip: null }, delivery: { when: null, address: 'b', zip: null }, miles: { deadhead: null, loaded: null, total: null } },
  sim: { speedMph: 65, fuelGal: gallons, distanceM: 160934, reducedFidelity: false, terrainUsableFraction: 1 },
  weightLb: 70000, cruiseMph: 65, dieselPrice: 4, zipOnly: false, nowIso: '2026-12-09T00:00:00.000Z',
});

describe('LocalFuelStore', () => {
  it('saves, reads back after a reload, and notifies', async () => {
    const kv = mem();
    const s = new LocalFuelStore(kv);
    let n = 0;
    s.subscribe(() => n++);
    expect(await s.put(rec('a'))).toBe(true);
    expect(n).toBe(1);
    expect(new LocalFuelStore(kv).get('a')?.gallons).toBe(100);
  });

  it('never overwrites without replace', async () => {
    const s = new LocalFuelStore(mem());
    await s.put(rec('a', 100));
    expect(await s.put(rec('a', 200))).toBe(false);
    expect(s.get('a')?.gallons).toBe(100);
    expect(await s.put(rec('a', 200), { replace: true })).toBe(true);
    expect(s.get('a')?.gallons).toBe(200);
  });

  it('starts empty on corrupt data and skips bad records', () => {
    const kv = mem();
    kv.setItem('ep:fuel:v1', '{nope');
    expect(new LocalFuelStore(kv).all().size).toBe(0);
    kv.setItem('ep:fuel:v1', JSON.stringify({ a: rec('a'), b: { v: 1 }, c: rec('zzz') }));
    expect([...new LocalFuelStore(kv).all().keys()]).toEqual(['a']);
  });

  it('works without storage', async () => {
    const s = new LocalFuelStore(null);
    await s.put(rec('a'));
    expect(s.get('a')).not.toBeNull();
  });
});
