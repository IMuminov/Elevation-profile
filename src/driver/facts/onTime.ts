// On time across all loads, and where the spare time goes. Pure.
import { DRIVER } from '../../config';
import type { LoadCase } from '../cases';
import type { Cause, OnTimeResult } from '../onTime';
import { BAND_NAMES, BAND_ORDER, dur, monthName, num, pct } from '../words';
import { fact, median, ratio, sum, type Fact, type FactGroup } from './kit';

export const CAUSE_NAMES: Record<Cause, string> = {
  notEnoughTime: 'Not enough time given', shipperLate: 'Got to the shipper late', shipperHeld: 'The shipper held you', road: 'Road conditions', stops: 'Your stops',
};

export function onTimeFacts(cases: readonly LoadCase[], results: ReadonlyMap<string, OnTimeResult>): FactGroup {
  const xs = cases.flatMap((c) => { const r = results.get(c.trip.id); return r ? [{ c, r }] : []; });
  const rate = (s: typeof xs): number | null => ratio(s.filter((x) => x.r.delivery.outcome !== 'late').length, s.length);
  const facts: Fact[] = [fact({ id: 'onTimeAll', label: 'On time', unit: 'share', value: rate(xs), count: xs.length, say: (v) => `On time or early on ${pct(v)} of loads.` })];
  const monthOf = (x: (typeof xs)[number]): string => new Date(x.c.arrivedTs!).toISOString().slice(0, 7);
  for (const m of [...new Set(xs.map(monthOf))].sort().slice(-DRIVER.facts.months)) {
    const s = xs.filter((x) => monthOf(x) === m);
    facts.push(fact({ id: `onTime-${m}`, label: `On time in ${monthName(m)}`, unit: 'share', value: rate(s), count: s.length, say: (v) => `${pct(v)} on time or early.` }));
  }
  const good = xs.filter((x) => x.r.pickupOnTime === true), held = xs.filter((x) => (x.r.parts?.shipperHeldS ?? 0) > DRIVER.onTime.pickupSlackMin * 60);
  facts.push(fact({ id: 'pickupOk', label: 'When the pickup went on time', unit: 'share', value: rate(good), count: good.length, say: (v) => `The delivery was on time on ${pct(v)} of loads.` }));
  facts.push(fact({ id: 'pickupHeld', label: 'When the shipper held the truck', unit: 'share', value: rate(held), count: held.length, say: (v) => `The delivery was on time on ${pct(v)} of loads.` }));
  const late = xs.filter((x) => x.r.delivery.outcome === 'late' && x.r.parts);
  const by = (Object.keys(CAUSE_NAMES) as Cause[]).map((k) => ({
    label: CAUSE_NAMES[k],
    value: sum(late.map(({ r }) => Math.max(0, k === 'notEnoughTime' ? -r.parts!.spareS : k === 'shipperLate' ? r.parts!.shipperLateS ?? 0 : k === 'shipperHeld' ? r.parts!.shipperHeldS ?? 0 : k === 'road' ? r.parts!.roadS : r.parts!.stopsS))),
  }));
  const total = sum(by.map((b) => b.value));
  const shares = by.filter((b) => b.value > 0).sort((a, b) => b.value - a.value).map((b) => ({ label: b.label, value: b.value / total }));
  facts.push(fact({ id: 'lateCauses', label: 'Why loads run late', unit: 'share', value: shares[0]?.value ?? null, count: late.length, min: 1, series: shares, say: () => `${shares.map((s) => `${pct(s.value)} ${s.label.toLowerCase()}`).join(', ')}.` }));
  const own = xs.filter((x) => x.r.verdict === 'stops').length;
  facts.push(fact({ id: 'lateOwn', label: 'Late because of your stops', unit: 'count', value: own, count: xs.length, say: (v) => `${num(v)} of ${num(xs.length)} loads.` }));
  return { id: 'onTime', title: 'On time', facts };
}

export function spareFacts(cases: readonly LoadCase[], results: ReadonlyMap<string, OnTimeResult>): FactGroup {
  const facts: Fact[] = [];
  const early = cases.flatMap((c) => (c.label && c.target && c.arrivedTs !== null ? [{ band: c.label.band, s: ((c.target.aimTs ?? c.target.deadlineTs) - c.arrivedTs) / 1000 }] : []));
  for (const b of BAND_ORDER) {
    const xs = early.filter((e) => e.band === b).map((e) => e.s);
    if (xs.length) facts.push(fact({ id: `margin-${b}`, label: `Arriving on ${BAND_NAMES[b].toLowerCase()} loads`, unit: 's', value: median(xs), count: xs.length, say: (v) => `Usually ${dur(v)} ${v >= 0 ? 'before' : 'after'} the window opens.` }));
  }
  // loads with time to spare: waited out at truck stops, or at the receiver's door
  let truck = 0, door = 0, n = 0;
  for (const c of cases) {
    const p = results.get(c.trip.id)?.parts;
    if (!p || !(p.spareS > 0) || !c.target || c.arrivedTs === null) continue;
    n++;
    truck += Math.max(0, p.stopsS);
    door += Math.max(0, ((c.target.aimTs ?? c.target.deadlineTs) - c.arrivedTs) / 1000);
  }
  facts.push(fact({ id: 'waiting', label: 'Where the waiting happens', unit: 'share', value: ratio(truck, truck + door), count: n, say: (v) => `${pct(v)} at truck stops, ${pct(1 - v)} at the receiver.` }));
  return { id: 'spare', title: 'Spare time', facts };
}
