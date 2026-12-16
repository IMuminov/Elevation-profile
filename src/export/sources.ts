// The browser's sources of the data export (src/export/exportData.ts): localStorage, every IndexedDB database, a fresh
// read of the bot, and the work model.
import { EXPORT_DB } from './names';
import { fetchLoadsData } from '../loads/api';
import { loadAuth } from '../loads/auth';
import type { ExportSources, StoreDump } from './exportData';

const req = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

/** Every store of every database this site has (the known ones where the browser cannot list them). */
export async function allDatabases(factory: IDBFactory = indexedDB): Promise<StoreDump[]> {
  let names: string[] = [];
  try { names = (await factory.databases()).map((d) => d.name ?? '').filter(Boolean); } catch { /* older browser */ }
  if (!names.length) names = [...EXPORT_DB.knownDatabases];
  const out: StoreDump[] = [];
  for (const name of names) {
    let db: IDBDatabase;
    try { db = await req(factory.open(name)); } catch { continue; }
    try {
      for (const store of Array.from(db.objectStoreNames)) {
        const tx = db.transaction(store, 'readonly');
        const os = tx.objectStore(store);
        const [keys, values] = await Promise.all([req(os.getAllKeys()), req(os.getAll())]);
        out.push({ db: name, store, records: keys.map((key, i) => ({ key, value: values[i] })) });
      }
    } finally { db.close(); }
  }
  return out;
}

/** The sources of this app. `work` gives the work model (none on a page without loads). */
export function browserSources(work: (() => Promise<unknown>) | null): ExportSources {
  return {
    now: new Date(),
    storage: {
      keys: () => { try { return Object.keys(localStorage); } catch { return []; } },
      get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    },
    databases: () => allDatabases(),
    bot: async () => { const auth = loadAuth(); return auth ? fetchLoadsData(auth) : null; },
    work: async () => {
      if (!work) return null;
      const m = (await work()) as Record<string, unknown> | null;
      if (!m) return null;
      // the recorded track is in the day facts already; the rest as the app worked it out
      return Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'track' && k !== 'engine'));
    },
    appVersion: `${location.origin}${location.pathname} · ${navigator.userAgent}`,
  };
}
