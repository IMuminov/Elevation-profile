// The recorded day drawn on the map (one at a time). The Trips page sets it; the map layer follows it.
import type { RecordedDay } from './types';

type Listener = (day: RecordedDay | null) => void;
let current: RecordedDay | null = null;
const subs = new Set<Listener>();

export const shownDay = (): RecordedDay | null => current;
export function showDay(day: RecordedDay | null): void {
  current = day;
  for (const fn of [...subs]) fn(day);
}
export function onShownDay(fn: Listener): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
