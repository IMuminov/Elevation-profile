// One day as the Driving page draws it, the usual day or a recorded one: hours on the clock instead of instants, and the
// road signs along it (Log → Driving). Pure.
import { HABITS } from '../config';
import type { LngLat } from '../types';
import { MPS_PER_MPH } from '../truck/config';
import { clockS, type Trend, type Usual } from './usual';
import { lastAt, type HabitDay, type PartKind, type Stay } from './days';
import type { PlaceName, Visited } from './places';

export interface ViewPart { kind: PartKind; /** Hours on the clock (24 and more: the next day). */ a: number; b: number; held: boolean; place: PlaceName | null }
export interface DayView {
  key: string; /** On the shield. */ short: string; title: string;
  usual: boolean; /** Still going. */ open: boolean;
  t0: number; t1: number; parts: ViewPart[];
  driveH: number; longestH: number; stopH: number | null;
  speedMph: number | null; fastPct: number | null;
  /** Where it was parked at the end. */ endPlace: PlaceName | null;
  /** The recorded speed (mph) at an hour of the clock; null on the usual day. */ speedAt: ((h: number) => number) | null;
}
/** What the signs say beside the day itself. */
export interface HabitsView {
  days: DayView[];
  usual: Usual | null;
  /** null: too few days to say. */ trends: Trend[] | null;
  places: Visited[];
  /** Seconds from standing to `HABITS.launch.mph`, or null. */ launchS: number | null;
}

export type Sign =
  | { k: 'head' } | { k: 'speed' } | { k: 'places' } | { k: 'launch' } | { k: 'end' }
  | { k: 'stop'; n: number; part: ViewPart } | { k: 'gap'; part: ViewPart }
  | { k: 'past'; /** Hours over the usual. */ over: number }
  | { k: 'trend'; trend: Trend } | { k: 'steady' };

const H = 3600;

export function usualView(u: Usual): DayView {
  let t = u.startS / H;
  const t0 = t;
  const parts = u.legs.map((l): ViewPart => { const a = t; t += l.s / H; return { kind: l.kind, a, b: t, held: l.kind === 'stop' && l.s >= HABITS.heldS, place: null }; });
  return {
    key: 'usual', short: 'Usual', title: 'Your usual day', usual: true, open: false, t0, t1: t, parts,
    driveH: u.dayS / H, longestH: u.stretchS / H, stopH: u.stopS === null ? null : u.stopS / H,
    speedMph: u.speedMph, fastPct: u.fastShare === null ? null : u.fastShare * 100, endPlace: null, speedAt: null,
  };
}

export function recordedView(d: HabitDay, stays: readonly Stay[], name: (p: LngLat) => PlaceName | null): DayView {
  const zone = d.tz ? { timeZone: d.tz } : {};
  const t0 = clockS(d.startTs, d.tz) / H;
  const at = (ts: number): number => t0 + (ts - d.startTs) / (H * 1000);
  const end = stays.find((s) => s.endTs > d.endTs && s.startTs <= d.endTs + 60_000);
  return {
    key: String(d.startTs), short: new Intl.DateTimeFormat('en-US', { day: 'numeric', ...zone }).format(d.startTs),
    title: new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...zone }).format(d.startTs),
    usual: false, open: d.open, t0, t1: at(d.endTs),
    parts: d.parts.map((p) => ({
      kind: p.kind, a: at(p.startTs), b: at(p.endTs), held: p.kind === 'stop' && p.endTs - p.startTs >= HABITS.heldS * 1000,
      place: p.lng !== undefined && p.lat !== undefined ? name([p.lng, p.lat]) : null,
    })),
    driveH: d.driveS / H, longestH: d.longestS / H, stopH: null,
    speedMph: d.speedMph, fastPct: d.fastShare === null ? null : d.fastShare * 100,
    endPlace: end && !d.open ? name([end.lng, end.lat]) : null,
    speedAt: (h) => {
      const ts = d.startTs + (h - t0) * H * 1000, i = lastAt(d.samples, ts), s = d.samples[i];
      if (!s || ts > s.t1 + 60_000) return 0;
      const mph = (x: typeof s): number => (x.dt > 0 ? x.m / x.dt / MPS_PER_MPH : 0), n = d.samples[i + 1];
      const f = Math.min(1, Math.max(0, (ts - s.t0) / Math.max(1, s.t1 - s.t0)));
      return n && n.t0 - s.t1 < 1000 ? mph(s) * (1 - f) + mph(n) * f : mph(s);
    },
  };
}

