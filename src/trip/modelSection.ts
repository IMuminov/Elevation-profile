// The "Where the fuel went" waterfall in the Trips view (DOM from the pure Waterfall). Every modelled figure is tagged
// Estimated; the measured ones say where they come from (the fill-up log and the odometer).
import { TRIP } from '../config';
import { h } from '../ui/dom';
import { M_PER_MI } from '../util/units';
import { fmtDayClock, fmtMiles } from './tripFormat';
import { fmtDelta, fmtDeltaUsd, fmtGal, fmtUsd, PART_TEXT, roundTogether } from './modelText';
import { isFarApart, PART_KEYS, type Waterfall } from './modelTotals';

export type ModelState = 'loading' | 'failed' | 'ready';
const tag = (kind: 'measured' | 'estimated') => h('b', { class: `tr-tag tr-${kind}` }, kind === 'measured' ? 'Measured' : 'Estimated');

/** One waterfall as rows: each part is a bar that starts where the one before ended (a negative part steps back). */
function table(w: Waterfall): HTMLElement {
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

function card(w: Waterfall, tz: string | null, calibrated: boolean): HTMLElement {
  const mi = w.distanceM / M_PER_MI;
  const total = w.parts.total;
  const head = h('h3', { class: 'tr-date' }, w.title, h('span', { class: 'tr-meta' }, ` · ${fmtDayClock(w.fromTs, tz)} → ${fmtDayClock(w.toTs, tz)} · ${fmtMiles(w.distanceM)} driven`));
  const kids: Array<HTMLElement | null> = [head];
  if (w.measured) {
    const m = w.measured;
    kids.push(h('p', { class: 'tr-wf-measured' }, tag('measured'), ' ',
      h('b', null, m.mpg === null ? '—' : `${m.mpg.toFixed(2)} mpg`),
      ` · ${fmtGal(m.gallons)} gal burned`, m.miles === null ? '' : ` over ${Math.round(m.miles).toLocaleString('en-US')} ${m.source === 'odometer' ? 'odometer (ground)' : 'GPS'} miles`,
      h('span', { class: 'tr-meta' }, ' · from your fill-up log: the later fill-up\'s gallons, every fill-up is full')));
  }
  kids.push(h('p', { class: 'tr-wf-modelled' }, tag('estimated'), ' ',
    h('b', null, mi > 0 && total > 0 ? `${(mi / total).toFixed(2)} mpg` : '—'), ` modelled · ${fmtGal(total)} gal`,
    w.price ? h('span', { class: 'tr-meta' }, ` · ${fmtUsd(total * w.price.perGal)} at ${fmtUsd(w.price.perGal)}/gal (${w.price.label})`) : h('span', { class: 'tr-meta' }, ' · add a fill-up price to see dollars')));
  if (w.vsMeasured !== null && w.measured) {
    const pct = Math.round(Math.abs(w.vsMeasured) * 100);
    kids.push(h('p', { class: `tr-wf-gap${isFarApart(w) ? ' tr-flag' : ''}` },
      isFarApart(w) ? '⚑ ' : '', `Model vs measured: the model (${calibrated ? 'calibrated' : 'priors'}) is ${pct} % ${w.vsMeasured < 0 ? 'under' : 'over'} the fill-up gallons.`,
      w.calib ? '' : calibrated ? '' : ' The model is not calibrated yet (priors only), so this is its honest accuracy.'));
  }
  if (w.calib) {
    const c = w.calib, p = (e: number): string => `${e > 0 ? '+' : e < 0 ? '−' : ''}${Math.abs(Math.round(e * 100))} %`;
    kids.push(h('p', { class: 'tr-wf-calib' }, tag('estimated'), ' ',
      h('b', null, `Honest accuracy ${p(c.looErr)}`),
      h('span', { class: 'tr-meta' }, ` · predicted without this interval in the fit · priors ${p(c.priorErr)} · fitted ${p(c.fitErr)} (fitted is flattering: this interval is in it)`)));
  }
  kids.push(table(w));
  if (w.idleUnknownGal > 0.05) kids.push(h('p', { class: 'tr-hint' }, `Idle is a range: if the stops whose engine state is unknown were idling too, add up to ${fmtGal(w.idleUnknownGal)} gal${w.price ? ` (${fmtUsd(w.idleUnknownGal * w.price.perGal)})` : ''}.`));
  if (w.noWeatherShare > 0.01) kids.push(h('p', { class: 'tr-hint' }, `For ${Math.round(w.noWeatherShare * 100)} % of the driving no weather was found: still air, ρ 1.225 there.`));
  return h('article', { class: 'tr-wf', 'aria-label': `Where the fuel went: ${w.title}` }, ...kids);
}

export function renderModel(cards: readonly Waterfall[], state: ModelState, o: { tz: string | null; gradeGapShare: number; weatherMissing: boolean; retry: () => void; calibrated?: boolean }): HTMLElement {
  const title = h('h2', { class: 'fp-card-title' }, 'Where the fuel went');
  const sec = (...k: Array<Node | string | null>) => h('section', { class: 'fp-card tr-sec', 'aria-label': 'Where the fuel went' }, title, ...k);
  if (state === 'loading') return sec(h('p', { class: 'tr-hint', role: 'status' }, 'Working out where the fuel went… (reads the elevation map along the track)'));
  if (state === 'failed') {
    const b = h('button', { type: 'button', class: 'fin-btn' }, 'Try again');
    b.addEventListener('click', o.retry);
    return sec(h('p', { class: 'tr-hint' }, 'The fuel model could not be run (the elevation map did not load). The rest of the trip is not affected.'), b);
  }
  if (!cards.length) return sec(h('p', { class: 'tr-empty' }, 'There is no driving in these days to model.'));
  return sec(
    h('p', { class: 'tr-hint' }, `Modelled from your recorded speed, the elevation map along the track and the weather, with the truck model's priors until the calibration below has enough good fill-up intervals. Every modelled figure is Estimated; measured ones come from your fill-up log. "Baseline" is what the same miles would cost on a flat road, in still air, at ${TRIP.model.targetGpsMph} mph at most, steady in town and with the engine off at stops.`),
    ...cards.map((w) => card(w, o.tz, o.calibrated === true)),
    h('details', { class: 'tr-wf-what' }, h('summary', null, 'What each cause means'),
      h('dl', null, PART_KEYS.flatMap((k) => [h('dt', null, PART_TEXT[k].label), h('dd', null, PART_TEXT[k].what)]))),
    o.weatherMissing ? h('p', { class: 'tr-hint' }, 'The weather is not loaded, so wind is not included: still air everywhere.') : null,
    o.gradeGapShare > TRIP.model.maxGradeGapShare ? h('p', { class: 'tr-hint tr-flag' }, `⚑ The elevation map had no grade for ${Math.round(o.gradeGapShare * 100)} % of the miles; those ran flat.`) : null);
}
