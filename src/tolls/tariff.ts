import type { Facility, PayRule, RateVersion, TollOptions } from './types';

export type RateStatus = 'verified' | 'unavailable' | 'expired' | 'pending';

export interface RateQuote {
  /** dollars; null when no verified rate applies */
  amount: number | null;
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

/** True when `t` (time of entry) falls in the facility's peak band. Facilities without bands are always "peak". */
export function isPeak(f: Facility, t: number): boolean {
  const tb = f.timeBands;
  if (!tb) return true;
  const { weekday, minutes } = zoned(t, tb.zone);
  if (weekday === 0 || weekday === 6) return tb.peak.weekendAllDay;
  const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  return tb.peak.weekdays.some(([a, b]) => minutes >= hm(a) && minutes < hm(b));
}

/** Rate column for this payment, agency and entry time. */
export function payColumn(f: Facility, o: Pick<TollOptions, 'payment' | 'agency'>, entryTime: number): { key: string; label: string } | null {
  const rule: PayRule | undefined = f.payments?.[o.payment];
  if (!rule) return null;
  if (rule.offPeak && rule.offPeak.agencies.includes(o.agency) && !isPeak(f, entryTime)) {
    return { key: rule.offPeak.key, label: rule.offPeak.label };
  }
  return { key: rule.key, label: rule.label };
}

/** Price one ticket (entry → exit) or one charge point (`exit` = '*'). Never returns 0 for missing data. */
export function quote(f: Facility, entry: string, exit: string, o: TollOptions, entryTime: number): RateQuote {
  if (f.status !== 'verified') {
    return { amount: null, status: 'pending', payLabel: '', version: null, reason: 'Tariff not yet verified' };
  }
  const v = versionAt(f, entryTime);
  if (!v) {
    return { amount: null, status: 'expired', payLabel: '', version: null, reason: 'No verified rates for this date' };
  }
  const col = payColumn(f, o, entryTime);
  const pi = col ? v.pay.indexOf(col.key) : -1;
  const ai = v.axles.indexOf(Math.min(Math.max(o.axles, v.axles[0]!), v.axles[v.axles.length - 1]!));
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
  const cents = arr[pi * v.axles.length + ai]!;
  if (cents < 0) return { amount: null, status: 'unavailable', payLabel: col.label, version: v, reason: 'No published rate' };
  return { amount: cents / 100, status: 'verified', payLabel: col.label, version: v };
}
