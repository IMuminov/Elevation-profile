// The next turn ahead of the truck on the active route, and the words for it. Pure.
import { NEXT_TURN } from '../config';
import type { RouteTurn, TurnKind } from '../types';

/** The first turn not yet passed at `alongM` (meters along the route) and how far ahead it is; null after the last. */
export function nextTurn(turns: readonly RouteTurn[], alongM: number, passedM: number = NEXT_TURN.passedM): { turn: RouteTurn; distanceM: number } | null {
  let lo = 0, hi = turns.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (turns[mid]!.atM + passedM <= alongM) lo = mid + 1; else hi = mid;
  }
  const turn = turns[lo];
  return turn ? { turn, distanceM: Math.max(0, turn.atM - alongM) } : null;
}

const WORDS: Record<TurnKind, string> = {
  'slight-right': 'Slight right', right: 'Turn right', 'sharp-right': 'Sharp right', 'uturn-right': 'U-turn', 'uturn-left': 'U-turn',
  'sharp-left': 'Sharp left', left: 'Turn left', 'slight-left': 'Slight left', 'ramp-straight': 'Take ramp', 'ramp-right': 'Ramp right',
  'ramp-left': 'Ramp left', 'exit-right': 'Exit right', 'exit-left': 'Exit left', 'keep-right': 'Keep right', 'keep-left': 'Keep left',
  merge: 'Merge', 'merge-right': 'Merge right', 'merge-left': 'Merge left', roundabout: 'Roundabout', ferry: 'Ferry',
  arrive: 'Arrive', 'arrive-right': 'Arrive, right', 'arrive-left': 'Arrive, left',
};

const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** What to do: "Turn left", "Exit right", "Roundabout, 2nd exit". */
export function turnWords(t: RouteTurn): string {
  return t.kind === 'roundabout' && t.roundaboutExit ? `Roundabout, ${ordinal(t.roundaboutExit)} exit` : WORDS[t.kind];
}

/** Where to: "Exit 34A · NJ 15 South", "Washington Street"; empty when the router named nothing. */
export function turnRoad(t: RouteTurn): string {
  return [t.exit ? `Exit ${t.exit}` : '', t.road ?? ''].filter(Boolean).join(' · ');
}
