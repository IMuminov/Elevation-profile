// A change in words, for the list of what is not sent yet. Pure.
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { targetId } from './applyPending';
import type { Change } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (x: number): string => x.toLocaleString('en-US', { maximumFractionDigits: 3 });

/** "Dallas → Atlanta" for a load, else "a load". */
function routeOf(loads: readonly Load[], id: string | null): string {
  const l = loads.find((x) => x.id === id);
  if (!l) return 'a load';
  return l.pickup || l.delivery ? routeTitle(l) : l.loadNo ? `load ${l.loadNo}` : 'a load';
}

export function describeChange(c: Change, loads: readonly Load[] = []): string {
  const b = isObj(c.body) ? c.body : {};
  const id = targetId(c.path);
  switch (c.kind) {
    case 'fuelup.add': return typeof b.gallons === 'number' ? `Fill-up ${n(b.gallons)} gal` : 'Fill-up';
    case 'fuelup.delete': return 'Delete a fill-up';
    case 'load.text': return 'A new load';
    case 'load.rate': return typeof b.rate === 'number' ? `Rate $${n(b.rate)} for ${routeOf(loads, id)}` : `Clear the rate for ${routeOf(loads, id)}`;
    case 'load.weight': return typeof b.scaleLbs === 'number' ? `Weight ${n(b.scaleLbs)} lb for ${routeOf(loads, id)}` : `Weight for ${routeOf(loads, id)}`;
    case 'load.stamp': return `${b.kind === 'delivered' ? 'Delivered' : 'Picked up'}${b.at ? '' : ' (cleared)'} for ${routeOf(loads, id)}`;
    case 'load.delete': return `Delete ${routeOf(loads, id)}`;
  }
}

/** "2 not sent yet" / "1 could not be saved" (refused ones take priority); null when nothing is in the outbox. */
export function chipText(q: readonly Change[]): { text: string; warn: boolean } | null {
  const refused = q.filter((c) => c.state === 'refused').length;
  if (refused) return { text: `${refused} could not be saved`, warn: true };
  return q.length ? { text: `${q.length} not sent yet`, warn: false } : null;
}
