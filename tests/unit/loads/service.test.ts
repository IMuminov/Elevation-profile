// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadsError, type Load, type LoadsData } from '../../../src/loads/api';
import { loadAuth, saveAuth } from '../../../src/loads/auth';
import { createLoadsService } from '../../../src/loads/service';

const load = (id: string): Load => ({ id, rate: 1000 } as unknown as Load);
const data = (...ids: string[]): LoadsData => ({ loads: ids.map(load) });
const NOW = new Date('2026-12-12T15:04:00');

beforeEach(() => { localStorage.clear(); });

describe('createLoadsService', () => {
  it('asks nothing while logged out, and has no loads', async () => {
    const fetch = vi.fn(async () => data('a'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    expect(await svc.ready()).toEqual([]);
    expect(await svc.sync()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(svc.status().phase).toBe('idle');
  });

  it('reads the bot once for callers that ask together, and hands the loads to the fuel job', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn(async () => data('a', 'b'));
    const fuel = { hydrate: vi.fn(), setLoads: vi.fn() };
    const svc = createLoadsService({ fetch, fuel, now: () => NOW });
    const seen: string[] = [];
    svc.subscribe(() => seen.push(svc.status().phase));
    const [a, ok] = await Promise.all([svc.ready(), svc.sync()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.map((l) => l.id)).toEqual(['a', 'b']);
    expect(ok).toBe(true);
    expect(seen).toEqual(['updating', 'updated']);
    expect(svc.status().text).toMatch(/^Updated 3:04/);
    expect(fuel.setLoads).toHaveBeenCalledTimes(1);
    // the loads are there now: ready() does not ask again, sync() does
    await svc.ready();
    expect(fetch).toHaveBeenCalledTimes(1);
    await svc.sync();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the saved loads when a later read fails, and says so', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn<() => Promise<LoadsData>>().mockResolvedValueOnce(data('a')).mockRejectedValueOnce(new Error('The bot is not reachable.'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    await svc.ready();
    expect(await svc.sync()).toBe(false);
    expect(svc.current().map((l) => l.id)).toEqual(['a']);
    expect(svc.status()).toMatchObject({ phase: 'error', text: 'Not updated: The bot is not reachable.' });
  });

  it('reports the error itself when there is nothing saved', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const svc = createLoadsService({ fetch: async () => { throw new Error('No connection'); }, now: () => NOW });
    expect(await svc.ready()).toEqual([]);
    expect(svc.status()).toMatchObject({ phase: 'error', text: 'No connection' });
  });

  it('drops a login the bot refuses and keeps the reason for the login screen', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn<() => Promise<LoadsData>>().mockResolvedValueOnce(data('a')).mockRejectedValueOnce(new LoadsError('login', 'Log in with Telegram again.'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    await svc.ready();
    await svc.refresh();
    expect(loadAuth()).toBeNull();
    expect(svc.current()).toEqual([]);
    expect(svc.status()).toMatchObject({ phase: 'idle', loginNote: 'Log in with Telegram again.' });
  });
});

describe('createLoadsService status and refreshIfStale', () => {
  it('says whether a login is saved and when the bot last answered', async () => {
    let t = NOW.getTime();
    const svc = createLoadsService({ fetch: async () => data('a'), now: () => new Date(t) });
    expect(svc.status()).toMatchObject({ loggedIn: false, readAt: null });
    saveAuth({ kind: 'tg', value: 'x' });
    expect(svc.status().loggedIn).toBe(true); // a login saved outside the service shows at once
    await svc.refresh();
    expect(svc.status()).toMatchObject({ phase: 'updated', loggedIn: true, readAt: t });
    t += 60_000;
    saveAuth(null);
    await svc.refresh();
    expect(svc.status()).toMatchObject({ phase: 'idle', loggedIn: false, readAt: null });
    expect(svc.current()).toEqual([]);
  });

  it('a failed read keeps the time of the last answer', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn<() => Promise<LoadsData>>().mockResolvedValueOnce(data('a')).mockRejectedValueOnce(new Error('down'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    await svc.refresh();
    await svc.refresh();
    expect(svc.status()).toMatchObject({ phase: 'error', readAt: NOW.getTime() });
  });

  it('refreshIfStale reads once inside the gap, shares a read under way, and reads again after the gap', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    let t = NOW.getTime();
    const fetch = vi.fn(async () => data('a'));
    const svc = createLoadsService({ fetch, now: () => new Date(t) });
    await Promise.all([svc.refreshIfStale(10_000), svc.refreshIfStale(10_000)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    t += 5_000;
    await svc.refreshIfStale(10_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    t += 6_000;
    await svc.refreshIfStale(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await svc.refresh(); // an explicit refresh always reads
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('offline copy', () => {
  const memory = () => {
    let saved: { data: LoadsData; asOf: number } | null = null;
    return { load: async () => saved, save: async (d: LoadsData, asOf: number) => { saved = { data: d, asOf }; }, clear: async () => { saved = null; }, peek: () => saved };
  };
  it('keeps the last good answer, and shows it as stale when the bot cannot be reached', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const cache = memory();
    const ok = createLoadsService({ fetch: async () => data('a', 'b'), cache, now: () => NOW });
    await ok.sync();
    expect(ok.status().stale).toBe(false);
    expect(cache.peek()?.data.loads).toHaveLength(2);
    const down = createLoadsService({ fetch: async () => { throw new LoadsError('other', 'No connection'); }, cache, now: () => NOW });
    await down.sync();
    expect(down.current().map((l) => l.id)).toEqual(['a', 'b']);
    expect(down.status().stale).toBe(true);
    expect(down.status().asOf).toBe(NOW.getTime());
  });
  it('a fresh refresh (after a change was sent) does not reuse a read that started before it', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    let release: (d: LoadsData) => void = () => {};
    const fetch = vi.fn<() => Promise<LoadsData>>()
      .mockImplementationOnce(() => new Promise<LoadsData>((r) => { release = r; }))
      .mockResolvedValueOnce(data('new'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    const old = svc.refresh();
    expect(svc.refresh()).toBe(old); // an ordinary refresh shares it
    await svc.refresh({ fresh: true });
    release(data('old')); // the older answer comes in late and is dropped (its request was aborted)
    await old;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(svc.current().map((l) => l.id)).toEqual(['new']);
  });

  it('forgets the copy on logout', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const cache = memory();
    const svc = createLoadsService({ fetch: async () => data('a'), cache, now: () => NOW });
    await svc.sync();
    saveAuth(null);
    await svc.refresh();
    expect(cache.peek()).toBeNull();
    expect(svc.current()).toEqual([]);
  });
});
