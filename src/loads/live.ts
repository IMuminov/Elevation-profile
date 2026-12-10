import type { Load } from './api';
import { stopInstant } from './time';

/** A load is live from its pickup time until its delivery time. Missing either date: never live. */
export function isLive(load: Load, now: number): boolean {
  const start = stopInstant(load.pickup, 'start');
  const end = stopInstant(load.delivery, 'end');
  return start !== null && end !== null && start <= now && now < end;
}
