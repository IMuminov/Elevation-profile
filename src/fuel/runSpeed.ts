// The truck's running average speed (ground mph while moving), remembered from the newest recorded fill-up interval that
// had one (model audit M10). Planning's idle estimate (src/fuel/measuredMpg.ts) works out driving time from it instead of
// the bot's fixed 55 mph. Storage is injected; anything unreadable counts as nothing remembered.
import { TRIP } from '../config';
import type { FillupInterval } from '../trip/intervals';

export interface KeyValue { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** Saves the running speed of the newest interval whose split used a track (not the assumed speed). */
export function rememberRunMph(intervals: readonly Pick<FillupInterval, 'toTs' | 'engineTime'>[], storage: KeyValue | null): void {
  if (!storage) return;
  const best = [...intervals].filter((i) => i.engineTime && i.engineTime.runMphSource !== 'assumed' && i.engineTime.runMph > 0)
    .sort((a, b) => b.toTs - a.toTs)[0];
  if (!best?.engineTime) return;
  const prev = recalledRun(storage);
  if (prev && prev.toTs > best.toTs) return; // an older interval never replaces a newer one
  try { storage.setItem(TRIP.engineHours.runMphKey, JSON.stringify({ mph: best.engineTime.runMph, toTs: best.toTs })); } catch { /* full or blocked: keep the old */ }
}

function recalledRun(storage: KeyValue): { mph: number; toTs: number } | null {
  try {
    const x = JSON.parse(storage.getItem(TRIP.engineHours.runMphKey) ?? 'null') as unknown;
    if (typeof x !== 'object' || x === null) return null;
    const { mph, toTs } = x as Record<string, unknown>;
    return typeof mph === 'number' && mph > 5 && mph < 90 && typeof toTs === 'number' ? { mph, toTs } : null;
  } catch { return null; }
}

/** The remembered running speed (mph), else null. */
export const recalledRunMph = (storage: KeyValue | null): number | null => (storage ? recalledRun(storage)?.mph ?? null : null);
