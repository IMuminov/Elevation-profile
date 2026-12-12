// The cause table of one "Where the fuel went" waterfall (DOM from the pure Waterfall). The screen around it is
// fuelWentScreen.ts; the sentences that used to sit above the table are `waterfallNotes` / `MODEL_NOTE` (info sheet).
import { TRIP } from '../config';
import { h } from '../ui/dom';
import { fmtDelta, fmtDeltaUsd, fmtGal, fmtUsd, PART_TEXT, roundTogether } from './modelText';
import { PART_KEYS, type Waterfall } from './modelTotals';
import { divergingBars } from '../chart/divergingBars';
import { causeRows } from './causeBars';

export type ModelState = 'loading' | 'failed' | 'ready';
const tag = (kind: 'measured' | 'estimated') => h('b', { class: `tr-tag tr-${kind}` }, kind === 'measured' ? 'Measured' : 'Estimated');

export const MODEL_NOTE = `Modelled from your recorded speed, the elevation map along the track and the weather, with the truck model's priors until the calibration has enough good fill-up intervals. Every modelled figure is Estimated; measured ones come from your fill-up log. "Baseline" is what the same miles would cost on a flat road, in still air, at ${TRIP.model.targetGpsMph} mph at most, steady in town and with the engine off at stops.`;

/** One waterfall as a table: baseline, each cause's gallons (and dollars), the modelled total. The picture of the same
 *  figures is the diverging chart above it (`causeChart`); this is its text view. */
export function causeTable(w: Waterfall): HTMLElement {
  const gal = roundTogether(PART_KEYS.map((k) => w.parts[k]), 0.1);
  const total = Math.round(gal.reduce((t, g) => t + g, 0) * 10) / 10;
  const usd = w.price ? roundTogether(PART_KEYS.map((k) => w.parts[k] * w.price!.perGal), 0.01) : null;
  const rows = PART_KEYS.map((k, i) => {
    return h('tr', null,
      h('th', { scope: 'row' }, h('span', { class: 'tr-wf-name' }, PART_TEXT[k].label)),
      h('td', { 'data-label': 'Gallons' }, k === 'baseline' ? fmtGal(gal[i]!) : fmtDelta(gal[i]!)),
      usd ? h('td', { 'data-label': 'Dollars' }, k === 'baseline' ? fmtUsd(usd[i]!) : fmtDeltaUsd(usd[i]!)) : null);
  });
  const totalUsd = usd ? Math.round(usd.reduce((t, d) => t + d, 0) * 100) / 100 : null;
  return h('table', { class: 'tr-wf-table' },
    h('caption', { class: 'tr-meta' }, 'Modelled fuel by cause, adding up to the modelled total'),
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Cause'), h('th', { scope: 'col' }, 'Gallons'), usd ? h('th', { scope: 'col' }, 'Dollars') : null)),
    h('tbody', null, rows),
    h('tfoot', null, h('tr', null,
      h('th', { scope: 'row' }, 'Modelled total ', tag('estimated')),
      h('td', { 'data-label': 'Gallons' }, h('b', null, fmtGal(total))),
      totalUsd !== null ? h('td', { 'data-label': 'Dollars' }, h('b', null, fmtUsd(totalUsd))) : null)));
}


/** Design G6: what each cause cost or saved against the baseline, as bars around zero. */
export function causeChart(w: Waterfall): HTMLElement {
  return divergingBars({
    title: 'What cost or saved fuel',
    rows: causeRows(w),
    sides: ['Saved', 'Extra'],
    speak: (g) => `${fmtGal(g)} gallons`,
    empty: 'No causes to show.',
    note: `Against the baseline of ${fmtGal(w.parts.baseline)} gal: the same miles on a flat road, in still air, at your target speed.`,
  });
}
