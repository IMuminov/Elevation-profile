// The screens behind "More about this day": Stops, Weather, Fill-up intervals, Driving and the model calibration. Each one
// holds the section that used to sit in the long Trips view; the paragraphs that used to open the sections are behind
// "How this is worked out".
import { h } from '../ui/dom';
import { infoRow } from '../ui/infoSheet';
import type { TripController, TripState } from './tripController';
import { renderCalibration } from './calibSection';
import { renderLegend, renderStats, renderStopList } from './tripSections';
import { DETENTION_NOTE, INTERVALS_NOTE, renderDetentions, renderIntervals } from './tripTables';
import { renderWeather } from './weatherSection';
import { withModelled } from './modelTotals';

const empty = (s: TripState): Node[] => [h('p', { class: 'ns-note' }, s.status || 'Pick a day first.')];

export function stopsScreen(s: TripState): Node[] {
  const r = s.result;
  if (!r) return empty(s);
  return [
    h('section', { class: 'fp-card tr-sec', 'aria-label': 'Stops' }, renderStopList(r, s.fills, s.loadNos)),
    renderDetentions(r.links.detentions, undefined, { compact: true }),
    infoRow([DETENTION_NOTE]),
  ];
}

export function weatherScreen(s: TripState, ctl: TripController): Node[] {
  return s.result ? [renderWeather(s.wx, s.wxState, () => ctl.retryWeather())] : empty(s);
}

export function intervalsScreen(s: TripState): Node[] {
  const r = s.result;
  if (!r) return empty(s);
  return [renderIntervals(withModelled(r.intervals, s.cards), s.fills, r.tz, { compact: true }), infoRow([INTERVALS_NOTE])];
}

export function drivingScreen(s: TripState): Node[] {
  const r = s.result;
  if (!r) return empty(s);
  return [
    renderStats(r.stats),
    h('section', { class: 'fp-card tr-sec', 'aria-label': 'Driving modes' }, h('h2', { class: 'fp-card-title' }, 'Driving modes'), renderLegend(r, s.wx)),
  ];
}

/** Until Settings has its own home for it (Part 6) the calibration card is reached from the Day screen. */
export function calibrationScreen(ctl: TripController): Node[] {
  const c = ctl.calibration();
  return [renderCalibration(c.view, c.prior, { setEnabled: c.setEnabled, forget: c.forget }, { forgetArmed: c.forgetArmed, matchedLoads: c.matchedLoads, hasSaved: c.hasSaved })];
}
