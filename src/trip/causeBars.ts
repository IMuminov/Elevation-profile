// Design G6 (pure): the causes of one "Where the fuel went" waterfall as diverging rows around zero. The baseline is
// not a cause (it is what the miles cost on a flat road), so it is left out; each cause is what it added (+) or saved (−)
// against it. Gallons are rounded together with the cause table's, so the bars and the table print the same figures.
import type { DivergingRow } from '../chart/divergingBars';
import { fmtDelta, fmtDeltaUsd, PART_TEXT, roundTogether } from './modelText';
import { PART_KEYS, type Waterfall } from './modelTotals';

export function causeRows(w: Pick<Waterfall, 'parts' | 'price'>): DivergingRow[] {
  const gal = roundTogether(PART_KEYS.map((k) => w.parts[k]), 0.1);
  const usd = w.price ? roundTogether(PART_KEYS.map((k) => w.parts[k] * w.price!.perGal), 0.01) : null;
  return PART_KEYS.flatMap((k, i) => (k === 'baseline' ? [] : [{
    id: k,
    name: PART_TEXT[k].label,
    value: gal[i]!,
    end: `${fmtDelta(gal[i]!)} gal`,
    sub: usd ? fmtDeltaUsd(usd[i]!) : undefined,
  }]));
}
