import { done, req } from '../trip/tripStore';
import type { HistoryTrip } from './types';
import type { FuelValidation } from './validation';

export async function historyIndex(factory: IDBFactory = indexedDB) {
  const open = factory.open('ep-history-index', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('trips', { keyPath: ['scope', 'id'] }).createIndex('scope', 'scope');
    open.result.createObjectStore('scores');
  };
  const db = await req(open);
  db.onversionchange = () => db.close();
  return {
    async read(scope: string): Promise<HistoryTrip[]> {
      return req(db.transaction('trips').objectStore('trips').index('scope').getAll(scope));
    },
    async update(scope: string, prior: HistoryTrip[], next: HistoryTrip[], scores: FuelValidation[]) {
      const tx = db.transaction(['trips', 'scores'], 'readwrite');
      const store = tx.objectStore('trips');
      const revisions = new Map(prior.map((t) => [t.id, t.sourceRevision]));
      for (const t of next) {
        if (revisions.get(t.id) !== t.sourceRevision) store.put({ ...t, scope });
        revisions.delete(t.id);
      }
      for (const id of revisions.keys()) store.delete([scope, id]);
      tx.objectStore('scores').put(scores, scope);
      await done(tx);
    },
  };
}
