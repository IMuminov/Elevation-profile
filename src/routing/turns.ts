// The route's turns, from Valhalla's maneuvers: what kind, where (meters along the route) and onto which road. Pure.
import type { RouteTurn, TurnKind } from '../types';
import type { TripManeuver } from './trip';

/** Valhalla maneuver type → the turn shown; types missing here (start, "becomes", continue, stay straight) are skipped. */
const KIND: Partial<Record<number, TurnKind>> = {
  4: 'arrive', 5: 'arrive-right', 6: 'arrive-left',
  9: 'slight-right', 10: 'right', 11: 'sharp-right', 12: 'uturn-right', 13: 'uturn-left',
  14: 'sharp-left', 15: 'left', 16: 'slight-left',
  17: 'ramp-straight', 18: 'ramp-right', 19: 'ramp-left', 20: 'exit-right', 21: 'exit-left',
  23: 'keep-right', 24: 'keep-left', 25: 'merge', 26: 'roundabout', 28: 'ferry',
  37: 'merge-right', 38: 'merge-left',
};

const first = (els?: Array<{ text: string }>): string | undefined => els?.find((e) => e.text.trim())?.text.trim();

/** The road a maneuver goes onto, as a sign would name it: the exit's branch or "toward", else the street. */
export function roadOf(m: TripManeuver): string | undefined {
  const s = m.sign;
  const type = m.type ?? 0;
  const exit = type >= 17 && type <= 21; // ramps and exits
  const street = first((m.street_names ?? []).map((text) => ({ text }))) ?? first((m.begin_street_names ?? []).map((text) => ({ text })));
  return exit ? first(s?.exit_branch_elements) ?? first(s?.exit_toward_elements) ?? street : street ?? first(s?.exit_toward_elements);
}

/**
 * The turns of one leg. `d` is the cumulative distance (meters) of the leg's points, `offsetM` the distance of the leg's
 * start along the whole route. `arrive`: keep the leg's arrival (false for a stop the router added itself).
 */
export function turnsOf(maneuvers: readonly TripManeuver[], d: ArrayLike<number>, offsetM: number, arrive = true): RouteTurn[] {
  const out: RouteTurn[] = [];
  for (const m of maneuvers) {
    const kind = KIND[m.type ?? -1];
    if (!kind || (!arrive && kind.startsWith('arrive'))) continue;
    const i = Math.max(0, Math.min(m.begin_shape_index, d.length - 1));
    const t: RouteTurn = { atM: offsetM + d[i]!, kind };
    const road = roadOf(m);
    if (road) t.road = road;
    const exit = first(m.sign?.exit_number_elements);
    if (exit) t.exit = exit;
    if (kind === 'roundabout' && m.roundabout_exit_count) t.roundaboutExit = m.roundabout_exit_count;
    out.push(t);
  }
  return out;
}
