// Runs `computeDriving` in a worker; where there is none (or it fails to start) on the page, which `computeDriving`
// gives back to the browser between loads.
import { assembleInput, type InputParts } from './appInput';
import { computeDriving, type DrivingView } from './view';

export function runDriving(parts: InputParts, signal?: AbortSignal): Promise<DrivingView> {
  const here = (): Promise<DrivingView> => computeDriving(assembleInput(parts));
  if (typeof Worker === 'undefined') return here();
  return new Promise((resolve, reject) => {
    let worker: Worker;
    const done = (): void => { signal?.removeEventListener('abort', stop); worker.terminate(); };
    const stop = (): void => { done(); reject(new DOMException('Stopped', 'AbortError')); };
    const fallBack = (): void => { done(); here().then(resolve, reject); };
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch {
      here().then(resolve, reject);
      return;
    }
    signal?.addEventListener('abort', stop, { once: true });
    worker.onmessage = (e: MessageEvent<DrivingView | null>) => {
      if (!e.data) { fallBack(); return; }
      done();
      resolve(e.data);
    };
    worker.onerror = (e) => { e.preventDefault(); fallBack(); };
    try { worker.postMessage(parts); } catch { fallBack(); }
  });
}
