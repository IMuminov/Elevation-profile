import {
  TOLL_AREA_TOL_M,
  TOLL_MERGE_GAP_M,
  TOLL_NODE_TOL_M,
  TOLL_POINT_BEARING_DEG,
  TOLL_POINT_TOL_M,
  TOLL_RAMP_MAX_M,
  TOLL_EXIT_TAIL_MAX_M,
  TOLL_UNCOVERED_MIN_M,
} from '../config';
import type { LngLat, TollRun } from '../types';
import { bearing, cumulativeDistances, haversine } from '../util/geo';
import { nearestPointOnPolyline } from '../util/polyline';
import { quote, type RateQuote } from './tariff';
import type { ChargePoint, Facility, TollNode, TollOptions } from './types';
import { matchLanes } from './lane';
import { indexAt, matchZones, traceZone } from './zone';

export type ChargeKind = 'ticket' | 'point' | 'zone' | 'unidentified' | 'no-charge';

export interface Charge {
  kind: ChargeKind;
  facility: Facility | null;
  entry?: TollNode;
  exit?: TollNode;
  point?: ChargePoint;
  /** "eastbound", "northbound", … from the entry → exit (or charge point) direction */
  direction: string;
  /** along-route distances (m) of the charged stretch */
  from: number;
  to: number;
  quote: RateQuote | null;
  names: string[];
  note?: string;
}

export interface RouteTolls {
  charges: Charge[];
  /** sum of verified amounts (dollars); for dynamically priced charges their published minimum */
  known: number;
  /** like `known`, with the published maximum of dynamically priced charges */
  knownMax: number;
  /** charges priced as a published min–max range (dynamic pricing) */
  ranged: number;
  /** facilities on the route a 5-axle truck may not use */
  prohibited: string[];
  /** every charge is priced (no unidentified, pending, expired or unavailable charge) */
  complete: boolean;
  /** charges with no verified amount */
  unpriced: number;
  /** priced charges whose amount is an estimate (status 'estimated'); absent = none */
  estimated?: number;
}

export interface MatchInput {
  coords: LngLat[];
  runs: TollRun[];
  facilities: Facility[];
  options: TollOptions;
  /** route duration (s) — entry times are estimated by distance share */
  duration: number;
}

const COMPASS = ['northbound', 'eastbound', 'southbound', 'westbound'];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 90) % 4]!;
const angleDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const normExit = (s: string) => s.replace(/^0+(?=\d)/, '').toUpperCase();

interface Hit {
  node: TollNode;
  along: number;
  dist: number;
}

/** Nodes of a facility that a stretch of route passes within tolerance, with their along-route positions. */
function nodeHits(f: Facility, coords: LngLat[], cum: Float64Array, lo: number, hi: number): Hit[] {
  const hits: Hit[] = [];
  for (const node of f.nodes ?? []) {
    let best: Hit | null = null;
    for (const at of node.at) {
      const n = nearestPointOnPolyline(coords, at, lo, hi);
      if (n.offset > TOLL_NODE_TOL_M) continue;
      const along = cum[n.index]! + n.t * (cum[n.index + 1]! - cum[n.index]!);
      if (!best || n.offset < best.dist) best = { node, along, dist: n.offset };
    }
    if (best) hits.push(best);
  }
  return hits.sort((a, b) => a.along - b.along);
}

const minDist = (n: TollNode, p: LngLat) => Math.min(...n.at.map((a) => haversine(a, p)));

interface Visit {
  f: Facility;
  entry: Hit;
  exit: Hit;
  names: string[];
  /** along-route bounds of the flagged stretch this visit came from */
  runFrom: number;
  runTo: number;
}

/**
 * Match the router's toll-flagged stretches to known facilities and price them.
 * - A ticket facility is charged from the interchange where the route gets on to the one where it gets off;
 *   interchanges merely passed are ignored, and a ticket split over several flagged stretches is counted once.
 * - A charge point (bridge, tunnel, gantry) is charged only when the route crosses it in the charged direction,
 *   so passing under it, using a parallel road or stopping short of it costs nothing.
 * - Flagged stretches that match nothing stay "unidentified": never priced as $0.
 */
