// The Trip screen's load facts and "What this stands on" (docs/WEEKS_TRIPS_PLAN.md §6.3 sections 7 and 13): one line
// per input, measured, from the load, or estimated, and what is missing and how to add it. Pure texts.
import { stopInstant } from '../loads/time';
import type { At, Num, Trip } from '../work/types';
import { hoursText, pct, SRC_WORD } from './words';

const lb = (n: Num): string => `${n.est ? '≈ ' : ''}${Math.round(n.v).toLocaleString('en-US')} lb · ${SRC_WORD[n.src]}`;

/** "38 min early", "1 h 12 min late", or null when the arrival is the appointment itself (or either is missing). */
export function againstAppointment(arrive: At | null, appt: number | null): string | null {
  if (!arrive || appt === null || arrive.src === 'board' || arrive.src === 'statement') return null;
  const d = (arrive.ts - appt) / 3_600_000;
  if (Math.abs(d) < 1 / 60) return 'on time';
  return `${hoursText(Math.abs(d))} ${d < 0 ? 'early' : 'late'}`;
}

export function loadRows(t: Trip): { label: string; value: string }[] {
  const l = t.load;
  const pick = againstAppointment(t.pickup.arrive, stopInstant(l.pickup, 'start'));
  const drop = againstAppointment(t.delivery.arrive, stopInstant(l.delivery, 'start'));
  return [
    { label: 'Cargo', value: lb(t.weight.cargoLb) },
    { label: 'Gross weight', value: lb(t.weight.grossLb) },
    { label: 'Commodity', value: l.commodity ?? '—' },
    { label: 'Equipment', value: l.equipment ?? '—' },
    { label: 'At the shipper', value: pick ?? '— against the appointment: no arrival but the appointment' },
    { label: 'At the receiver', value: drop ?? '— against the appointment: no arrival but the appointment' },
  ];
}

export interface StandsLine { level: 'ok' | 'info' | 'warn'; text: string; fix?: string }

export function standsOn(t: Trip): StandsLine[] {
  const out: StandsLine[] = [];
  const moment = (name: string, a: At | null): StandsLine => (a === null ? { level: 'warn', text: `${name}: not known` }
    : a.src === 'board' || a.src === 'statement' ? { level: 'info', text: `${name}: from ${a.src === 'board' ? 'the appointment' : 'the statement'}`, fix: 'Tap Picked up and Delivered in the bot next time' }
      : { level: 'ok', text: `${name}: ${SRC_WORD[a.src]}` });
  out.push(moment('Arrived at the shipper', t.pickup.arrive), moment('Left the receiver', t.delivery.depart));
  const m = t.miles.loaded;
  out.push(m === null ? { level: 'warn', text: 'Loaded miles: none on the load', fix: 'Open the route on the Map to plan it' } : { level: m.src === 'gps' ? 'ok' : 'info', text: `Loaded miles: ${SRC_WORD[m.src]}` });
  if (t.miles.gps === null) out.push({ level: 'info', text: 'No recording in the app for this trip: its miles, stops and idle are the load’s', fix: 'Keep the Trip Logger phone running' });
  const f = t.fuel;
  if (f.gal === null) out.push({ level: 'warn', text: 'Fuel: not known yet', fix: 'Log every fill-up in the bot' });
  else if (f.measuredShare >= 1 - 1e-9) out.push({ level: 'ok', text: 'Fuel: measured by the fill-ups' });
  else if (f.dateOnly) out.push({ level: 'info', text: 'Fuel: estimated, because a fill-up has a date but no time', fix: 'Type the time with each fill-up in the bot' });
  else out.push({ level: 'info', text: f.measuredShare > 0 ? `Fuel: ${pct(f.measuredShare)} measured, the rest estimated` : 'Fuel: estimated', fix: 'Final at the next full fill-up' });
  if (t.money.grossUsd === null) out.push({ level: 'warn', text: 'No rate on the load', fix: 'Type the rate in the bot' });
  else out.push({ level: 'ok', text: `Gross: ${t.money.settlementId ? `the statement ${t.money.settlementId}` : 'the rate typed in the bot'}` });
  const w = t.weight.cargoLb;
  if (w.src === 'assumed') out.push({ level: 'info', text: 'Weight assumed', fix: 'Tap ⚖️ Weight in the bot' });
  else out.push({ level: 'ok', text: `Weight: ${SRC_WORD[w.src]}` });
  // the model's own notes (times out of order, overlap, the cross-check), without repeating the lines above
  for (const n of t.notes) {
    if (out.some((o) => o.text === n.text) || /^(Arrived at the shipper|Left the receiver): from|^Weight assumed/.test(n.text)) continue;
    out.push({ level: n.level, text: n.text, ...(n.fix ? { fix: n.fix } : {}) });
  }
  return out;
}
