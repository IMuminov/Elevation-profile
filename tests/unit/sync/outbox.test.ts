import { describe, expect, it } from 'vitest';
import type { LoadsAuth } from '../../../src/loads/auth';
import { createOutbox } from '../../../src/sync/outbox';
import { memoryChangeStore } from '../../../src/sync/store';
import type { Change } from '../../../src/sync/types';

const AUTH = { kind: 'dev', token: 't' } as unknown as LoadsAuth;
function make(results: Array<{ status: number | null; message: string }>, over: { online?: boolean; auth?: LoadsAuth | null } = {}) {
  const sent: string[] = [];
  const store = memoryChangeStore();
  let n = 0;
  let sentCount = 0;
  const box = createOutbox({
    store, auth: () => (over.auth === undefined ? AUTH : over.auth), now: () => 1_000_000 + n * 100_000, online: () => over.online !== false,
    send: async (c: Change) => { sent.push(c.path); return results.shift() ?? { status: 200, message: '' }; },
    onSent: () => { sentCount++; }, uuid: () => `id${++n}`,
  });
  return { box, sent, store, sentCount: () => sentCount };
}

describe('outbox', () => {
  it('a fill-up deleted while its add is out is still deleted on the bot', async () => {
    const store = memoryChangeStore();
    const sent: string[] = [];
    let release: () => void = () => {};
    let n = 0;
    const box = createOutbox({
      store, auth: () => AUTH, now: () => 1_000_000, online: () => true, onSent: () => {}, uuid: () => `id${++n}`,
      send: async (c: Change) => {
        sent.push(c.path);
        if (c.kind === 'fuelup.add') await new Promise<void>((r) => { release = r; });
        return { status: 200, message: '' };
      },
    });
    await box.add('fuelup.add', '/fuelups', { id: 'F1' });
    await Promise.resolve();
    await box.add('fuelup.delete', '/fuelups/F1/delete', {}); // the add's request is still out
    release();
    await box.flush();
    await box.flush();
    expect(sent).toEqual(['/fuelups', '/fuelups/F1/delete']);
    expect(box.changes()).toEqual([]);
  });
  it('a fill-up whose add got no answer is still deleted on the bot', async () => {
    const t = make([{ status: null, message: '' }]);
    await t.box.add('fuelup.add', '/fuelups', { id: 'F1' });
    await t.box.flush();
    await t.box.add('fuelup.delete', '/fuelups/F1/delete', {});
    expect(t.box.changes().map((c) => c.kind)).toEqual(['fuelup.add', 'fuelup.delete']);
  });
  it('sends a change and forgets it; onSent fires once', async () => {
    const t = make([]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t.box.flush();
    expect(t.sent).toEqual(['/loads/L1/rate']);
    expect(t.box.changes()).toEqual([]);
    expect(await t.store.all()).toEqual([]);
    expect(t.sentCount()).toBe(1);
  });
  it('keeps a change when there is no connection, and it survives a restart', async () => {
    const t = make([{ status: null, message: '' }]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t.box.flush();
    expect(t.box.changes()).toHaveLength(1);
    expect(t.box.changes()[0]).toMatchObject({ state: 'waiting' });
    expect(await t.store.all()).toHaveLength(1);
  });
  it('does not try while offline', async () => {
    const t = make([], { online: false });
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t.box.flush();
    expect(t.sent).toEqual([]);
    expect(t.box.changes()).toHaveLength(1);
  });
  it('a refused change stays with the bot\'s words and does not block the next', async () => {
    const t = make([{ status: 400, message: 'Rate is too high' }]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 999999 });
    await t.box.flush();
    await t.box.add('load.rate', '/loads/L2/rate', { rate: 1 });
    await t.box.flush();
    expect(t.sent).toEqual(['/loads/L1/rate', '/loads/L2/rate']);
    expect(t.box.changes()).toHaveLength(1);
    expect(t.box.changes()[0]).toMatchObject({ state: 'refused', message: 'Rate is too high' });
  });
  it('Try again re-sends a refused change; Discard drops it', async () => {
    const t = make([{ status: 400, message: 'No' }]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t.box.flush();
    const id = t.box.changes()[0]?.id ?? '';
    await t.box.retry(id);
    expect(t.box.changes()).toEqual([]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 2 });
    const t2 = make([{ status: 400, message: 'No' }]);
    await t2.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t2.box.flush();
    await t2.box.discard(t2.box.changes()[0]?.id ?? '');
    expect(t2.box.changes()).toEqual([]);
  });
  it('stops at a 401 and keeps everything; clear forgets all', async () => {
    const t = make([{ status: 401, message: '' }, { status: 401, message: '' }, { status: 401, message: '' }]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t.box.add('load.rate', '/loads/L2/rate', { rate: 2 });
    await t.box.flush();
    expect(t.box.changes()).toHaveLength(2);
    await t.box.clear();
    expect(t.box.changes()).toEqual([]);
    expect(await t.store.all()).toEqual([]);
  });
  it('notifies subscribers', async () => {
    const t = make([{ status: null, message: '' }]);
    let n = 0;
    t.box.subscribe(() => { n++; });
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    expect(n).toBeGreaterThan(0);
  });
});

describe('outbox waits between tries', () => {
  it('a forced flush skips the wait', async () => {
    const t = make([{ status: null, message: '' }]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 });
    await t.box.flush();
    expect(t.sent).toHaveLength(1);
    await t.box.flush(); // 5 s have not passed
    expect(t.sent).toHaveLength(1);
    await t.box.flush(true);
    expect(t.sent).toHaveLength(2);
    expect(t.box.changes()).toEqual([]);
  });
});

describe('outbox forced flush during a flush', () => {
  it('goes again after the one under way', async () => {
    const t = make([{ status: null, message: '' }]);
    await t.box.add('load.rate', '/loads/L1/rate', { rate: 1 }); // starts a flush that fails
    const forced = t.box.flush(true);
    await forced;
    expect(t.sent).toHaveLength(2);
    expect(t.box.changes()).toEqual([]);
  });
});
