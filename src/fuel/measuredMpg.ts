// Planning fuel economy learned from the fill-ups (owner, 2026-12-12; pure). Every planned fuel figure that is not the
// route simulation (deadhead fuel, the toll comparison, the MPG chart's line) used fixed guesses (7.5–7.75 mpg); it now
// uses what the truck measured:
//   mpg            = Σ trip miles (ground) ÷ Σ gallons over the newest FILLUPS.planningIntervals intervals with trip
//                    miles; an interval an out-of-the-ordinary rule points at (a partial or unlogged fill-up) waits
//   idleGalPerMile = the idle the trip engine hours show (engine hours − trip miles at the running speed), × the idle
//                    fuel rate, per trip mile: the route simulation is driving only, so load estimates add this
// Before the first interval with trip miles the old guess (FINANCE.deadheadMpg) is used and said so.
import { FILLUPS, FINANCE, TRIP } from '../config';
import { TRUCK } from '../truck/config';
import { truckFillups, type TruckId } from '../truck/trucks';
import { fillupIntervals, OUT_OF_ORDINARY } from '../trip/intervals';
import type { Fillup } from './fillups';

export interface PlanningFuel {
  /** Ground miles per gallon, idle and stops included. */
  mpg: number;
  /** 'measured' from the fill-ups, else 'assumed' (FINANCE.deadheadMpg). */
  source: 'measured' | 'assumed';
  /** What the measured figure stands on. */
  intervals: number; miles: number; gallons: number;
  /** Idle gallons per trip mile from the engine hours (0 without any), and how many intervals had engine hours. */
  idleGalPerMile: number;
  idleIntervals: number;
}

/**
 * `truck`: only its fill-ups count (none: all). `idleGalPerH`: the idle rate to price the idle at (the season's, model audit M5). `runMph`: the truck's running average
 * speed from the recorded track (src/fuel/runSpeed.ts, model audit M10), else the bot's assumed one.
 */
export function planningFuel(
  fillups: readonly Fillup[], idleGalPerH: number = TRUCK.priors.idleFuelGalPerH, runMph: number | null = null,
  engine?: ReadonlyMap<string, import('../trip/engineHours').EngineTime>,
  truck?: TruckId,
): PlanningFuel {
  const mph = runMph !== null && runMph > 0 ? runMph : TRIP.engineHours.fallbackRunMph;
  const ints = fillupIntervals(truck ? truckFillups(fillups, truck) : fillups, [], null)
    .filter((i) => i.mpgSource === 'odometer' && i.milesOdometer !== null && i.gallonsMeasured > 0 && !i.flags.some((f) => OUT_OF_ORDINARY.has(f.kind)))
    .slice(-FILLUPS.planningIntervals);
  const miles = ints.reduce((t, i) => t + i.milesOdometer!, 0);
  const gallons = ints.reduce((t, i) => t + i.gallonsMeasured, 0);
  const withHours = ints.filter((i) => i.engineMinutes !== null);
  const hMiles = withHours.reduce((t, i) => t + i.milesOdometer!, 0);
  const idleH = withHours.reduce((t, i) => {
    const own = engine?.get(`${i.fromFillupId}>${i.toFillupId}`);
    return t + (own ? own.idleS / 3600 : Math.max(0, i.engineMinutes! / 60 - i.milesOdometer! / mph));
  }, 0);
  const idle = { idleGalPerMile: hMiles > 0 ? (idleH * idleGalPerH) / hMiles : 0, idleIntervals: withHours.length };
  if (!(miles > 0 && gallons > 0)) return { mpg: FINANCE.deadheadMpg, source: 'assumed', intervals: 0, miles: 0, gallons: 0, ...idle };
  return { mpg: miles / gallons, source: 'measured', intervals: ints.length, miles, gallons, ...idle };
}

/** "6.38 mpg measured over 3 fill-ups (1,942 mi)" or "7.75 mpg assumed (no trip miles logged yet)". */
export const planningText = (p: PlanningFuel): string => p.source === 'measured'
  ? `${p.mpg.toFixed(2)} mpg measured over your last ${p.intervals} fill-up${p.intervals === 1 ? '' : 's'} (${Math.round(p.miles).toLocaleString('en-US')} mi)`
  : `${p.mpg.toFixed(2)} mpg assumed (no trip miles logged yet)`;
