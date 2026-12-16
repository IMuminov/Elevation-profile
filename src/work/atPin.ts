// The four moments as the Trip Logger saw them at a load's exact pins (owner, 2026-12-16): arrived at the shipper, left
// it (picked up), arrived at the receiver, left it (delivered). Pure: the minute samples of the day facts and the bot's
// exact pins (src/loads/pin.ts) in, the moments out. Only a pin of the address itself (house or block) is used: a city
// or ZIP centre is never precise enough.
//   - A visit: it begins when the truck comes within the radius of the pin and lasts while it stays within the wider
//     `stayRadiusM` (a big facility's doors, staging and parking are further from the pin than its gate), for at least
//     `minVisitMin` (driving past is not one); stays closer in time than `mergeGapMin` are one visit (a yard move, a
//     GPS jump).
//   - Arrived: the first visit. Left: the end of the last visit that ends no earlier than `earlyEntryMin` before the
//     appointment: a truck that came hours early and left again only "arrived early". With no such visit, the last one
//     counts once the window is over or the truck has reached the receiver (it was loaded after all).
//   - A truck still inside at the end of the recording has not left.
//   - A drop-off and the next load's pickup in the same stay at the same place: the drop-off ends soon after arriving
//     (`sameSiteUnloadH`, at most half the stay), the pickup runs from there to the departure.
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { exactPinOf } from '../loads/pin';
import { stopInstant } from '../loads/time';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { FactSample } from './dayFacts';
import type { TripEdit } from './types';

const MIN = 60_000, H = 3_600_000;
const C = WORK.atPin;

export interface Visit { startTs: number; endTs: number; /** The recording ends inside: the truck has not been seen leaving. */ open: boolean }

/** The visits to `at` within [from, to], in time order: begun within `radiusM`, lasting while within `stayRadiusM`.
 *  `samples` in time order (all of them: the end of the recording matters). */