export function matchTolls(input: MatchInput): RouteTolls {
  const { coords, runs, options } = input;
  // out-of-scope facilities (outside the 48 states) are never shown
  const facilities = input.facilities.filter((f) => f.status !== 'out-of-scope');
  const cum = cumulativeDistances(coords);
  const total = cum[cum.length - 1] || 1;
  const visits: Visit[] = [];
  const loose: Loose[] = [];
  const released: Charge[] = [];
  const tails: Array<{ l: Loose; v: Visit; at: 'entry' | 'exit' }> = [];

  for (const run of runs) {
    const lo = Math.max(0, run.from);
    const hi = Math.min(coords.length - 1, run.to);
    if (hi <= lo) continue;
    const a = cum[lo]!;
    const b = cum[hi]!;
    const mine: Visit[] = [];
    const startPt = coords[lo]!;
    const endPt = coords[hi]!;
    for (const f of facilities) {
      if (f.kind !== 'ticket') continue;
      const hits = nodeHits(f, coords, cum, lo, hi);
      if (!hits.length) continue;
      // a lone interchange near a differently named toll road (e.g. a tunnel approach) is not a use of this facility
      const named = run.names.some((n) => f.roads.some((r) => n.toLowerCase().includes(r.toLowerCase())));
      if (new Set(hits.map((h) => h.node.id)).size < 2 && !named) continue;
      const closest = (pt: LngLat) =>
        hits.reduce((best, h) => (minDist(h.node, pt) < minDist(best.node, pt) ? h : best));
      const entry = closest(startPt);
      const signedAt = (ex: string) => hits.find((h) => normExit(h.node.id) === normExit(ex) && h.along >= entry.along);
      // the exit signed where the run ends, else one taken inside the run (a flagged ramp maneuver)
      const signed = (run.exit ? signedAt(run.exit) : undefined) ?? (run.ramps ?? []).map((r) => signedAt(r.exit)).find(Boolean);
      const exit = signed ?? closest(endPt);
      // entry = exit on a differently named road: the run only passes near the end of this facility (e.g. where two
      // Oklahoma turnpikes meet I-44 in Tulsa), it does not travel on it
      if (entry.node.id === exit.node.id && !named) continue;
      mine.push({ f, entry, exit, names: run.names, runFrom: a, runTo: b });
    }
    visits.push(...mine);
    // flagged stretches no facility explains (short ramps next to a matched ticket belong to it)
    const covered = mine.map((v) => [Math.min(v.entry.along, v.exit.along), Math.max(v.entry.along, v.exit.along)] as const);
    covered.sort((x, y) => x[0] - y[0]);
    const piece = (from: number, to: number) => {
      const touches = covered.some(([s0, e0]) => Math.abs(from - e0) <= TOLL_NODE_TOL_M || Math.abs(to - s0) <= TOLL_NODE_TOL_M);
      if (to - from > TOLL_UNCOVERED_MIN_M && !(touches && to - from <= TOLL_RAMP_MAX_M)) loose.push({ from, to, names: run.names });
    };
    let cursor = a;
    for (const [s0, e0] of covered) {
      if (s0 - TOLL_NODE_TOL_M > cursor) piece(cursor, s0 - TOLL_NODE_TOL_M);
      cursor = Math.max(cursor, e0 + TOLL_NODE_TOL_M);
    }
    if (b > cursor) piece(cursor, b);
    releaseRamps(run, mine, coords, cum, loose, released);
    tails.push(...exitTails(mine, a, b, loose));
  }

  // one ticket per continuous use of a facility, even when the router splits it
  visits.sort((x, y) => x.entry.along - y.entry.along);
  const merged: Visit[] = [];
  for (const v of visits) {
    const prev = merged[merged.length - 1];
    if (prev && prev.f.id === v.f.id && v.runFrom - prev.runTo < TOLL_MERGE_GAP_M) {
      prev.exit = v.exit;
      prev.runTo = v.runTo;
      prev.names = [...new Set([...prev.names, ...v.names])];
    } else merged.push({ ...v });
  }

  const timeAt = (along: number) => options.departure + (input.duration * 1000 * along) / total;
  const charges: Charge[] = merged.map((v) => {
    const one = v.entry.node.id === v.exit.node.id;
    return {
      kind: 'ticket',
      facility: v.f,
      entry: v.entry.node,
      exit: v.exit.node,
      direction: compass(bearing(v.entry.node.at[0]!, v.exit.node.at[0]!)),
      from: v.entry.along,
      to: v.exit.along,
      quote: one ? null : quote(v.f, v.entry.node.id, v.exit.node.id, options, timeAt(v.entry.along)),
      names: v.names,
      note: one ? 'Only one interchange identified on this facility — rate unavailable' : undefined,
    };
  });

  // charge points: crossed in the charged direction?
  const crossesPoint = (p: ChargePoint): boolean => {
    const n = nearestPointOnPolyline(coords, p.at);
    const dir = bearing(coords[n.index]!, coords[Math.min(n.index + 1, coords.length - 1)]!);
    return n.offset <= (p.radiusM ?? TOLL_POINT_TOL_M) && angleDiff(dir, p.bearing) <= TOLL_POINT_BEARING_DEG;
  };
  // area charges first: flagged streets inside the zone are explained by it, not by a nearby bridge or tunnel
  matchZones(facilities, coords, cum, options, timeAt, crossesPoint, loose, charges);
  // two passes: every crossing claims its flagged approach before an uncrossed point nearby can call it "No charge"
  // (a Tobin Bridge trip passes 2 km from the Sumner/Callahan tunnels)
  const pointFacilities = facilities.filter((f) => f.kind === 'point');
  const crossedBy = new Map(pointFacilities.map((f) => [f, (f.points ?? []).filter(crossesPoint)]));
  for (const f of pointFacilities) {
    for (const p of crossedBy.get(f)!) {
      const n = nearestPointOnPolyline(coords, p.at);
      const along = cum[n.index]! + n.t * (cum[n.index + 1]! - cum[n.index]!);
      charges.push({
        kind: 'point',
        facility: f,
        point: p,
        direction: compass(p.bearing),
        from: along,
        to: along,
        quote: quote(f, p.id, '*', options, timeAt(along)),
        names: [f.name],
      });
      // the approach stretch the router flagged is part of this charge, not an extra one
      for (let i = loose.length - 1; i >= 0; i--) {
        if (loose[i]!.from - TOLL_AREA_TOL_M <= along && along <= loose[i]!.to + TOLL_AREA_TOL_M) loose.splice(i, 1);
      }
    }
  }
  for (const f of pointFacilities) {
    // a facility charged in both directions has one point per carriageway: the one the route does not cross is not a "no charge"
    if (crossedBy.get(f)!.length) continue;
    for (const p of f.points ?? []) {
      // a flagged approach that stops short of (or passes beside) the collection point is not charged
      for (let i = loose.length - 1; i >= 0; i--) {
        const l = loose[i]!;
        const i0 = indexAt(cum, l.from);
        const i1 = indexAt(cum, l.to);
        const nearEnd = Math.min(haversine(coords[i1]!, p.at), haversine(coords[i0]!, p.at)) <= TOLL_AREA_TOL_M;
        // or it drives past the point the other way (a one-way toll's free direction, flagged over a long stretch)
        // (heading against the charged direction: a road passing under the point does not count)
        const near = i1 > i0 ? nearestPointOnPolyline(coords, p.at, i0, i1) : null;
        const passes =
          near !== null &&
          near.offset <= (p.radiusM ?? TOLL_POINT_TOL_M) &&
          angleDiff(bearing(coords[near.index]!, coords[Math.min(near.index + 1, coords.length - 1)]!), p.bearing) >= 180 - TOLL_POINT_BEARING_DEG;
        if (nearEnd || passes) {
          charges.push({
            kind: 'no-charge',
            facility: f,
            point: p,
            direction: compass(p.bearing),
            from: l.from,
            to: l.to,
            quote: null,
            names: l.names,
            note: `Toll is collected at ${p.name}, which this route does not cross`,
          });
          loose.splice(i, 1);
        }
      }
    }
  }

  // a roadway flagged only for a lane trucks may not use (an express lane on the same OSM way)
  matchLanes(facilities, coords, cum, loose, charges);

  // exit tails still unexplained once charge points and zones have claimed theirs
  for (const { l, v, at } of tails) {
    const i = loose.indexOf(l);
    if (i < 0) continue;
    loose.splice(i, 1);
    released.push({
      kind: 'no-charge',
      facility: null,
      direction: compass(bearing(coords[indexAt(cum, l.from)]!, coords[indexAt(cum, l.to)]!)),
      from: l.from,
      to: l.to,
      quote: null,
      names: l.names,
      note:
        at === 'exit'
          ? `The router marks this stretch as tolled because it starts at exit ${v.exit.node.id}, where the route leaves the ${v.f.name}; no toll facility on record is crossed`
          : `The router marks this stretch as tolled because it ends at ${v.entry.node.id}, where the route gets on the ${v.f.name}; no toll facility on record is crossed`,
    });
  }
  charges.push(...released);
  for (const l of loose) {
    charges.push({
      kind: 'unidentified',
      facility: null,
      direction: compass(bearing(coords[indexAt(cum, l.from)]!, coords[indexAt(cum, l.to)]!)),
      from: l.from,
      to: l.to,
      quote: null,
      names: l.names,
      note: 'The router marks this stretch as tolled, but it matches no facility on record — rate unavailable',
    });
  }
  charges.sort((x, y) => x.from - y.from);
  const priced = charges.filter((c) => c.kind !== 'no-charge');
  const known = priced.reduce((s, c) => s + (c.quote?.amount ?? 0), 0);
  const knownMax = priced.reduce((s, c) => s + (c.quote?.max ?? c.quote?.amount ?? 0), 0);
  const ranged = priced.filter((c) => c.quote?.max != null).length;
  const unpriced = priced.filter((c) => c.quote?.amount == null).length;
  const prohibited = [...new Set(priced.filter((c) => c.quote?.status === 'prohibited').map((c) => c.facility!.name))];
  const estimated = priced.filter((c) => c.quote?.status === 'estimated').length;
  return { charges, known, knownMax, ranged, prohibited, complete: unpriced === 0, unpriced, estimated };
}

