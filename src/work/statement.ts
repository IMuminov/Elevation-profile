// The statement line that lists a load (by its load number), newest statement first. Pure.
import type { Settlement, SettlementLoad } from '../money/settlement';

const norm = (s: string | null | undefined): string => (s ?? '').trim().toUpperCase();

export interface StatementLine { settlement: Settlement; line: SettlementLoad }

/** `settlements` newest first (as the bot returns them); null when no statement lists `loadNo`. */
export function statementLine(settlements: readonly Settlement[], loadNo: string | null | undefined): StatementLine | null {
  const no = norm(loadNo);
  if (!no) return null;
  for (const settlement of settlements) {
    const line = settlement.loads.find((l) => norm(l.loadNo) === no);
    if (line) return { settlement, line };
  }
  return null;
}
