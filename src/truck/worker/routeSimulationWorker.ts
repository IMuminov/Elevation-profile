import { handleScenarioRequest, isScenarioRequest } from './handler';

/** Dedicated worker entry. Cancellation = the client terminates this worker; stale answers are dropped by version. */
interface WorkerScope {
  onmessage: ((e: { data: unknown }) => void) | null;
  postMessage(m: unknown): void;
}
const scope = self as unknown as WorkerScope;
scope.onmessage = (e) => {
  if (isScenarioRequest(e.data)) scope.postMessage(handleScenarioRequest(e.data));
};
