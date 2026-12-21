// A statement line whose load number is nowhere in the app is tied to the app's load when there is no doubt which one it
// is: the same pay (within 1%), a load number no statement lists, counted in the statement's pay week or a week next to
// it, and the only such load for the only such line. The line then carries the app's load number (the printed one is kept
// in `printedLoadNo`), so everything that goes by load number (the trip's gross, the week's total, the statement check)
// sees one load, not the statement's and the app's both. The bot does the same with more to go on (cities, states); this
// covers a bot that has not tied them yet (owner, 2026-12-21: one load counted twice in a settled week's total). Pure.
import type { Load } from '../loads/api';
import { weekOf } from '../work/weekOf';
import { mondayOf } from '../loads/weeks';
import type { Settlement, SettlementLoad } from './settlement';

const DAY = 86_400_000;
const norm = (s: string | null | undefined): string => (s ?? '').trim().toUpperCase();
const shift = (monday: string, days: number): string => new Date(Date.parse(`${monday}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const samePay = (l: Load, line: SettlementLoad): boolean =>
  typeof l.rate === 'number' && line.grossUsd > 0 && Math.abs(l.rate - line.grossUsd) <= 0.01 * line.grossUsd;

/** One pass: each statement's open lines against the free loads counted in one of `weeksOf(monday)`. */
function pass(settlements: Settlement[], loads: readonly Load[], listed: ReadonlySet<string>, taken: Set<string>, weeksOf: (monday: string) => string[]): Settlement[] {
  const appNos = new Set(loads.map((l) => norm(l.loadNo)).filter(Boolean));
  return settlements.map((s) => {
    const weeks = new Set(weeksOf(mondayOf(s.periodStart)));
    // the app's loads that could be this statement's: a number no statement lists, counted in one of those weeks
    const free = loads.filter((l) => {
      if (!norm(l.loadNo) || listed.has(norm(l.loadNo)) || taken.has(l.id)) return false;
      const k = weekOf({ ...l, settledWeek: undefined })?.key;
      return k !== undefined && weeks.has(k);
    });
    const open = s.loads.filter((line) => !appNos.has(norm(line.loadNo)));
    const lines = s.loads.map((line) => {
      if (!open.includes(line)) return line;
      const c = free.filter((l) => samePay(l, line));
      if (c.length !== 1) return line;
      const load = c[0]!;
      if (open.some((o) => o !== line && samePay(load, o))) return line; // two lines with that pay: not sure which
      taken.add(load.id);
      return { ...line, loadNo: load.loadNo!, printedLoadNo: line.printedLoadNo ?? line.loadNo };
    });
    return { ...s, loads: lines };
  });
}

/** `settlements` newest first; `loads` as the bot gave them. Returns the settlements with the sure links applied: a load
 *  counted in the statement's own pay week first, then one in the week before or after. */
export function linkStatementLoads(settlements: readonly Settlement[], loads: readonly Load[]): Settlement[] {
  const listed = new Set(settlements.flatMap((s) => s.loads.map((l) => norm(l.loadNo))));
  const taken = new Set<string>();
  const own = pass([...settlements], loads, listed, taken, (m) => [m]);
  return pass(own, loads, listed, taken, (m) => [shift(m, -7), shift(m, 7)]);
}
