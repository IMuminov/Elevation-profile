// The cause table of one "Where the fuel went" waterfall (DOM from the pure Waterfall). The screen around it is
// fuelWentScreen.ts; the sentences that used to sit above the table are `waterfallNotes` / `MODEL_NOTE` (info sheet).
import { TRIP } from '../config';
import { h } from '../ui/dom';
import { fmtDelta, fmtDeltaUsd, fmtGal, fmtUsd, PART_TEXT, roundTogether } from './modelText';
import { PART_KEYS, type Waterfall } from './modelTotals';

export type ModelState = 'loading' | 'failed' | 'ready';
const tag = (kind: 'measured' | 'estimated') => h('b', { class: `tr-tag tr-${kind}` }, kind === 'measured' ? 'Measured' : 'Estimated');

export const MODEL_NOTE = `Modelled from your recorded speed, the elevation map along the track and the weather, with the truck model's priors until the calibration has enough good fill-up intervals. Every modelled figure is Estimated; measured ones come from your fill-up log. "Baseline" is what the same miles would cost on a flat road, in still air, at ${TRIP.model.targetGpsMph} mph at most, steady in town and with the engine off at stops.`;

/** One waterfall as rows: each part is a bar that starts where the one before ended (a negative part steps back). */
export function causeTable(w: Waterfall): HTMLElement {
  const gal = roundTogether(PART_KEYS.map((k) => w.parts[k]), 0.1);
  const total = Math.round(gal.reduce((t, g) => t + g, 0) * 10) / 10;
  const usd = w.price ? roundTogether(PART_KEYS.map((k) => w.parts[k] * w.price!.perGal), 0.01) : null;
  let acc = 0;
  const reach = PART_KEYS.map((k) => { acc += w.parts[k]; return acc; });
  const span = Math.max(1e-9, ...reach, w.parts.total);
  const rows = PART_KEYS.map((k, i) => {
    const from = i === 0 ? 0 : reach[i - 1]!, to = reach[i]!;
    const left = (Math.min(from, to) / span) * 100, width = (Math.abs(to - from) / span) * 100;
    const bar = h('span', { class: `tr-wf-bar ${w.parts[k] < 0 ? 'tr-wf-neg' : 'tr-wf-pos'}${k === 'baseline' ? ' tr-wf-base' : ''}`, style: { left: `${left.toFixed(2)}%`, width: `${Math.max(width, 0.6).toFixed(2)}%` } });
    bar.setAttribute('aria-hidden', 'true');
    const track = h('span', { class: 'tr-wf-track' }, bar);
    track.setAttribute('aria-hidden', 'true');
    return h('tr', null,
      h('th', { scope: 'row' }, h('span', { class: 'tr-wf-name' }, PART_TEXT[k].label), track),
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

