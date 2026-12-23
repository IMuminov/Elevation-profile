// Which states the diesel is bought in (Log → Fill-ups, 2026-12-23), and what a gallon costs there against the average.
// Pure. The state comes from the fill-up's coordinates when it has them, else from its place text ("Joplin, MO").
import { stateCode, STATE_NAMES } from '../geocode/states';
import { stateAt, type StateShape } from '../live/stateLines';
import { fillupInstant } from '../trip/fillupLink';
import type { Fillup } from './fillups';

const NAMES = new Map(Object.entries(STATE_NAMES).map(([name, code]) => [code, name]));
/** "TX" → "Texas". */
export const stateName = (code: string): string => NAMES.get(code) ?? code;

/** The state in a place text: "Pilot, Joplin, MO 64804, USA" and "Joplin, Missouri" → "MO"; null when it names none. */
export function stateInText(label: string | null): string | null {
  const parts = (label ?? '').split(',').map((p) => p.replace(/\b\d{5}(-\d{4})?\b/, '').trim()).filter(Boolean);
  // the first part is the town or the street: "Nevada, MO" is in Missouri, and "Nevada" alone says nothing
  for (let i = parts.length - 1; i > 0; i--) {
    const code = stateCode(parts[i]);
    if (code) return code;
  }
  const tail = parts[parts.length - 1]?.match(/\s([A-Z]{2})$/)?.[1];
  return tail ? stateCode(tail) : null;
}

export function fillupState(f: Fillup, shapes: StateShape[] | null): string | null {
  const { lat, lng, label } = f.location;
  const at = shapes && lat !== null && lng !== null ? stateAt(shapes, lng, lat) : null;
  return at ?? stateInText(label);
}

export interface StateShare {
  /** Null: the fill-ups whose place names no state. */
  code: string | null;
  count: number;
  gallons: number;
  /** Of all the gallons, 0–1. */
  share: number;
  /** Dollars per gallon, and that minus the average over all the states (negative = cheaper). */
  price: number;
  diff: number;
}
export interface StateSummary { states: StateShare[]; count: number; avgPrice: number }

/** The states by gallons bought since `sinceTs`, most first; unknown places come last. Null without fill-ups. */
export function stateSummary(fillups: readonly Fillup[], shapes: StateShape[] | null, sinceTs: number): StateSummary | null {
  const groups = new Map<string | null, { count: number; gallons: number; usd: number }>();
  let count = 0, gallons = 0, usd = 0;
  for (const f of fillups) {
    const at = fillupInstant(f, null);
    if (!at || at.ts < sinceTs) continue;
    const code = fillupState(f, shapes);
    const g = groups.get(code) ?? { count: 0, gallons: 0, usd: 0 };
    const paid = f.pricePerGal * f.gallons;
    groups.set(code, { count: g.count + 1, gallons: g.gallons + f.gallons, usd: g.usd + paid });
    count++; gallons += f.gallons; usd += paid;
  }
  if (!count) return null;
  const avgPrice = usd / gallons;
  const states = [...groups].map(([code, g]) => ({ code, count: g.count, gallons: g.gallons, share: g.gallons / gallons, price: g.usd / g.gallons, diff: g.usd / g.gallons - avgPrice }))
    .sort((a, b) => Number(a.code === null) - Number(b.code === null) || b.gallons - a.gallons);
  return { states, count, avgPrice };
}

/** "76% of your diesel comes from Texas, Oklahoma and Missouri"; null when no place names a state. */
export function statesHeadline(s: StateSummary, max: number): string | null {
  const top = s.states.filter((x) => x.code !== null).slice(0, max);
  if (!top.length) return null;
  const names = top.map((x) => stateName(x.code!));
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]!;
  if (top.length === s.states.length) return `All of your diesel comes from ${list}`;
  // never "100%" while some of it comes from elsewhere
  return `${Math.min(99, Math.round(top.reduce((t, x) => t + x.share, 0) * 100))}% of your diesel comes from ${list}`;
}

/** Which shade a state gets, 0 (least) to `shades` − 1 (the state with the most). */
export const shadeOf = (share: number, most: number, shades: number): number => Math.min(shades - 1, Math.max(0, Math.ceil((share / most) * shades) - 1));
