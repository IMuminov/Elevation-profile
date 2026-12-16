import { prepareDay } from '../trip/tripData';
import type { RecordedDay } from '../trip/types';
import { factsOf, type DayFacts } from '../work/dayFacts';

/** A single serial worker per import. A failed module load falls back to the original parser. */
export function dayProcessor(signal?: AbortSignal) {
  let worker: Worker | undefined;
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./dayWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      /* Worker disabled in this WebView */
    }
  }
  function close() {
    worker?.terminate();
    worker = undefined;
  }
  async function process(day: RecordedDay, madeAt: number) {
    if (signal?.aborted) return null;
    if (worker) {
      const w = worker;
      const result = await new Promise<DayFacts | null>((resolve) => {
        const abort = () => finish(null);
        const finish = (f: DayFacts | null) => {
          signal?.removeEventListener('abort', abort);
          w.onmessage = null;
          w.onerror = null;
          w.onmessageerror = null;
          resolve(f);
        };
        signal?.addEventListener('abort', abort, { once: true });
        w.onmessage = (e: MessageEvent<DayFacts>) => finish(e.data);
        w.onerror = (e) => {
          e.preventDefault();
          finish(null);
        };
        w.onmessageerror = abort;
        try {
          w.postMessage({ day, madeAt });
        } catch {
          finish(null);
        }
      });
      if (result || signal?.aborted) return result;
      close();
    }
    return factsOf(prepareDay(day), madeAt);
  }
  return { process, close };
}
