// Names the data export needs (src/export/): the databases this site makes, for browsers that cannot list them.
import { HISTORY, SYNC, TRIP, WEATHER } from '../config';

export const EXPORT_DB = {
  knownDatabases: [TRIP.dbName, SYNC.dbName, 'ep-history-index', HISTORY.departureDbName, WEATHER.cacheDb] as readonly string[],
};

/** The zip's file name: one part, or part n of m. */
export function exportName(now: Date, part: number, parts: number): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
  return parts > 1 ? `elevation-data-${stamp}-part${part}-of-${parts}.zip` : `elevation-data-${stamp}.zip`;
}