export interface Loose {
  from: number;
  to: number;
  names: string[];
}

/**
 * A flagged maneuver that starts by taking a signed exit where the route leaves a matched ticket road is flagged
 * because of its ramp: beyond the ramp (TOLL_RAMP_MAX_M) it is listed as "No charge" instead of unidentified.
 */
function releaseRamps(run: TollRun, mine: Visit[], coords: LngLat[], cum: Float64Array, loose: Loose[], out: Charge[]): void {
  for (const r of run.ramps ?? []) {
    const v = mine.find((x) => normExit(x.exit.node.id) === normExit(r.exit) && x.exit.node.id !== x.entry.node.id);
    if (!v) continue;
    const from = cum[Math.max(0, r.from)]! + TOLL_RAMP_MAX_M;
    const to = cum[Math.min(cum.length - 1, r.to)]!;
    if (to <= from) continue;
    for (let i = loose.length - 1; i >= 0; i--) {
      const l = loose[i]!;
      const s = Math.max(l.from, from);
      const e = Math.min(l.to, to);
      if (e <= s) continue;
      const keep = [
        { ...l, to: s },
        { ...l, from: e },
      ].filter((p) => p.to - p.from > TOLL_UNCOVERED_MIN_M);
      loose.splice(i, 1, ...keep);
      out.push({
        kind: 'no-charge',
        facility: null,
        direction: compass(bearing(coords[indexAt(cum, s)]!, coords[indexAt(cum, e)]!)),
        from: s,
        to: e,
        quote: null,
        names: l.names,
        note: `The router marks this stretch as tolled because it starts on the exit ${v.exit.node.id} ramp, where the route leaves the ${v.f.name}; no toll facility on record is crossed`,
      });
    }
  }
}

