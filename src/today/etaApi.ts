// The traffic ETA from the bot (GET /api/eta; the bot asks TomTom with its own key). Owner's login, like every bot call.
import { LOADS, TRAFFIC_ETA } from '../config';
import { authHeader, type LoadsAuth } from '../loads/auth';
import type { LngLat } from '../types';
import { fetchResponse, HttpError } from '../util/http';

export interface TrafficEta {
  /** Seconds of driving left with today's traffic, from when it was asked. */
  travelTimeS: number;
  /** How much of that is traffic (s). */
  trafficDelayS: number;
  /** The route's length (m), or null. */
  lengthM: number | null;
  /** When it was asked (epoch ms). */
  askedAt: number;
}

/** 'off': the bot cannot give one (an older bot, or no TomTom key): stop asking this visit. 'other': try again later. */
export class TrafficEtaError extends Error {
  constructor(public kind: 'off' | 'no_route' | 'other', message: string) { super(message); }
}

const ll = (p: LngLat): string => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;

/** Reads the bot's answer (pure): null when it is not one. */
export function parseTrafficEta(body: unknown, askedAt: number): TrafficEta | null {
  const e = typeof body === 'object' && body !== null ? (body as { eta?: unknown }).eta : null;
  if (typeof e !== 'object' || e === null) return null;
  const x = e as Record<string, unknown>;
  if (typeof x.travelTimeS !== 'number' || !Number.isFinite(x.travelTimeS) || x.travelTimeS < 0) return null;
  return {
    travelTimeS: x.travelTimeS,
    trafficDelayS: typeof x.trafficDelayS === 'number' && Number.isFinite(x.trafficDelayS) ? Math.max(0, x.trafficDelayS) : 0,
    lengthM: typeof x.lengthM === 'number' && Number.isFinite(x.lengthM) ? x.lengthM : null,
    askedAt,
  };
}

export async function fetchTrafficEta(auth: LoadsAuth, from: LngLat, to: LngLat, weightKg: number, maxMph: number | null, signal?: AbortSignal, now: () => number = Date.now): Promise<TrafficEta> {
  // maxMph: the truck's cruising speed caps TomTom's speeds (an older bot ignores it)
  const q = `from=${ll(from)}&to=${ll(to)}&weightKg=${Math.round(weightKg)}${maxMph === null ? '' : `&maxMph=${Math.round(maxMph)}`}`;
  const askedAt = now();
  let r: Response;
  try {
    r = await fetchResponse(`${LOADS.api}/eta?${q}`, { headers: { Authorization: authHeader(auth) }, signal, timeoutMs: TRAFFIC_ETA.timeoutMs, retries: 0 });
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e instanceof HttpError) {
      let code = '';
      try { code = String(((await e.response?.json()) as { error?: unknown } | undefined)?.error ?? ''); } catch { /* not JSON */ }
      if (code === 'not_ready' || code === 'not_found' || code === 'eta_key') throw new TrafficEtaError('off', 'The traffic ETA is not set up on the bot.');
      if (code === 'no_route') throw new TrafficEtaError('no_route', 'No truck route to the delivery.');
      throw new TrafficEtaError('other', `The bot answered ${e.status}.`);
    }
    throw new TrafficEtaError('other', 'Could not reach the bot.');
  }
  const eta = parseTrafficEta(await r.json().catch(() => null), askedAt);
  if (!eta) throw new TrafficEtaError('other', 'The bot sent no ETA.');
  return eta;
}
