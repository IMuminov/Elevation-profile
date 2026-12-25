// What logging out removes of the driving habits: the numbers typed, the choices, and what was worked out and kept.
// The results themselves are only held in memory; whoever holds them listens here and drops them.
import { DRIVER, HABITS } from '../config';

export const HABIT_KEYS: readonly string[] = [DRIVER.bandsKey, DRIVER.prefsKey, HABITS.launch.storageKey];

const subs = new Set<() => void>();
export function onHabitErase(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; }

export function eraseHabitData(storage: Pick<Storage, 'removeItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): void {
  for (const k of HABIT_KEYS) {
    try { storage?.removeItem(k); } catch { /* storage blocked */ }
  }
  for (const fn of [...subs]) fn();
}
