// The few big roads a route runs on ("I-80, I-76"), so two routes can be told apart by name. Pure.
import { ROUTE_NAME } from '../config';

export interface RoadPiece {
  /** Names the router gives the stretch, e.g. ["I 80 East", "Ohio Turnpike"]. */
  names: string[];
  /** Length of the stretch, in any unit (only shares matter). */
  length: number;
}

const NUMBERED = /^(I|US|[A-Z]{2}|SR|CR)[ -]?(\d+[A-Z]?)\b/;

/** One stretch's road: its numbered name when it has one ("I 80 East" → "I-80", "US 30" → "US-30"), else its first name. */
export function roadName(names: readonly string[]): string | null {
  for (const n of names) {
    const m = NUMBERED.exec(n.trim());
    if (m) return `${m[1]}-${m[2]}`;
  }
  return names[0]?.trim() || null;
}

/**
 * The roads that carry at least `minShare` of the route, longest first cut to `max`, listed in the order they are
 * driven. Ramps and short connecting streets fall away by themselves.
 */
export function mainRoads(pieces: readonly RoadPiece[], max: number = ROUTE_NAME.maxRoads, minShare: number = ROUTE_NAME.minShare): string[] {
  const total = pieces.reduce((a, p) => a + Math.max(0, p.length), 0);
  if (!(total > 0)) return [];
  const byRoad = new Map<string, { length: number; first: number }>();
  pieces.forEach((p, i) => {
    const name = roadName(p.names);
    if (!name || !(p.length > 0)) return;
    const cur = byRoad.get(name);
    if (cur) cur.length += p.length;
    else byRoad.set(name, { length: p.length, first: i });
  });
  return [...byRoad.entries()]
    .filter(([, v]) => v.length / total >= minShare)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, max)
    .sort((a, b) => a[1].first - b[1].first)
    .map(([name]) => name);
}
