import { describe, expect, it } from 'vitest';
import { addRecent, loadRecent } from '../../src/state/recent';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const place = (n: number) => ({ label: `P${n}`, lngLat: [n, n] as [number, number], kind: 'city' });

describe('recent searches', () => {
  it('caps at 8, dedupes and orders newest first', () => {
    const s = mem();
    for (let i = 0; i < 10; i++) addRecent(place(i), s);
    addRecent(place(5), s);
    const r = loadRecent(s);
    expect(r).toHaveLength(8);
    expect(r[0]?.label).toBe('P5');
    expect(r.filter((p) => p.label === 'P5')).toHaveLength(1);
  });
  it('ignores corrupt storage', () => {
    const s = mem();
    s.setItem('ep:recent:v1', '{oops');
    expect(loadRecent(s)).toEqual([]);
    s.setItem('ep:recent:v1', JSON.stringify([{ label: 1 }, place(1)]));
    expect(loadRecent(s)).toEqual([place(1)]);
  });
});
