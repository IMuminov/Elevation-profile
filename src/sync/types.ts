// Changes made in the app that the bot does not have yet (PLAN §7.3 and §8). `path` and `body` are exactly the request.
export type ChangeKind = 'fuelup.add' | 'fuelup.delete' | 'load.text' | 'load.rate' | 'load.weight' | 'load.stamp' | 'load.delete';

export interface Change {
  id: string;
  kind: ChangeKind;
  /** After `/api`, e.g. `/fuelups` or `/loads/L123/rate`. */
  path: string;
  body: unknown;
  createdAt: number;
  tries: number;
  state: 'waiting' | 'refused';
  /** Not sent before this time (ms): the Undo window after a save. */
  holdUntil?: number;
  /** Why the bot refused it (its own words). */
  message?: string;
}
