import { TOLL_TRUCK, TRANSPONDERS } from '../config';
import type { Facility, IssuerRule, PayRule, RateVersion, TollOptions } from './types';

export type RateStatus = 'verified' | 'estimated' | 'unavailable' | 'expired' | 'pending' | 'prohibited' | 'local';

export interface RateQuote {
  /** dollars; null when no verified rate applies. For dynamic pricing: the published minimum */
  amount: number | null;
  /** dynamic pricing only: the published maximum (dollars) */
  max?: number;
  status: RateStatus;
  payLabel: string;
  version: RateVersion | null;
  reason?: string;
}

/** The rate version in force at `t`, or null (expired / not yet published). */
export function versionAt(f: Facility, t: number): RateVersion | null {
  return (
    f.versions.find((v) => Date.parse(v.from) <= t && (v.to == null || t < Date.parse(v.to))) ?? null
  );
}

/**
 * No version in force at `t`: the nearest published one (the latest that ended before `t`, else the first that starts
 * after it), used as an estimate. Null only when the facility has no versions at all.
 */
export function nearestVersion(f: Facility, t: number): RateVersion | null {
  const before = f.versions.filter((v) => Date.parse(v.from) <= t);
  if (before.length) return before[before.length - 1]!;
  return f.versions[0] ?? null;
}

/** Pure: is the pair entry → exit an estimate in this version? */
export function isEstimatedPair(v: RateVersion, entry: string, exit: string): boolean {
  const e = v.estimated;
  if (!e) return false;
  const exits = [...(e[entry] ?? []), ...(e['*'] ?? [])];
  return exits.includes(exit) || exits.includes('*');
}

