// Dated loads in trip order (docs/WEEKS_TRIPS_PLAN.md §3.1): by their start. A trip that would start before the
// previous one ended is moved to that end and flagged "times overlap"; but a trip wholly inside the previous one cuts
// that one back to its own start instead, and the previous one is flagged. Loads with no moment at all are listed apart. Pure.
import type { Load } from '../loads/api';
import { momentTimes } from './anchors';
import type { Anchors, At } from './types';

export interface OrderedLoad { load: Load; anchors: Anchors; order: number }
export interface Ordered { dated: OrderedLoad[]; undated: Load[] }

const clamp = (m: At | null, min: number): At | null => (m && m.ts < min ? { ...m, ts: min } : m);
const cap = (m: At | null, max: number): At | null => (m && m.ts > max ? { ...m, ts: max } : m);
const each = (a: Anchors, f: (m: At | null) => At | null): Pick<Anchors, 'pickup' | 'delivery'> => ({
  pickup: { arrive: f(a.pickup.arrive), depart: f(a.pickup.depart) },
  delivery: { arrive: f(a.delivery.arrive), depart: f(a.delivery.depart) },
});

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
  const out: OrderedLoad[] = [];
  // the trip that ends last so far, and where it starts and ends (every trip before it ends by its start)
  let last: { i: number; startTs: number; endTs: number } | null = null;
  for (const { load, anchors: a, times } of dated) {
    let anchors = a;
    if (last && times[0] < last.endTs) {
      const prev = out[last.i]!;
      if (times[3] <= last.endTs && times[0] >= last.startTs) {
        // wholly inside the trip before: that trip's end is the wrong one (a tap on the wrong load, a wrong time). It is
        // cut back to this trip's start, so one bad time never flattens the trips after it (owner, 2026-12-16).
        prev.anchors = { ...prev.anchors, ...each(prev.anchors, (m) => cap(m, times[0])), overlap: true };
      } else {
        anchors = { ...a, ...each(a, (m) => clamp(m, last!.endTs)), overlap: true };
      }
    }
    // this trip now ends last: pushed to the end before it, or the one before was cut back to its start
    const t = momentTimes(anchors)!;
    last = { i: out.length, startTs: t[0], endTs: t[3] };
    out.push({ load, anchors, order: out.length });
  }
  return { dated: out, undated };
}
