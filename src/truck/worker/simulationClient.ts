import type { RouteSimulation } from '../simulation/types';
import { handleScenarioRequest } from './handler';
import type { ScenarioRequest, ScenarioResponse } from './protocol';

export interface WorkerLike {
  postMessage(m: unknown): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export type ScenarioPayload = Omit<ScenarioRequest, 'kind' | 'version'>;

interface Pending {
  version: number;
  resolve: (v: RouteSimulation[] | null) => void;
}

/**
 * Versioned, cancellable access to the scenario simulator. A newer `run` supersedes the older one (which resolves
 * null and whose worker is terminated, since a busy worker cannot be interrupted). Falls back to the main thread
 * (yielding to the event loop first) when no worker factory is available or the worker errors.
 */
export class SimulationClient {
  private version = 0;
  private worker: WorkerLike | null = null;
  private pending: Pending | null = null;

  constructor(private readonly factory: (() => WorkerLike | null) | null) {}

  get currentVersion(): number { return this.version; }

  /** Drop the in-flight request: its promise resolves null and its eventual result is ignored. */
  cancel(): void {
    this.version++;
    this.settle(null);
    this.killWorker();
  }

  run(payload: ScenarioPayload): Promise<RouteSimulation[] | null> {
    this.cancel();
    const version = this.version;
    const req: ScenarioRequest = { ...payload, kind: 'scenarios', version };
    return new Promise((resolve) => {
      this.pending = { version, resolve };
      const w = this.ensureWorker();
      if (!w) { this.runOnMainThread(req); return; }
      w.onmessage = (e) => this.onResponse(e.data as ScenarioResponse, req);
      w.onerror = () => { this.killWorker(); if (this.version === version) this.runOnMainThread(req); };
      try { w.postMessage(req); } catch { this.killWorker(); this.runOnMainThread(req); }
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

  private settle(v: RouteSimulation[] | null): void {
    const p = this.pending;
    this.pending = null;
    p?.resolve(v);
  }

  private onResponse(res: ScenarioResponse, req: ScenarioRequest): void {
    if (!res || res.version !== this.version || res.version !== req.version) return; // stale: ignore
    if (res.ok) this.settle(res.sims);
    else this.runOnMainThread(req);
  }

  private runOnMainThread(req: ScenarioRequest): void {
    setTimeout(() => {
      if (this.version !== req.version) return;
      const res = handleScenarioRequest(req);
      if (this.version !== req.version) return;
      this.settle(res.ok ? res.sims : null);
    }, 0);
  }
}
