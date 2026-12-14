import { describe, expect, it, vi } from 'vitest';
import { createBridge, type NativePort } from '../../../src/native/bridge';
import { NativeError } from '../../../src/native/protocol';

function fakePort() {
  const sent: { id: number; method: string; params?: unknown }[] = [];
  const port: NativePort = {
    onmessage: null,
    postMessage(s) {
      sent.push(JSON.parse(s));
    },
  };
  const reply = (id: number, result: unknown) => port.onmessage?.({ data: JSON.stringify({ id, ok: true, result }) });
  const fail = (id: number, code: string, message: string) => port.onmessage?.({ data: JSON.stringify({ id, ok: false, error: { code, message } }) });
  const event = (name: string, data: unknown) => port.onmessage?.({ data: JSON.stringify({ event: name, data }) });
  const find = (method: string) => sent.find((m) => m.method === method);
  return { port, sent, reply, fail, event, find };
}

describe('native bridge', () => {
  it('sends app.ready on first use, after the listener is set', async () => {
    const f = fakePort();
    const b = createBridge(f.port);
    void b.call('x').catch(() => {});
    expect(f.port.onmessage).not.toBeNull();
    expect(f.sent[0]?.method).toBe('app.ready');
  });

  it('matches replies by id, even out of order', async () => {
    const f = fakePort();
    const b = createBridge(f.port);
    const p1 = b.call<string>('a');
    const p2 = b.call<string>('b');
    const idA = f.find('a')!.id;
    const idB = f.find('b')!.id;
    f.reply(idB, 'B');
    f.reply(idA, 'A');
    expect(await p1).toBe('A');
    expect(await p2).toBe('B');
  });

  it('an error reply rejects with its code', async () => {
    const f = fakePort();
    const b = createBridge(f.port);
    const p = b.call('a');
    f.fail(f.find('a')!.id, 'bad_params', 'Nope.');
    await expect(p).rejects.toMatchObject({ code: 'bad_params', message: 'Nope.' });
  });

  it('times out with code timeout', async () => {
    vi.useFakeTimers();
    try {
      const f = fakePort();
      const p = createBridge(f.port).call('slow', undefined, 1000);
      const assertion = expect(p).rejects.toBeInstanceOf(NativeError);
      await vi.advanceTimersByTimeAsync(1001);
      await assertion;
      await expect(p).rejects.toMatchObject({ code: 'timeout' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('delivers events and stops after unsubscribe', () => {
    const f = fakePort();
    const b = createBridge(f.port);
    const seen: unknown[] = [];
    const off = b.onEvent('share.text', (d) => seen.push(d));
    f.event('share.text', 1);
    off();
    f.event('share.text', 2);
    expect(seen).toEqual([1]);
  });

  it('has() is false in a browser and reads app.info.methods in the app', async () => {
    const browser = createBridge(null);
    expect(browser.isNative()).toBe(false);
    expect(await browser.has('file.save')).toBe(false);
    expect(await browser.info()).toBeNull();
    await expect(browser.call('x')).rejects.toMatchObject({ code: 'unavailable' });

    const f = fakePort();
    const b = createBridge(f.port);
    const has = b.has('file.save');
    f.reply(f.find('app.info')!.id, { versionCode: 1, versionName: '0.5.1', bridge: 1, methods: ['app.info', 'file.save'] });
    expect(await has).toBe(true);
    expect(await b.has('trip.days')).toBe(false);
    expect(f.sent.filter((m) => m.method === 'app.info')).toHaveLength(1); // asked once
  });
});
