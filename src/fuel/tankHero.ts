// The top of Today → Fuel now (design A "Gauge", owner 2026-12-18): the gallons in the tank big, a pill with the miles
// until the gauge reads E, an E–¼–½–¾–F gauge with where the needle will be at the end of the route, and one line that
// says whether a stop is needed. Pure: the screen only lays out what this returns.
import { TANK } from '../config';
import type { TankLevel } from './tankLevel';
import { tankBasis, type TankModel } from './tankModel';

export type Tone = 'ok' | 'warn' | 'bad';

export interface TankHero {
  /** "142" (the unit is drawn after it), or "—" while the tank is not known. */
  big: string;
  /** "679 mi to E"; null hides the pill. */
  pill: { text: string; tone: Tone } | null;
  /** Where the needle is now and where it will be at the end of the route, 0 (E) … 1 (F); null: not drawn. */
  nowAt: number | null;
  endAt: number | null;
  /** The bold start of the line ("Arrive in Oak Creek with ≈ 67 gal") and the rest; `tone` colours the bold part. */
  lead: string;
  rest: string;
  tone: Tone;
  /** What the figure stands on (miles since the fill-up, the MPG it uses, the tank's size), muted under the line. */
  basis: string;
}

const n0 = (x: number): string => Math.round(x).toLocaleString('en-US');
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const MPG_WORD: Record<TankLevel['mpgSource'], string> = { last: 'the last tank', recent: 'recent tanks', assumed: 'assumed' };

/** Where the dash needle stands with `gal` in the tanks: E at the tank's `belowEGal`, F at its `fullGal`. */
export function needleAt(gal: number, t: Pick<TankModel, 'belowEGal' | 'fullGal'>): number {
  return clamp01((gal - t.belowEGal) / (t.fullGal - t.belowEGal));
}

/** "about ¼ tank" for a needle position; "below E" under it. */
export function gaugeWord(at: number, gal: number, belowEGal: number): string {
  if (gal < belowEGal) return 'below E on the gauge';
  const marks: Array<[number, string]> = [[0, 'E'], [0.25, '¼ tank'], [0.5, '½ tank'], [0.75, '¾ tank'], [1, 'a full tank']];
  let best = marks[0]!;
  for (const m of marks) if (Math.abs(m[0] - at) < Math.abs(best[0] - at)) best = m;
  return best[1] === 'E' ? 'the gauge near E' : `about ${best[1]}`;
}

/**
 * `tank`: the tank now (null: no full fill-up yet). `routeGal`: the forecast's gallons for the rest of the route on the
 * map (null: no route, or not known yet). `place`: where the route ends ("Oak Creek"), '' when not known.
 */
export function tankHero(tank: TankLevel | null, routeGal: number | null, place: string): TankHero {
  if (!tank) {
    return { big: '—', pill: null, nowAt: null, endAt: null, lead: 'Not known yet', rest: ': log a full fill-up in the bot and the tank counts down from it.', tone: 'ok', basis: '' };
  }
  if (tank.leftGal === null || tank.toEMi === null || tank.milesSince === null) {
    return { big: '—', pill: null, nowAt: null, endAt: null, lead: 'Not known yet', rest: ': no driving recorded since the last full fill-up.', tone: 'ok', basis: '' };
  }
  const left = tank.leftGal;
  const toE = tank.toEMi;
  const pill = { text: toE <= 0 ? 'At E' : `${n0(toE)} mi to E`, tone: (toE <= 0 ? 'bad' : toE < TANK.lowToEMi ? 'warn' : 'ok') as Tone };
  const nowAt = needleAt(left, tank.tank);
  const basis = `${n0(tank.milesSince)} mi since the fill-up at ${tank.mpg.toFixed(1)} mpg (${MPG_WORD[tank.mpgSource]}) · ${tankBasis(tank.tank)}`;
  const base = { big: n0(left), pill, nowAt, basis };
  if (routeGal === null || !Number.isFinite(routeGal) || routeGal < 0) {
    return { ...base, endAt: null, lead: `≈ ${n0(tank.rangeMi ?? 0)} mi`, rest: ' until the tanks are empty.', tone: 'ok' };
  }
  const end = left - routeGal;
  const there = place ? ` ${place}` : ' the end of the route';
  if (end < 0) {
    return { ...base, endAt: 0, lead: `${n0(-end)} gal short of${there}`, rest: ' · fill up on the way.', tone: 'bad' };
  }
  const endAt = needleAt(end, tank.tank);
  const arrive = place ? `Arrive in ${place} with ≈ ${n0(end)} gal` : `≈ ${n0(end)} gal at the end of the route`;
  if (end < tank.tank.belowEGal) return { ...base, endAt, lead: arrive, rest: ' · the gauge reads E before you get there. Fill up on the way.', tone: 'warn' };
  return { ...base, endAt, lead: arrive, rest: ` · ${gaugeWord(endAt, end, tank.tank.belowEGal)}. No stop needed for this route.`, tone: 'ok' };
}
