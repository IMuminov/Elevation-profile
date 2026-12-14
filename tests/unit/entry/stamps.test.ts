import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { cleanSharedText, checkLoadText, sharedTextOf } from '../../../src/entry/loadText';
import { checkRate } from '../../../src/entry/loadActions';
import { readStampTime, stampCandidates, stampChoices, stampLabel, undoStamp } from '../../../src/entry/stamps';
import { memoryChangeStore } from '../../../src/sync/store';
import { createOutbox } from '../../../src/sync/outbox';
import type { LoadsAuth } from '../../../src/loads/auth';

const NOW = Date.parse('2026-12-14T18:00:00Z');
const load = (id: string, when: string | null, over: Partial<Load> = {}): Load => ({
  id, loadNo: id, broker: 'Made-up Freight', pickup: when ? { when, address: 'Springfield, XX', zip: null, city: 'Springfield', state: 'TX' } : null,
  delivery: null, miles: { deadhead: null, loaded: 100, total: 100 }, rate: null, weight: null, equipment: null, commodity: null, ...over,
} as Load);

describe('stampCandidates', () => {
  it('lists loads waiting for Picked up: no taps, pickup not more than 14 days ago, nearest first', () => {
    const loads = [load('a', '12-20-2026'), load('b', '12-14-2026'), load('c', '11-01-2026'), load('d', '12-13-2026', { pickedUpAt: '2026-12-13T10:00:00Z' }), load('e', null)];
    expect(stampCandidates('pickedUp', loads, NOW).map((l) => l.id)).toEqual(['b', 'a', 'e']);
  });
  it('lists loads waiting for Delivered: the picked-up ones first (newest tap), then those due today', () => {
    const loads = [
      load('p1', '12-10-2026', { pickedUpAt: '2026-12-10T10:00:00Z' }), load('p2', '12-12-2026', { pickedUpAt: '2026-12-12T10:00:00Z' }),
      load('due', '12-14-2026'), load('future', '12-20-2026'), load('done', '12-12-2026', { pickedUpAt: '2026-12-12T10:00:00Z', deliveredAt: '2026-12-13T10:00:00Z' }),
    ];
    expect(stampCandidates('delivered', loads, NOW).map((l) => l.id)).toEqual(['p2', 'p1', 'due']);
  });
  it('leaves out loads the bot has not read yet', () => {
    expect(stampCandidates('pickedUp', [load('x', '12-14-2026', { pending: true })], NOW)).toEqual([]);
  });
  it('gives the first load of each button', () => {
    const c = stampChoices([load('a', '12-14-2026')], NOW);
    expect(c.map((x) => `${x.kind}:${x.load.id}`)).toEqual(['pickedUp:a', 'delivered:a']);
    expect(stampChoices([], NOW)).toEqual([]);
  });
});

describe('undoStamp', () => {
  const auth = { kind: 'dev', value: 't' } as unknown as LoadsAuth;
  const make = (status: number | null) => {
    const sent: unknown[] = [];
    const box = createOutbox({ store: memoryChangeStore(), auth: () => auth, now: () => 1, online: () => true, send: async (c) => { sent.push(c.body); return { status, message: '' }; }, onSent: () => undefined });
    return { box, sent };
  };
  it('drops a stamp that is still waiting', async () => {
    const { box, sent } = make(503);
    const id = await box.add('load.stamp', '/loads/L1/stamp', { kind: 'pickedUp', at: 'x' });
    await box.flush();
    expect(await undoStamp(box, id, { id: 'L1' }, 'pickedUp')).toBe('discarded');
    expect(box.changes()).toEqual([]);
    expect(sent).toHaveLength(1);
  });
  it('clears a stamp the bot already has', async () => {
    const { box, sent } = make(200);
    const id = await box.add('load.stamp', '/loads/L1/stamp', { kind: 'delivered', at: '2026-12-14T10:00:00.000Z' });
    await box.flush();
    expect(await undoStamp(box, id, { id: 'L1' }, 'delivered')).toBe('cleared');
    await box.flush();
    expect(sent.at(-1)).toEqual({ kind: 'delivered', at: null });
  });
});

describe('readStampTime', () => {
  const now = new Date(2026, 11, 14, 12, 0);
  it('reads the device clock, and refuses the future and gaps', () => {
    const r = readStampTime('2026-12-14', '08:12', now);
    expect(r.ok && new Date(r.at).getHours()).toBe(8);
    expect(readStampTime('2026-12-15', '08:12', now).ok).toBe(false);
    expect(readStampTime('', '08:12', now).ok).toBe(false);
  });
  it('labels a saved time', () => { expect(stampLabel('2026-12-11T14:12:00')).toMatch(/^Fri \d{1,2}:12 [AP]M$/); expect(stampLabel(undefined)).toBe(''); });
});

describe('load text', () => {
  it('cleans shared text: trimmed, empty ignored, cut at the bot\'s limit', () => {
    expect(cleanSharedText('  hello\r\n ')).toBe('hello');
    expect(cleanSharedText('   ')).toBeNull();
    expect(cleanSharedText(5)).toBeNull();
    expect(cleanSharedText('x'.repeat(9000))).toHaveLength(8000);
    expect(sharedTextOf({ text: 'a load' })).toBe('a load');
    expect(sharedTextOf('plain')).toBe('plain');
    expect(sharedTextOf({})).toBeNull();
  });
  it('checks the form', () => {
    expect(checkLoadText('', '', checkRate)).toMatchObject({ ok: false, field: 'text' });
    expect(checkLoadText('x'.repeat(8001), '', checkRate)).toMatchObject({ ok: false, field: 'text' });
    expect(checkLoadText('a load', '', checkRate)).toEqual({ ok: true, text: 'a load', rate: null });
    expect(checkLoadText('a load', '$2,150', checkRate)).toEqual({ ok: true, text: 'a load', rate: 2150 });
    expect(checkLoadText('a load', '10', checkRate)).toMatchObject({ ok: false, field: 'rate' });
  });
  it('checks the rate like the bot: from 50 up to under 100,000', () => {
    expect(checkRate('50').ok).toBe(true);
    expect(checkRate('49.99').ok).toBe(false);
    expect(checkRate('99999').ok).toBe(true);
    expect(checkRate('100000').ok).toBe(false);
    expect(checkRate('abc').ok).toBe(false);
  });
});