/** Wall-clock parts of `t` in an IANA zone (no dependency on the device's zone). */
function zoned(t: number, zone: string): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(t));
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? '0';
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { weekday: wd, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const inBands = (minutes: number, bands: Array<[string, string]>) => bands.some(([a, b]) => minutes >= hm(a) && minutes < hm(b));
const isWeekend = (weekday: number) => weekday === 0 || weekday === 6;

/** True when `t` (time of entry) falls in the facility's peak band. Facilities without bands are always "peak". */
export function isPeak(f: Facility, t: number): boolean {
  const tb = f.timeBands;
  if (!tb) return true;
  const { weekday, minutes } = zoned(t, tb.zone);
  const day = tb.peak.byDay?.[weekday];
  if (day) return inBands(minutes, day);
  if (isWeekend(weekday)) return tb.peak.weekends ? inBands(minutes, tb.peak.weekends) : tb.peak.weekendAllDay;
  return inBands(minutes, tb.peak.weekdays);
}

/** The issuer rule's column at time of entry `t`: the first step whose bands contain `t`, else its default. */
export function issuerColumn(rule: IssuerRule, t: number): { key: string; label: string } {
  if (rule.steps?.length && rule.zone) {
    const { weekday, minutes } = zoned(t, rule.zone);
    const step = rule.steps.find((s) => inBands(minutes, s.byDay?.[weekday] ?? (isWeekend(weekday) ? s.weekends : s.weekdays) ?? []));
    if (step) return { key: step.key, label: step.label };
  }
  return { key: rule.key, label: rule.label };
}

const transponderName = (id: string) => TRANSPONDERS.find(([k]) => k === id)?.[1] ?? id;

/**
 * Rate column for this payment, transponder, agency and entry time. Paying by transponder where the facility does
 * not accept the driver's transponder bills the plate (pay-by-mail) rate.
 */
export function payColumn(
  f: Facility,
  o: Pick<TollOptions, 'payment' | 'agency' | 'transponder'>,
  entryTime: number,
): { key: string; label: string } | null {
  const tag = o.transponder ?? 'e-zpass';
  const refused = o.payment === 'ezpass' && f.accepts !== undefined && !f.accepts.includes(tag);
  const rule: PayRule | undefined = f.payments?.[refused ? 'plate' : o.payment];
  if (!rule) return null;
  const suffix = refused ? ` (${transponderName(tag)} not accepted)` : '';
  const issuer = rule.issuers?.find((r) => r.agencies.includes(o.agency) || r.agencies.includes('*'));
  if (issuer) {
    const c = issuerColumn(issuer, entryTime);
    return { key: c.key, label: c.label + suffix };
  }
  const off = rule.offPeak;
  if (off && (off.agencies.includes('*') || off.agencies.includes(o.agency)) && !isPeak(f, entryTime)) {
    return { key: off.key, label: off.label + suffix };
  }
  return { key: rule.key, label: rule.label + suffix };
}

/** Published limits the default truck (80,000 lb, 13 ft 6 in) breaks, in words. */
export function restrictionWarnings(f: Facility, truck: { weightLb: number; heightIn: number } = TOLL_TRUCK): string[] {
  const r = f.restrictions;
  const out: string[] = [];
  if (f.status === 'trucks-prohibited' || r?.trucksProhibited) out.push('Trucks are not allowed on this facility');
  if (r?.maxWeightLb != null && truck.weightLb > r.maxWeightLb) out.push(`Weight limit ${r.maxWeightLb.toLocaleString('en-US')} lb`);
  if (r?.maxHeightIn != null && truck.heightIn > r.maxHeightIn) {
    out.push(`Height limit ${Math.floor(r.maxHeightIn / 12)} ft ${r.maxHeightIn % 12} in`);
  }
  if (r?.hazmat) out.push(r.hazmat);
  return out;
}

/** Price one ticket (entry → exit) or one charge point (`exit` = '*'). Never returns 0 for missing data. */
export function quote(f: Facility, entry: string, exit: string, o: TollOptions, entryTime: number): RateQuote {
  if (f.status === 'trucks-prohibited' || f.restrictions?.trucksProhibited) {
    return { amount: null, status: 'prohibited', payLabel: '', version: null, reason: 'Trucks are not allowed on this facility' };
  }
  if (f.status === 'local') {
    return { amount: null, status: 'local', payLabel: '', version: null, reason: 'Local toll, rate not tracked' };
  }
  if (f.status !== 'verified') {
    return { amount: null, status: 'pending', payLabel: '', version: null, reason: 'Tariff not yet verified' };
  }
  const inForce = versionAt(f, entryTime);
  const v = inForce ?? nearestVersion(f, entryTime);
  if (!v) {
    return { amount: null, status: 'expired', payLabel: '', version: null, reason: 'No verified rates for this date' };
  }
  const col = payColumn(f, o, entryTime);
  // an estimate: another date's published rates, or a pair the operator does not publish (derived by the adapter)
  const notes: string[] = [];
  if (!inForce) notes.push(`Rates in force from ${v.from.slice(0, 10)} applied to this date (estimate)`);
  const axles = Math.min(Math.max(o.axles, v.axles[0]!), v.axles[v.axles.length - 1]!);
  if (isEstimatedPair(v, entry, exit) || (col && v.estimatedCols?.includes(col.key)) || v.estimatedAxles?.includes(axles)) {
    notes.push(v.estimateNote ?? 'Estimated rate (not published by the operator)');
  }
  const ok: RateStatus = notes.length ? 'estimated' : 'verified';
  const why = notes.length ? { reason: notes.join('. ') } : {};
  const pi = col ? v.pay.indexOf(col.key) : -1;
  const ai = v.axles.indexOf(axles);
  const arr = v.rates[entry]?.[exit];
  if (!col || pi < 0 || ai < 0 || !arr) {
    return {
      amount: null,
      status: 'unavailable',
      payLabel: col?.label ?? '',
      version: v,
      reason: arr ? 'No rate for this payment method' : `No published rate from ${entry} to ${exit}`,
    };
  }
  const k = pi * v.axles.length + ai;
  const cents = arr[k]!;
  if (cents < 0) return { amount: null, status: 'unavailable', payLabel: col.label, version: v, reason: 'No published rate' };
  if (v.pricing === 'dynamic') {
    const hi = v.ratesMax?.[entry]?.[exit]?.[k] ?? -1;
    // never invent a typical value: without a published maximum the charge is unpriced
    if (hi < cents) return { amount: null, status: 'unavailable', payLabel: col.label, version: v, reason: 'No published price range' };
    return { amount: cents / 100, max: hi / 100, status: ok, payLabel: col.label, version: v, ...why };
  }
  return { amount: cents / 100, status: ok, payLabel: col.label, version: v, ...why };
}
