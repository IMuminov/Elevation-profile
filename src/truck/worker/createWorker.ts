import type { WorkerLike } from './simulationClient';

/** Vite module worker; kept in its own file so unit tests never import it. Null when Workers are unavailable. */
export function createRouteWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./routeSimulationWorker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}
