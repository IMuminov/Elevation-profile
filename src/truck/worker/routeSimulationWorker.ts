import { handleScenarioRequest, handleTripModelRequest, isScenarioRequest, isTripModelRequest } from './handler';

/** Dedicated worker entry. Cancellation = the client terminates this worker; stale answers are dropped by version. */
interface WorkerScope {
  onmessage: ((e: { data: unknown }) => void) | null;
  postMessage(m: unknown): void;
}
const scope = self as unknown as WorkerScope;
scope.onmessage = (e) => {
  if (isScenarioRequest(e.data)) scope.postMessage(handleScenarioRequest(e.data));
  else if (isTripModelRequest(e.data)) scope.postMessage(handleTripModelRequest(e.data));
};