export function visitsNear(samples: readonly FactSample[], at: LngLat, radiusM: number, from: number, to: number, stayRadiusM: number = Math.max(radiusM, C.stayRadiusM)): Visit[] {
  const lastTs = samples.length ? samples[samples.length - 1]!.t1 : -Infinity;
  const runs: { startTs: number; endTs: number }[] = [];
  let cur: { startTs: number; endTs: number } | null = null;
  for (const s of samples) {
    if (s.t1 <= from) continue;
    if (s.t0 >= to) break;
    const d = haversine([s.lng, s.lat], at);
    if (d <= (cur ? stayRadiusM : radiusM)) {
      if (cur) cur.endTs = s.t1; else cur = { startTs: s.t0, endTs: s.t1 };
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  const merged: { startTs: number; endTs: number }[] = [];
  for (const r of runs) {
    const prev = merged[merged.length - 1];
    if (prev && r.startTs - prev.endTs <= C.mergeGapMin * MIN) prev.endTs = r.endTs; else merged.push({ ...r });
  }
  return merged.filter((v) => v.endTs - v.startTs >= C.minVisitMin * MIN).map((v) => ({ ...v, open: v.endTs >= lastTs }));
}

/** What was seen for one load: the moments (as a correction is written) and whether they are final. */
export interface Seen { moments: TripEdit; settled: boolean; /** The drop-off of the previous load and this pickup were one stay. */ sharedStart: boolean }

interface StopSeen { arrive: number | null; depart: number | null; visits: Visit[]; final: Visit | null; closed: boolean }

/** Arrived / left at one stop: `qualifies` says which visits are past the early-arrival rule. */
function stopSeen(visits: Visit[], appt: number, windowEnd: number, now: number): StopSeen {
  if (!visits.length) return { arrive: null, depart: null, visits, final: null, closed: now >= windowEnd };
  const ok = visits.filter((v) => v.endTs >= appt - C.earlyEntryMin * MIN);
  const closed = now >= windowEnd;
  const final = ok[ok.length - 1] ?? (closed ? visits[visits.length - 1]! : null);
  return { arrive: visits[0]!.startTs, depart: final && !final.open ? final.endTs : null, visits, final, closed };
}

/** The radius a visit begins within: a pin placed along the block (not on the building) can itself be off by `streetPinExtraM`. */
const reach = (p: { precision: string }, baseM: number): number => baseM + (p.precision === 'street' ? C.streetPinExtraM : 0);

const sameSite = (a: LngLat, b: LngLat): boolean => haversine(a, b) <= Math.max(C.pickupRadiusM, C.deliveryRadiusM, C.stayRadiusM);

/**
 * The moments seen at the pins of `loads` (in trip order), by load id. Loads with no exact pin, no appointment or no
 * visit get no entry. `settled`: the truck has left the receiver for `settleH` (or its window is over): kept for good.
 */
export function seenAtPins(loads: readonly Load[], samples: readonly FactSample[], now: number): Map<string, Seen> {
  const out = new Map<string, Seen>();
  if (!samples.length) return out;
  let floor = -Infinity; // the next pickup is looked for from here (the previous drop-off's arrival, or its departure)
  let carried: { arrive: number; depart: number | null } | null = null; // a pickup already worked out as a shared stay
  for (let i = 0; i < loads.length; i++) {
    const l = loads[i]!;
    const pp = exactPinOf(l.pickup), dp = exactPinOf(l.delivery);
    const ps = stopInstant(l.pickup, 'start'), pe = stopInstant(l.pickup, 'end') ?? ps;
    const ds = stopInstant(l.delivery, 'start'), de = stopInstant(l.delivery, 'end') ?? ds;
    const m: TripEdit = { v: 1 };
    const sharedStart = carried !== null;
    let pick: StopSeen | null = null;
    if (carried) {
      m.pickupTs = carried.arrive;
      if (carried.depart !== null) m.pickupEndTs = carried.depart;
    } else if (pp && ps !== null && pe !== null) {
      const to = pe + C.pickupAfterH * H;
      pick = stopSeen(visitsNear(samples, pp.at, reach(pp, C.pickupRadiusM), Math.max(ps - C.beforeH * H, floor), Math.min(to, now)), ps, to, now);
      if (pick.arrive !== null) m.pickupTs = pick.arrive;
      if (pick.depart !== null) m.pickupEndTs = pick.depart;
    }
    carried = null;

    let deliveryWindowEnd = Infinity;
    if (dp && ds !== null && de !== null) {
      const to = de + C.deliveryAfterH * H;
      deliveryWindowEnd = to;
      const lastPickVisit = pick?.visits[pick.visits.length - 1] ?? null;
      const from = m.pickupEndTs ?? (lastPickVisit && !lastPickVisit.open ? lastPickVisit.endTs : null) ?? Math.max(ds - C.beforeH * H, floor);
      let visits = visitsNear(samples, dp.at, reach(dp, C.deliveryRadiusM), from, Math.min(to, now));
      // reached the receiver: the last stay at the shipper was the loading, even an early one
      if (visits.length && m.pickupEndTs === undefined && lastPickVisit && !lastPickVisit.open && lastPickVisit.endTs <= visits[0]!.startTs) m.pickupEndTs = lastPickVisit.endTs;

      // the next load is picked up where this one is dropped
      const next = loads[i + 1];
      const np = next ? exactPinOf(next.pickup) : null;
      const ns = next ? stopInstant(next.pickup, 'start') : null;
      const ne = next ? stopInstant(next.pickup, 'end') ?? ns : null;
      if (np && ns !== null && ne !== null && sameSite(dp.at, np.at) && visits.length) {
        const nextTo = ne + C.pickupAfterH * H;
        const nextVisits = visitsNear(samples, np.at, reach(np, C.pickupRadiusM), visits[0]!.startTs, Math.min(nextTo, now));
        const nextPick = stopSeen(nextVisits, ns, nextTo, now);
        const nf = nextPick.final;
        if (nf && nf.startTs <= visits[0]!.startTs + C.mergeGapMin * MIN) {
          // one stay: drop-off soon after arriving, pickup from there to the departure
          const stay = { startTs: visits[0]!.startTs, endTs: nf.open ? now : nf.endTs };
          const split = stay.startTs + Math.min(C.sameSiteUnloadH * H, (stay.endTs - stay.startTs) / 2);
          m.deliveryTs = stay.startTs;
          m.deliveryEndTs = split;
          carried = { arrive: split, depart: nextPick.depart };
          floor = split;
          out.set(l.id, { moments: m, settled: settledAt(m, deliveryWindowEnd, now), sharedStart });
          continue;
        }
        // separate stays: this drop-off is over before the next pickup's stay begins
        if (nf) visits = visits.filter((v) => v.endTs <= nf.startTs);
      }
      const del = stopSeen(visits, ds, to, now);
      if (del.arrive !== null) m.deliveryTs = del.arrive;
      if (del.depart !== null) m.deliveryEndTs = del.depart;
      floor = m.deliveryEndTs ?? m.deliveryTs ?? floor;
    }
    if (Object.keys(m).length > 1) out.set(l.id, { moments: m, settled: settledAt(m, deliveryWindowEnd, now), sharedStart });
  }
  return out;
}

/** Final: gone from the receiver for `settleH`, or the receiver's window is over. */
const settledAt = (m: TripEdit, windowEnd: number, now: number): boolean =>
  (m.deliveryEndTs !== undefined && now >= m.deliveryEndTs + C.settleH * H) || now >= windowEnd;
