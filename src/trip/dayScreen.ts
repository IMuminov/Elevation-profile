// The Day screen: four figure tiles, the timeline with one row of stop chips, and the "More about this day" list whose
// rows each push the section that holds the detail. Drawn from the trip controller (the model and the weather fill in
// when they arrive).
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { causesLine, drivingLine, intervalsLine, stopsLine, weatherLine } from './daySummary';
import { renderFuelWent } from './fuelWentScreen';
import { pushLive, type Nav } from './liveScreen';
import { calibrationScreen, drivingScreen, intervalsScreen, stopsScreen, weatherScreen } from './moreScreens';
import type { Waterfall } from './modelTotals';
import { fmtGal } from './modelText';
import type { TripController, TripState } from './tripController';
import { fmtDur, fmtMiles, fmtMph, fmtRange } from './tripFormat';
import { renderNotes, renderStopChips, renderTimeline } from './tripSections';

const approx = (text: string): Array<Node | string> => [h('span', { class: 'sr-only' }, 'estimated '), `≈ ${text}`];
const usd0 = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`;

function tileEl(label: string, value: ReadonlyArray<Node | string>, sub?: string): HTMLElement {
  return h('div', { class: 'ns-tile' }, h('span', { class: 'ns-tile-l' }, label), h('span', { class: 'ns-tile-v' }, ...value), sub ? h('span', { class: 'ns-tile-s' }, sub) : null);
}

const modelledMpg = (w: Waterfall): string => {
  const mi = w.distanceM / 1609.344;
  return mi > 0 && w.parts.total > 0 ? `${(mi / w.parts.total).toFixed(1)} mpg` : '—';
};

/** The measured mpg of the newest usable fill-up interval inside the days, else the modelled figure for the days (≈). */
function fuelTile(s: TripState): HTMLElement {
  const picked = s.cards[0];
  const measured = [...s.cards].reverse().find((c) => c.measured !== null && c.measured.mpg !== null);
  if (measured?.measured) {
    const m = measured.measured;
    return tileEl('Fuel', [`${m.mpg!.toFixed(1)} mpg`], `${fmtGal(m.gallons)} gal${measured.price ? ` · ${usd0(m.gallons * measured.price.perGal)}` : ''}`);
  }
  if (!picked) return tileEl('Fuel', ['—'], s.modelState === 'loading' ? 'Working it out…' : undefined);
  const gal = `${fmtGal(picked.parts.total)} gal`;
  return tileEl('Fuel', approx(modelledMpg(picked)), picked.price ? `${gal} · ${usd0(picked.parts.total * picked.price.perGal)}` : gal);
}

function tiles(s: TripState): HTMLElement {
  const st = s.result!.stats;
  const picked = s.cards[0];
  const idleGal = picked?.parts.idle ?? 0;
  return h('div', { class: 'ns-tiles', role: 'group', 'aria-label': 'The day in figures' },
    tileEl('Driven', [fmtMiles(st.distanceM)], `${fmtDur(st.movingS)} moving`),
    fuelTile(s),
    tileEl('Idle', approx(fmtRange(st.idle.lowS, st.idle.highS)), picked?.price && idleGal > 0 ? `≈ ${usd0(idleGal * picked.price.perGal)} fuel` : undefined),
    tileEl('Cruise', [st.cruiseGpsMph === null ? '—' : `${fmtMph(st.cruiseGpsMph)} GPS`], st.cruiseDashMph === null ? undefined : `≈ ${st.cruiseDashMph.toFixed(0)} mph dash`));
}

/** The "More about this day" list. `back` is the label of the button that returns to this screen. */
function more(s: TripState, ctl: TripController, nav: Nav, back: string): HTMLElement {
  const r = s.result!;
  const go = (title: string, render: (st: TripState) => Node[]): void => pushLive(nav, ctl, { title, backLabel: back, render });
  const cal = ctl.calibration().view.status;
  return rowGroup([
    row({ title: 'Stops', subtitle: stopsLine(r.links.stops.length, r.links.detentions), icon: 'pin', onClick: () => go('Stops', stopsScreen) }),
    row({ title: 'Where the fuel went', subtitle: causesLine(s.cards[0], s.modelState), icon: 'fuelPump', onClick: () => go('Where the fuel went', (st) => renderFuelWent(st, ctl, nav, 'Where the fuel went')) }),
    row({ title: 'Weather', subtitle: weatherLine(s.wx, s.wxState), icon: 'sun', onClick: () => go('Weather', (st) => weatherScreen(st, ctl)) }),
    row({ title: 'Fill-up intervals', subtitle: intervalsLine(r.intervals), icon: 'receipt', onClick: () => go('Fill-up intervals', intervalsScreen) }),
    row({ title: 'Driving', subtitle: drivingLine(r.stats), icon: 'gauge', onClick: () => go('Driving', drivingScreen) }),
    row({ title: 'Model calibration', subtitle: `${cal.goodCount} of ${cal.needed} good intervals so far`, icon: 'truck', onClick: () => go('Model calibration', () => calibrationScreen(ctl)) }),
  ], { heading: 'More about this day' });
}

/** The Day screen's content for the controller's current pick. */
export function renderDay(s: TripState, ctl: TripController, nav: Nav, back: string): Node[] {
  const r = s.result;
  if (!r) {
    return [s.summaries.length
      ? h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': s.status || 'Reading the day' }, h('span'), h('span'), h('span'))
      : h('p', { class: 'ns-note' }, 'No recorded days yet.')];
  }
  return [
    tiles(s),
    h('div', { class: 'fp-timeline' }, renderTimeline(r, s.fills, s.loadNos, s.wx, { legend: false, list: false }), renderStopChips(r)),
    renderNotes(r, s.loadNos),
    more(s, ctl, nav, back),
    s.status ? h('p', { class: 'ns-note', role: 'status' }, s.status) : null,
  ].filter((x): x is HTMLElement => x !== null);
}
