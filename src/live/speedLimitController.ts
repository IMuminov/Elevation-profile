// Reads the posted speed limits of the active route once live navigation starts (and again when the route changes):
// the route goes to Valhalla's trace_attributes in pieces, one at a time; the spans land in `store.speedLimits`.
import { SPEED_LIMIT } from '../config';
import type { Store } from '../state/store';
import { toast } from '../ui/toast';
import type { Route } from '../types';
import { cumulativeDistances } from '../util/geo';
import { fetchJson } from '../util/http';
import { chunkRoute, joinSpans, parseTrace, traceBody, type LimitSpan } from './speedLimit';

export type PostJson = (url: string, body: string, signal: AbortSignal) => Promise<unknown>;

const realPost: PostJson = (url, body, signal) =>
  // text/plain keeps it a simple request (no CORS preflight); Valhalla reads the JSON either way
  fetchJson<unknown>(url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, signal, timeoutMs: SPEED_LIMIT.timeoutMs, retries: 1 });

/** The spans of a whole route; pieces that fail leave gaps (the sign hides there). Throws only when every piece fails. */
export async function readRouteLimits(route: Route, post: PostJson, signal: AbortSignal): Promise<LimitSpan[]> {
  const d = cumulativeDistances(route.coordinates);
  const parts: LimitSpan[][] = [];
  let failed = 0;
  const pieces = chunkRoute(route.coordinates);
  for (const piece of pieces) {
    try {
      const json = await post(SPEED_LIMIT.traceUrl, traceBody(piece.coords), signal);
      parts.push(parseTrace(json, d.subarray(piece.start, piece.start + piece.coords.length)));
    } catch (e) {
      if (signal.aborted) throw e;
      failed++;
    }
  }
  if (pieces.length > 0 && failed === pieces.length) throw new Error('Speed limits could not load');
  return joinSpans(parts);
}

export function startSpeedLimits(store: Store, post: PostJson = realPost): void {
  let reading: { route: Route; ctl: AbortController } | null = null;
  const tried = new WeakSet<Route>();
  const check = (): void => {
    const s = store.get();
    const route = s.liveMode !== 'off' ? s.routes[s.activeRouteIndex] ?? null : null;
    if (!route || (s.speedLimits?.route === route && s.speedLimits.status !== 'failed') || reading?.route === route || tried.has(route)) return;
    reading?.ctl.abort();
    const ctl = new AbortController();
    reading = { route, ctl };
    tried.add(route);
    store.set({ speedLimits: { route, spans: [], status: 'loading' } });
    readRouteLimits(route, post, ctl.signal).then(
      (spans) => { if (!ctl.signal.aborted) store.set({ speedLimits: { route, spans, status: 'ready' } }); },
      () => {
        if (ctl.signal.aborted) return;
        store.set({ speedLimits: { route, spans: [], status: 'failed' } });
        toast('Speed limits could not load for this route. Trying again in a minute.', { type: 'error' });
        window.setTimeout(() => { tried.delete(route); check(); }, SPEED_LIMIT.retryMs);
      },
    ).finally(() => { if (reading?.ctl === ctl) reading = null; });
  };
  store.subscribe(['liveMode', 'routes', 'activeRouteIndex'], check);
  check();
}
