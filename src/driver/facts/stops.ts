// Stops on the road, and the time at shippers and receivers. Pure.
import { DRIVER } from '../../config';
import { exactPinOf } from '../../loads/pin';
import { haversine } from '../../util/geo';
import type { LoadCase } from '../cases';
import { isPushing } from '../bands';
import type { FacilityFigures, Habits, Row } from '../types';
import { dur, num, pct } from '../words';
import { clockText, fact, fromHabit, localClock, ratio, sum, type Fact, type FactGroup } from './kit';

export function stopFacts(rows: readonly Row[], habits: Habits): FactGroup {
  const s = habits.stops, rests = habits.rests;
  const trips = rows.filter((r) => r.kind === 'trip');
  const facts: Fact[] = [
    fromHabit(s.quickPerDrivingHour, { id: 'quickRate', label: 'Quick stops by the road', unit: 'count', say: (v) => `${num(v, 2)} per hour of driving (a pull-through rest area counts too).` }),
    fromHabit(s.quickLengthS, { id: 'quickLength', label: 'Length of a quick stop', unit: 's', say: (v) => `Usually ${dur(v)}.` }),
  ];
  const clock = localClock();
  const hours = Array.from({ length: 24 }, () => 0);
  for (const r of trips) for (const q of r.quickStops) hours[Math.floor(clock(q.startTs, r.tz) / 3600) % 24]!++;
  const count = sum(hours), peak = hours.indexOf(Math.max(...hours));
  facts.push(fact({ id: 'quickHours', label: 'When you make quick stops', unit: 'count', value: count ? hours[peak]! : null, count: trips.filter((r) => r.quickStops.length).length, series: hours.map((v, h) => ({ label: clockText(h * 3600), value: v })), say: () => `Most often around ${clockText(peak * 3600)}.` }));
  facts.push(fromHabit(s.pushedStopSPerDrivingHour, { id: 'pushedStops', label: 'Truck stops when pushing', unit: 's', say: (v) => `${dur(v)} for every hour of driving.` }));
  facts.push(fromHabit(s.fuelStopS, { id: 'fuelStop', label: 'Fuel stop', unit: 's', say: (v) => `Usually ${dur(v)}.` }));
  const [lo, hi] = DRIVER.facts.midStopS;
  for (const [pushing, id, label] of [[false, 'midRelaxed', 'Longer truck stops on easier loads'], [true, 'midTight', 'Longer truck stops on tight loads']] as const) {
    const xs = trips.filter((r) => r.band !== null && isPushing(r.band) === pushing);
    const n = sum(xs.map((r) => r.stops.filter((x) => x.place === 'truckStop' && x.endTs - x.startTs >= lo! * 1000 && x.endTs - x.startTs <= hi! * 1000).length));
    const days = sum(xs.map((r) => (r.legEndTs - r.legStartTs) / 86_400_000));
    facts.push(fact({ id, label, unit: 'count', value: ratio(n, days), count: xs.length, say: (v) => `${num(v, 1)} stops of 30 minutes to 2 hours per day.` }));
  }
  const from = rests.count;
  facts.push(fact({ id: 'restDrive', label: 'Driving before a long rest', unit: 's', of: 'days', value: rests.driveBeforeS, count: from, say: (v) => `Usually ${dur(v)} of driving.` }));
  facts.push(fact({ id: 'restLength', label: 'Length of a long rest', unit: 's', of: 'days', value: rests.lengthS, count: from, say: (v) => `Usually ${dur(v)}${rests.includesRelaxed ? ' (easy loads included)' : ''}.` }));
  facts.push(fact({ id: 'restStart', label: 'When a long rest starts', unit: 'clockS', of: 'days', value: rests.startClockS, count: from, say: (v) => `Usually around ${clockText(v)}.` }));
  return { id: 'stops', title: 'Stops', facts };
}

const often = (f: FacilityFigures): string => (f.serviceRange ? `, often ${dur(f.serviceRange[0])} to ${dur(f.serviceRange[1])}` : '');
const early = (v: number): string => `${dur(v)} ${v >= 0 ? 'early' : 'late'}`;

export function facilityFacts(cases: readonly LoadCase[], habits: Habits): FactGroup {
  const facts: Fact[] = [];
  for (const role of ['shipper', 'receiver'] as const) {
    const f = habits.facility[role], who = role === 'shipper' ? 'shipper' : 'receiver';
    facts.push(fromHabit(f.service, { id: `service-${role}`, label: `Time at the ${who}`, unit: 's', say: (v) => `About ${dur(v)}${often(f)}, counted from the appointment or your arrival, whichever is later.` }));
    facts.push(fromHabit(f.earlyBy, { id: `early-${role}`, label: `Arriving at the ${who}`, unit: 's', say: (v) => `Usually ${early(v)}.` }));
    facts.push(fromHabit(f.gateCrawl, { id: `gate-${role}`, label: `Slow line before the ${who}`, unit: 's', say: (v) => `About ${dur(v)} outside the gate (a line inside counts as time there).` }));
  }
  facts.push(fromHabit(habits.facility.shipper.afterPickup, { id: 'afterPickup', label: 'After you tap Picked up', unit: 's', say: (v) => `You leave about ${dur(v)} later.` }));
  habits.facility.places.forEach((p, k) => {
    const stopOf = (x: LoadCase) => (p.role === 'shipper' ? x.trip.load.pickup : x.trip.load.delivery);
    const found = cases.find((x) => { const at = exactPinOf(stopOf(x))?.at; return at && haversine(at, p.at) <= DRIVER.facility.sameM; });
    const stop = found ? stopOf(found) : null;
    const name = stop?.city ? `${stop.city}${stop.state ? `, ${stop.state}` : ''}` : `${num(p.at[1], 2)}, ${num(p.at[0], 2)}`;
    facts.push(fact({ id: `place-${k}`, label: `Time at the ${p.role} in ${name}`, unit: 's', value: p.figures.service.value, count: p.visits, min: DRIVER.facility.minVisits, say: (v) => `About ${dur(v)}.` }));
  });
  const taps = cases.flatMap((c) => {
    const t = Date.parse(c.trip.load.pickedUpAt ?? '');
    return Number.isFinite(t) && c.apptTs !== null ? [t < c.apptTs] : [];
  });
  facts.push(fact({ id: 'loadedEarly', label: 'Loaded before the appointment', unit: 'share', value: ratio(taps.filter(Boolean).length, taps.length), count: taps.length, say: (v) => `Picked up was tapped before the appointment on ${pct(v)} of loads.` }));
  return { id: 'facility', title: 'At shippers and receivers', facts };
}
