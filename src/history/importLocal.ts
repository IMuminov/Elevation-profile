import { WORK } from '../config';
import { prepareDay } from '../trip/tripData';
import type { TripStore } from '../trip/tripStore';
import { factsKey, factsOf } from '../work/dayFacts';
import type { FactsStore } from '../work/factsStore';

/** Existing compact IndexedDB facts are the history index. Imported local days also need to reach it;
 * the bot pipeline alone does not see file imports. No raw tracks are copied. */
export async function indexLocalDays(
  trips: Pick<TripStore, 'list' | 'get'>, facts: Pick<FactsStore, 'all' | 'put'>,
  today: string, signal?: AbortSignal, progress?: (done: number, total: number) => void,
): Promise<number> {
  const prior = new Map((await facts.all()).map((f) => [factsKey(f.deviceId, f.date), f]));
  const days = (await trips.list()).filter((d) => {
    if (d.date >= today || d.source !== 'file') return false;
    const old = prior.get(factsKey(d.deviceId, d.date));
    return !old || old.madeAt < d.savedAt || old.rows !== d.points;
  });
  let count = 0;
  for (const d of days) {
    if (signal?.aborted) break;
    const day = await trips.get(d.deviceId, d.date);
    if (!day) continue;
    if (signal?.aborted) break;
    await facts.put(factsOf(prepareDay(day), Math.max(Date.now(), d.savedAt)));
    count++;
    progress?.(count, days.length);
    if (count % WORK.pipeline.daysPerRun === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return count;
}
