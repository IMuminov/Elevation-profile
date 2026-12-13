// Dated loads in trip order (docs/WEEKS_TRIPS_PLAN.md §3.1): by their start; a trip that would start before the
// previous one ended is moved to that end and flagged "times overlap"; loads with no moment at all are listed apart. Pure.
import type { Load } from '../loads/api';
import { momentTimes } from './anchors';
import type { Anchors, At } from './types';

export interface OrderedLoad { load: Load; anchors: Anchors; order: number }
export interface Ordered { dated: OrderedLoad[]; undated: Load[] }

const clamp = (m: At | null, min: number): At | null => (m && m.ts < min ? { ...m, ts: min } : m);

/** `anchors` by load id (from `anchorsOf`). A load missing from it is undated. */
export function orderLoads(loads: readonly Load[], anchors: ReadonlyMap<string, Anchors>): Ordered {
  const undated: Load[] = [];
  const dated: { load: Load; anchors: Anchors; times: [number, number, number, number] }[] = [];
  for (const load of loads) {
    const a = anchors.get(load.id);
    const times = a ? momentTimes(a) : null;
    if (!a || !times) undated.push(load);
    else dated.push({ load, anchors: a, times });
  }
  dated.sort((x, y) => x.times[0] - y.times[0] || x.times[3] - y.times[3] || (x.load.id < y.load.id ? -1 : x.load.id > y.load.id ? 1 : 0));
  let prevEnd = -Infinity;
  const out = dated.map(({ load, anchors: a, times }, order): OrderedLoad => {
    let anchors = a;
    if (times[0] < prevEnd) {
      const min = prevEnd;
      anchors = {
        ...a, overlap: true,
        pickup: { arrive: clamp(a.pickup.arrive, min), depart: clamp(a.pickup.depart, min) },
        delivery: { arrive: clamp(a.delivery.arrive, min), depart: clamp(a.delivery.depart, min) },
      };
    }
    prevEnd = Math.max(prevEnd, times[3]);
    return { load, anchors, order };
  });
  return { dated: out, undated };
}