/** Hours driven by clock hour `t`. */
export const drivenAt = (v: DayView, t: number): number => v.parts.reduce((a, p) => (p.kind === 'drive' ? a + Math.max(0, Math.min(t, p.b) - p.a) : a), 0);

/** The clock hour when `h` hours have been driven. */
export function whenDriven(v: DayView, h: number): number {
  let s = 0;
  for (const p of v.parts) {
    if (p.kind !== 'drive') continue;
    if (h <= s + p.b - p.a) return p.a + Math.max(0, h - s);
    s += p.b - p.a;
  }
  return v.t1;
}

export const partAt = (v: DayView, t: number): ViewPart | undefined => v.parts.find((p) => t >= p.a && t < p.b);

/** The signs that say something about the driver, not about one moment. */
function infoSigns(v: DayView, all: HabitsView): Sign[] {
  const speed: Sign[] = v.speedMph === null ? [] : [{ k: 'speed' }];
  if (!v.usual) return speed;
  const trends: Sign[] = all.trends === null ? [] : all.trends.length ? all.trends.map((trend) => ({ k: 'trend', trend })) : [{ k: 'steady' }];
  const [first, ...rest] = trends;
  return [...speed, ...(first ? [first] : []), ...(all.places.length ? [{ k: 'places' as const }] : []), ...(all.launchS === null ? [] : [{ k: 'launch' as const }]), ...rest];
}

/** A sign is read best this long before the truck is at it (hours). */
export const BEFORE_H = 0.1;
/** A drive this much longer than usual (hours) gets the "Past your usual" sign. */
const PAST_H = 0.2;
const pastOf = (v: DayView, all: HabitsView, p: ViewPart): number | null => {
  const u = all.usual;
  return !v.usual && u && p.kind === 'drive' && p.b - p.a > u.stretchS / H + PAST_H ? p.b - p.a - u.stretchS / H : null;
};

export interface PlacedSign { sign: Sign; /** Hours driven when the truck is at it. */ at: number }

/** The signs along the driver's view, in order: the day's own where they happened, the others in the longest free stretches. */
export function cabSigns(v: DayView, all: HabitsView): PlacedSign[] {
  const out: PlacedSign[] = [{ sign: { k: 'head' }, at: 0.3 }];
  let driven = 0, n = 0;
  for (const p of v.parts) {
    if (p.kind === 'drive') {
      const over = pastOf(v, all, p);
      if (over !== null) out.push({ sign: { k: 'past', over }, at: driven + all.usual!.stretchS / H });
      driven += p.b - p.a;
    } else out.push({ sign: p.kind === 'stop' ? { k: 'stop', n: ++n, part: p } : { k: 'gap', part: p }, at: driven + 0.09 });
  }
  out.push({ sign: { k: 'end' }, at: driven + BEFORE_H });
  const byAt = (a: PlacedSign, b: PlacedSign): number => a.at - b.at;
  // each goes in the middle of the longest free stretch left; then they are named in the order they stand
  const info = infoSigns(v, all), spots: number[] = [];
  for (let i = 0; i < info.length; i++) {
    const taken = [...out.map((s) => s.at), ...spots].sort((a, b) => a - b);
    let best = 0, room = 0;
    for (let j = 1; j < taken.length; j++) { const r = taken[j]! - taken[j - 1]!; if (r > room + 1e-9) { room = r; best = (taken[j]! + taken[j - 1]!) / 2; } }
    if (room < 0.5) break; // a short day has no room for more
    spots.push(best);
  }
  spots.sort((a, b) => a - b).forEach((at, i) => out.push({ sign: info[i]!, at }));
  return out.sort(byAt);
}

export type RoadItem = { k: 'leg'; hours: number } | Sign;

/** The road from the top down: each drive, the sign beside it, each stop. */
export function roadItems(v: DayView, all: HabitsView): RoadItem[] {
  const info = infoSigns(v, all).filter((s) => s.k !== 'speed');
  const out: RoadItem[] = [], drives = v.parts.filter((p) => p.kind === 'drive').length;
  let n = 0, leg = 0;
  for (const p of v.parts) {
    if (p.kind === 'drive') {
      out.push({ k: 'leg', hours: p.b - p.a });
      const over = pastOf(v, all, p);
      if (over !== null) out.push({ k: 'past', over });
      // the first drive has the speed sign beside it already
      leg++;
      if (leg > 1) out.push(...info.splice(0, Math.ceil(info.length / (drives - leg + 1))));
    } else out.push(p.kind === 'stop' ? { k: 'stop', n: ++n, part: p } : { k: 'gap', part: p });
  }
  return [...out, ...info, { k: 'end' }];
}