/**
 * The router flags a whole maneuver when any edge of it is tolled, so the maneuver that leaves a ticket road through
 * its exit plaza arrives flagged to its end (I-78 west of NJ Turnpike 14, I-376 after PA Turnpike 57, Kellogg Avenue
 * after Kansas Turnpike 50), and the one that gets on through an entry plaza from its start (I-70 through Kansas City
 * to the Kansas Turnpike's Eastern Terminal). A flagged stretch that starts where the route leaves a matched ticket
 * road and ends where the router's flags end (or starts where they start and ends where the route gets on), no
 * longer than TOLL_EXIT_TAIL_MAX_M, is listed as "No charge". Charge points and
 * other ticket roads on it are matched on their own (a ticket road there would have covered it; a crossed charge point
 * or zone claims the stretch first). Released after charge points and zones are matched.
 */
function exitTails(mine: Visit[], runStart: number, runEnd: number, loose: Loose[]): Array<{ l: Loose; v: Visit; at: 'entry' | 'exit' }> {
  const out: Array<{ l: Loose; v: Visit; at: 'entry' | 'exit' }> = [];
  const used = mine.filter((x) => x.exit.node.id !== x.entry.node.id && x.exit.along > x.entry.along);
  const tail = loose.find((x) => x.to === runEnd && x.to - x.from <= TOLL_EXIT_TAIL_MAX_M);
  const ve = tail && used.find((x) => Math.abs(tail.from - x.exit.along - TOLL_NODE_TOL_M) < 1);
  if (tail && ve) out.push({ l: tail, v: ve, at: 'exit' });
  const head = loose.find((x) => x.from === runStart && x.to - x.from <= TOLL_EXIT_TAIL_MAX_M);
  const vs = head && used.find((x) => Math.abs(x.entry.along - TOLL_NODE_TOL_M - head.to) < 1);
  if (head && vs && head !== tail) out.push({ l: head, v: vs, at: 'entry' });
  return out;
}

