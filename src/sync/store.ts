// Where the outbox and the offline copy are kept on the device: IndexedDB `ep-sync` (stores `kv` and `outbox`), with an
// in-memory twin for tests and for browsers that cannot open IndexedDB.
import { SYNC } from '../config';
import type { Change } from './types';

export interface ChangeStore {
  all(): Promise<Change[]>;
  put(c: Change): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}
export interface KvStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export function memoryChangeStore(): ChangeStore {
  const m = new Map<string, Change>();
  return {
    all: async () => [...m.values()].sort((a, b) => a.createdAt - b.createdAt),
    put: async (c) => { m.set(c.id, structuredClone(c)); },
    remove: async (id) => { m.delete(id); },
    clear: async () => { m.clear(); },
  };
}
export function memoryKv(): KvStore {
  const m = new Map<string, unknown>();
  return {
    get: async <T>(k: string) => (m.has(k) ? (structuredClone(m.get(k)) as T) : null),
    set: async (k, v) => { m.set(k, structuredClone(v)); },
    remove: async (k) => { m.delete(k); },
  };
}

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const finish = (tx: IDBTransaction): Promise<void> => new Promise((ok, fail) => { tx.oncomplete = () => ok(); tx.onerror = () => fail(tx.error); tx.onabort = () => fail(tx.error); });

let dbP: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  dbP ??= new Promise((ok, fail) => {
    const r = indexedDB.open(SYNC.dbName, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('outbox', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbP = null; fail(r.error); };
  });
  return dbP;
}
async function open(name: 'kv' | 'outbox', mode: IDBTransactionMode): Promise<{ s: IDBObjectStore; tx: IDBTransaction }> {
  const tx = (await openDb()).transaction(name, mode);
  return { s: tx.objectStore(name), tx };
}

export function idbChangeStore(): ChangeStore {
  return {
    async all() {
      const { s } = await open('outbox', 'readonly');
      return ((await req(s.getAll())) as Change[]).sort((a, b) => a.createdAt - b.createdAt);
    },
    async put(c) { const { s, tx } = await open('outbox', 'readwrite'); s.put(c); await finish(tx); },
    async remove(id) { const { s, tx } = await open('outbox', 'readwrite'); s.delete(id); await finish(tx); },
    async clear() { const { s, tx } = await open('outbox', 'readwrite'); s.clear(); await finish(tx); },
  };
}
export function idbKv(): KvStore {
  return {
    async get<T>(key: string) { const { s } = await open('kv', 'readonly'); return ((await req(s.get(key))) as T | undefined) ?? null; },
    async set(key, value) { const { s, tx } = await open('kv', 'readwrite'); s.put(value, key); await finish(tx); },
    async remove(key) { const { s, tx } = await open('kv', 'readwrite'); s.delete(key); await finish(tx); },
  };
}

/** IndexedDB when there is one, else memory. */
export function defaultStores(): { changes: ChangeStore; kv: KvStore } {
  if (typeof indexedDB === 'undefined') return { changes: memoryChangeStore(), kv: memoryKv() };
  return { changes: idbChangeStore(), kv: idbKv() };
}
