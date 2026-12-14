import { NATIVE_APP } from '../config';
import { decodeMessage, encodeRequest, NativeError, type Pending } from './protocol';

export interface NativePort {
  postMessage(s: string): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}

export interface NativeInfo {
  versionCode: number;
  versionName: string;
  bridge: number;
  methods: string[];
}

export interface Bridge {
  isNative(): boolean;
  call<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  has(method: string): Promise<boolean>;
  onEvent(name: string, fn: (data: unknown) => void): () => void;
  info(): Promise<NativeInfo | null>;
}

const timeoutFor = (method: string): number => (method === 'file.save' ? NATIVE_APP.fileTimeoutMs : NATIVE_APP.callTimeoutMs);

/** The bridge over a port; `null` is a browser. The port is injected so tests need no window. */
export function createBridge(port: NativePort | null): Bridge {
  const pending = new Map<number, Pending>();
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  let nextId = 1;
  let started = false;
  let infoPromise: Promise<NativeInfo | null> | null = null;

  const start = (): void => {
    if (started || !port) return;
    started = true;
    port.onmessage = (e) => {
      const m = decodeMessage(e.data);
      if (!m) return;
      if (m.kind === 'event') {
        listeners.get(m.name)?.forEach((fn) => fn(m.data));
        return;
      }
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.ok) p.resolve(m.result);
      else p.reject(new NativeError(m.error.code, m.error.message));
    };
    send('app.ready', undefined, NATIVE_APP.callTimeoutMs).catch(() => {});
  };

  const send = (method: string, params: Record<string, unknown> | undefined, timeoutMs: number): Promise<unknown> =>
    new Promise((resolve, reject) => {
      if (!port) {
        reject(new NativeError('unavailable', 'This only works in the Android app.'));
        return;
      }
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new NativeError('timeout', 'The app did not answer.'));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      port.postMessage(encodeRequest(id, method, params));
    });

  const info = (): Promise<NativeInfo | null> => {
    if (!port) return Promise.resolve(null);
    infoPromise ??= call<NativeInfo>('app.info').catch(() => null);
    return infoPromise;
  };

  function call<T>(method: string, params?: Record<string, unknown>, timeoutMs: number = timeoutFor(method)): Promise<T> {
    start();
    return send(method, params, timeoutMs) as Promise<T>;
  }

  return {
    isNative: () => port !== null,
    call,
    has: async (method) => (await info())?.methods.includes(method) ?? false,
    onEvent(name, fn) {
      start(); // listener first, then app.ready: queued events arrive after this
      let set = listeners.get(name);
      if (!set) listeners.set(name, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
      };
    },
    info,
  };
}

let shared: Bridge | null = null;
const bridge = (): Bridge => (shared ??= createBridge(typeof window === 'undefined' ? null : (window.ElevationNative ?? null)));

export const isNative = (): boolean => bridge().isNative();
export const call = <T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T> => bridge().call<T>(method, params, timeoutMs);
export const has = (method: string): Promise<boolean> => bridge().has(method);
export const onEvent = (name: string, fn: (data: unknown) => void): (() => void) => bridge().onEvent(name, fn);
export const nativeInfo = (): Promise<NativeInfo | null> => bridge().info();
