import { handleTripModelRequest } from './handler';
import type { TripModelRequest, TripModelResponse } from './protocol';
import type { WorkerLike } from './simulationClient';

export type TripModelPayload = Omit<TripModelRequest, 'kind' | 'version'>;

/**
 * Runs the trip model's counterfactuals in the route-simulation worker. A newer `run` supersedes the older one (that
 * resolves null and its worker is ended, since a busy worker cannot be interrupted). Falls back to the main thread
 * (after yielding to the event loop) when there is no worker or it fails.
 */
export class TripModelClient {
  private version = 0;
  private worker: WorkerLike | null = null;
  private resolve: ((v: number[][] | null) => void) | null = null;

  constructor(private readonly factory: (() => WorkerLike | null) | null) {}

  cancel(): void {
    this.version++;
    const r = this.resolve;
    this.resolve = null;
    this.killWorker();
    r?.(null);
  }

  run(payload: TripModelPayload): Promise<number[][] | null> {
    this.cancel();
    const version = this.version;
    const req: TripModelRequest = { ...payload, kind: 'trip-model', version };
    return new Promise((resolve) => {
      this.resolve = resolve;
      const w = this.ensureWorker();
      if (!w) { this.onMain(req); return; }
      w.onmessage = (e) => this.onResponse(e.data as TripModelResponse, req);
      w.onerror = () => { this.killWorker(); if (this.version === version) this.onMain(req); };
      try { w.postMessage(req); } catch { this.killWorker(); this.onMain(req); }
    });
  }

  dispose(): void { this.cancel(); }

  private ensureWorker(): WorkerLike | null {
    if (this.worker) return this.worker;
    try { this.worker = this.factory ? this.factory() : null; } catch { this.worker = null; }
    return this.worker;
  }

  private killWorker(): void {
    if (this.worker) { this.worker.onmessage = null; this.worker.onerror = null; this.worker.terminate(); }
    this.worker = null;
  }

  private settle(runs: number[][] | null): void {
    const r = this.resolve;
    this.resolve = null;
    r?.(runs);
  }

  private onResponse(res: TripModelResponse, req: TripModelRequest): void {
    if (!res || res.version !== this.version || res.version !== req.version) return; // stale
    if (res.ok) this.settle(res.runs);
    else this.onMain(req);
  }

  private onMain(req: TripModelRequest): void {
    setTimeout(() => {
      if (this.version !== req.version) return;
      const res = handleTripModelRequest(req);
      if (this.version !== req.version) return;
      this.settle(res.ok ? res.runs : null);
    }, 0);
  }
}
