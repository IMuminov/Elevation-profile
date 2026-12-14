// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { acquireWakeLock, type KeepAwakeBridge } from '../../../src/live/wakeLock';

const fake = (native: boolean, methods: string[]) => {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const b: KeepAwakeBridge = {
    isNative: () => native,
    has: async (m) => methods.includes(m),
    call: async (method, params) => {
      calls.push({ method, params });
      return {};
    },
  };
  return { b, calls };
};

describe('wake lock choice', () => {
  it('uses the app when it supports keepAwake, and turns it off on release', async () => {
    const { b, calls } = fake(true, ['screen.keepAwake']);
    const release = acquireWakeLock(b);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ method: 'screen.keepAwake', params: { on: true } });
    release();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.params).toEqual({ on: false });
  });

  it('uses the browser lock in a browser', async () => {
    const request = vi.fn(async () => ({ release: async () => {} }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    const { b, calls } = fake(false, []);
    const release = acquireWakeLock(b);
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    release();
    expect(calls).toHaveLength(0);
  });
});