/**
 * A route the router calls toll-free is checked against the loaded tariffs: it is "verified" free only if it
 * does not run along a known ticket facility (≥ 3 of its interchanges within tolerance) or cross a charge point.
 */
export function checkTollFree(coords: LngLat[], facilities: Facility[]): { free: boolean; suspect: string[] } {
  const suspect: string[] = [];
  for (const f of facilities) {
    if (f.status === 'out-of-scope' || f.kind === 'lane') continue;
    if (f.kind === 'zone') {
      const cum = cumulativeDistances(coords);
      if (f.zone && traceZone(coords, cum, f.zone.polygons).visits.length) suspect.push(f.name);
    } else if (f.kind === 'ticket') {
      let n = 0;
      for (const node of f.nodes ?? []) {
        if (node.at.some((at) => nearestPointOnPolyline(coords, at).offset <= TOLL_POINT_TOL_M)) n++;
      }
      if (n >= 3) suspect.push(f.name);
    } else {
      for (const p of f.points ?? []) {
        const near = nearestPointOnPolyline(coords, p.at);
        const dir = bearing(coords[near.index]!, coords[Math.min(near.index + 1, coords.length - 1)]!);
        if (near.offset <= (p.radiusM ?? TOLL_POINT_TOL_M) && angleDiff(dir, p.bearing) <= TOLL_POINT_BEARING_DEG) suspect.push(f.name);
      }
    }
  }
  return { free: suspect.length === 0, suspect };
}
