import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { cleanSharedText, checkLoadText, sharedTextOf } from '../../../src/entry/loadText';
import { checkRate } from '../../../src/entry/loadActions';
import { readStampTime, stampCandidates, stampChoices, stampConflict, stampLabel } from '../../../src/entry/stamps';
import { undoChange } from '../../../src/ui/undo';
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
  it('lists loads waiting for Delivered: the picked-up ones first (newest tap), then those due today; one picked up before another goes last', () => {
    const loads = [
      load('p1', '12-10-2026', { pickedUpAt: '2026-12-10T10:00:00Z' }), load('p2', '12-12-2026', { pickedUpAt: '2026-12-12T10:00:00Z' }),
      load('due', '12-14-2026'), load('future', '12-20-2026'), load('done', '12-12-2026', { pickedUpAt: '2026-12-12T10:00:00Z', deliveredAt: '2026-12-13T10:00:00Z' }),
    ];
    expect(stampCandidates('delivered', loads, NOW).map((l) => l.id)).toEqual(['p2', 'due', 'p1']);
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

describe('a change held for Undo', () => {
  const auth = { kind: 'dev', value: 't' } as unknown as LoadsAuth;
  const make = () => {
    const sent: unknown[] = [];
    let t = 1_000;
    const box = createOutbox({ store: memoryChangeStore(), auth: () => auth, now: () => t, online: () => true, send: async (c) => { sent.push(c.body); return { status: 200, message: '' }; }, onSent: () => undefined });
    return { box, sent, later: (ms: number) => { t += ms; } };
  };
  it('is not sent during its hold, and Undo drops it', async () => {
    const { box, sent } = make();
    const id = await box.add('load.stamp', '/loads/L1/stamp', { kind: 'pickedUp', at: 'x' }, { holdMs: 8_000 });
    await box.flush();
    expect(sent).toHaveLength(0);
    expect(await undoChange(box, id)).toBe(true);
    expect(box.changes()).toEqual([]);
  });
  it('is sent once the hold is over; then Undo is too late', async () => {
    const { box, sent, later } = make();
    const id = await box.add('load.stamp', '/loads/L1/stamp', { kind: 'delivered', at: 'y' }, { holdMs: 8_000 });
    await box.flush();
    expect(sent).toHaveLength(0);
    later(8_001);
    await box.flush();
    expect(sent).toEqual([{ kind: 'delivered', at: 'y' }]);
    expect(await undoChange(box, id)).toBe(false);
  });
  it('holds back the changes saved after it, so their order is kept', async () => {
    const { box, sent, later } = make();
    await box.add('load.stamp', '/loads/L1/stamp', { kind: 'pickedUp', at: 'a' }, { holdMs: 8_000 });
    await box.add('load.weight', '/loads/L1/weight', { scaleLbs: 70_000 });
    await box.flush();
    expect(sent).toHaveLength(0);
    later(9_000);
    await box.flush();
    expect(sent).toEqual([{ kind: 'pickedUp', at: 'a' }, { scaleLbs: 70_000 }]);
  });
});

describe('readStampTime', () => {
  const now = new Date('2026-12-14T17:00:00Z');
  it('reads the clock it is given, and refuses the future and gaps', () => {
    const r = readStampTime('2026-12-14', '08:12', now, 'America/New_York');
    expect(r.ok && r.at).toBe('2026-12-14T13:12:00.000Z');
    expect(readStampTime('2026-12-15', '08:12', now, 'America/Denver').ok).toBe(false);
    expect(readStampTime('', '08:12', now, 'America/Denver').ok).toBe(false);
  });
  it('labels a saved time', () => { expect(stampLabel('2026-12-11T14:12:00Z', 'America/Denver')).toBe('Fri 7:12 AM'); expect(stampLabel(undefined, 'America/Denver')).toBe(''); });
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

// Owner, 2026-12-16: an old load picked up and never tapped Delivered took this morning's Delivered tap.
describe('Delivered on the right load, and a time that does not fit', () => {
  const T = Date.parse('2026-12-16T10:39:00Z');
  const at = (when: string) => ({ when, address: 'Springfield, XX', zip: null, city: 'Springfield', state: 'TX' });
  const OLD = load('old', '12-08-2026 16:00', { pickedUpAt: '2026-12-08T21:00:00.000Z', delivery: at('12-10-2026 08:00') } as Partial<Load>);
  const MID = load('mid', '12-12-2026 06:00', { delivery: at('12-13-2026 05:00') } as Partial<Load>);
  const NEW = load('new', '12-15-2026 06:00', { delivery: at('12-16-2026 05:00') } as Partial<Load>);

  it('the old load picked up days ago comes after the load due now', () => {
    expect(stampCandidates('delivered', [OLD, NEW], T).map((l) => l.id)).toEqual(['new', 'old']);
    expect(stampChoices([OLD, NEW], T).find((c) => c.kind === 'delivered')?.load.id).toBe('new');
  });
  it('Delivered on the old load now: another load was picked up in between', () => {
    expect(stampConflict(OLD, 'delivered', T, [OLD, MID, NEW])?.load.id).toBe('mid'); // NEW's pickup is within a day of the tap
    expect(stampConflict(OLD, 'delivered', Date.parse('2026-12-10T14:00:00Z'), [OLD, MID, NEW])).toBeNull();
  });
  it('the next load on the same day never warns; a tapped Picked up in between does', () => {
    const A = load('a', '12-15-2026 06:00', { pickedUpAt: '2026-12-15T11:00:00.000Z' });
    const B = load('b', '12-16-2026 08:00');
    expect(stampConflict(A, 'delivered', Date.parse('2026-12-16T14:00:00Z'), [A, B])).toBeNull();
    const Bt = { ...B, pickedUpAt: '2026-12-16T13:00:00.000Z' };
    expect(stampConflict(A, 'delivered', Date.parse('2026-12-16T14:00:00Z'), [A, Bt])?.load.id).toBe('b');
    expect(stampConflict(A, 'delivered', Date.parse('2026-12-16T12:00:00Z'), [A, Bt])).toBeNull();
  });
  it('Picked up on an old load days late, after another load: warns', () => {
    const O = load('o', '12-08-2026 16:00');
    expect(stampConflict(O, 'pickedUp', T, [O, MID])?.load.id).toBe('mid');
    expect(stampConflict(MID, 'pickedUp', T, [O, MID])).toBeNull();
  });
});
