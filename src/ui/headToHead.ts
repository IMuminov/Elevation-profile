// Compare routes, head to head: the best route for the owner (src/routing/decide.ts) against one other, row by row in
// the owner's order (weather, time, tolls + fuel, distance, climb), with one sentence saying which to take and what it
// costs. Tapping a route's name shows it on the map; with three or more routes, "Compare with" picks the other one.
import { compareFactors, FACTORS, pickRival, rankRoutes, type RouteFacts } from '../routing/decide';
import { cellText, diffText, FACTOR_LABEL, verdict } from '../routing/verdict';
import type { CandidateRow, Ranking } from '../tolls/rank';
import { routeTitle } from '../tolls/compareView';
import { formatDistance, type Units } from '../util/units';
import { placeName } from '../weather/hazardSummary';
import { arriveText, dayClock } from '../weather/routesCompare';
import type { WeatherCompareState } from '../weather/compareService';
import { h } from './dom';

/** When the trip starts (ms), and now. */
export interface TripStart { leaveTs: number; now: number }

/** What the comparison knows of each route. */
export function routeFacts(rk: Ranking, wx: WeatherCompareState | null, climb: (i: number) => number | null, start: TripStart, units: Units = 'imperial', driving = false): RouteFacts[] {
  // two routes on the same main roads are told apart by their length
  const titles = rk.rows.map(routeTitle);
  const named = titles.map((t, i) => (titles.indexOf(t) !== titles.lastIndexOf(t) ? `${t} · ${formatDistance(rk.rows[i]!.route.distance, units)}` : t));
  return rk.rows.map((r: CandidateRow, i): RouteFacts => {
    const w = wx?.routes[r.index]?.summary;
    const worst = w?.worst ?? null;
    const tripS = r.route.duration;
    const known = r.tollKind !== 'unknown' && r.trip !== null;
    return {
      index: r.index,
      title: named[i]!,
      weather: w && w.covered > 0
        ? { score: w.score, covered: w.covered, worst: worst?.title ?? null, where: worst ? placeName(worst.row) : null, when: worst ? dayClock(worst.row.cp.arriveTs, worst.row.timezone) : null }
        : null,
      cost: known ? r.trip : null,
      tolls: known ? r.tolls : null,
      fuel: r.fuel,
      seconds: r.route.duration,
      tripS,
      // while driving, the leave time on the card is over: the drive's own arrival is on the bar, not this one
      arrive: tripS > 0 && !driving ? arriveText(start.leaveTs + tripS * 1000, start.now, wx?.routes[r.index]?.rows.at(-1)?.timezone ?? null) : null,
      meters: r.route.distance,
      climbM: climb(r.index),
      banned: r.prohibited.join(', ') || null,
      partTolls: r.tollKind === 'partial' || (r.tollKind === 'prohibited' && r.trip === null) ? { usd: r.tolls, unpriced: r.unpriced } : null,
    };
  });
}

export interface HeadToHeadInput {
  facts: RouteFacts[];
  selected: number;
  /** The route the user chose to compare with (null: the selected one, or the runner-up). */
  wanted: number | null;
  units: Units;
  weatherLoading: boolean;
  /** Show a route on the map. */
  select(index: number): void;
  /** Compare with this route (and show it on the map). */
  compareWith(index: number): void;
}

/** The comparison, or null with fewer than two routes. Also returns which two are shown, and the selected route's name. */
export function headToHead(input: HeadToHeadInput): { el: HTMLElement; best: number; rival: number; name: string | null } | null {
  const { facts, units } = input;
  if (facts.length < 2) return null;
  const order = rankRoutes(facts);
  const rivalIdx = pickRival(order, input.selected, input.wanted);
  const a = facts.find((f) => f.index === order[0]);
  const b = facts.find((f) => f.index === rivalIdx);
  if (!a || !b) return null;
  const side = (r: RouteFacts, tag: string) =>
    h('button', { type: 'button', class: 'hh-side', 'data-index': String(r.index), 'aria-pressed': String(r.index === input.selected), onclick: () => input.select(r.index) },
      h('span', { class: 'hh-tag' }, r.banned ? 'Not for trucks' : tag),
      h('span', { class: 'hh-name' }, r.title),
      h('span', { class: 'hh-on' }, r.index === input.selected ? 'On the map' : 'Show on map'));
  const v = verdict(a, b, units);
  const rows = compareFactors(a, b);
  const cell = (r: RouteFacts, s: 'a' | 'b', i: number) => {
    const c = rows[i]!;
    const t = cellText(r, c.factor, units, input.weatherLoading);
    const tone = c.better === null ? undefined : c.better === s ? 'ok' : 'bad';
    const d = diffText(c, s, units);
    return h('div', { class: 'hh-cell', role: 'cell', 'data-tone': tone },
      h('span', { class: 'hh-main' }, t.main, c.better === s ? ' ✓' : ''),
      d ? h('span', { class: 'hh-diff' }, d) : null,
      t.sub ? h('span', { class: 'hh-sub' }, t.sub) : null);
  };
  const others = order.slice(1);
  const pick = others.length > 1
    ? h('div', { class: 'hh-pick', role: 'group', 'aria-label': 'Compare with' },
      h('span', { class: 'hh-pick-l' }, 'Compare with'),
      ...others.map((i) => {
        const f = facts.find((x) => x.index === i)!;
        return h('button', { type: 'button', class: 'hh-chip', 'data-index': String(i), 'aria-pressed': String(i === b.index), onclick: () => input.compareWith(i) }, f.title);
      }))
    : null;
  const el = h('div', { class: 'hh' },
    h('div', { class: 'hh-vs' }, side(a, 'Best for you'), h('span', { class: 'hh-vs-word', 'aria-hidden': 'true' }, 'vs'), side(b, `#${order.indexOf(b.index) + 1} of ${order.length}`)),
    h('div', { class: 'hh-verdict', 'data-tie': String(v.take === null) },
      h('strong', null, v.lead), v.cost ? h('span', null, ` ${v.cost}`) : null, v.plus ? h('span', null, ` ${v.plus}`) : null),
    h('div', { class: 'hh-table', role: 'table', 'aria-label': `${a.title} against ${b.title}` },
      ...FACTORS.map((f, i) => h('div', { class: 'hh-row', role: 'row', 'data-factor': f },
        h('span', { class: 'hh-k', role: 'rowheader' }, FACTOR_LABEL[f]),
        cell(a, 'a', i), cell(b, 'b', i)))),
    pick,
    h('p', { class: 'hh-note' }, 'Checked in this order: weather, time to get there, tolls + fuel, distance. Climb only settles a tie. Small differences don’t count.'));
  return { el, best: a.index, rival: b.index, name: facts.find((f) => f.index === input.selected)?.title ?? null };
}
