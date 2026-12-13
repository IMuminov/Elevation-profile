// The trip chart (docs/WEEKS_TRIPS_PLAN.md §6.3 section 4, Part 8): the Day chart over the trip's span, from the day
// facts' minute samples: the activity strip with the stops numbered as the Stops section numbers them, the GPS speed
// line, the hour ticks and a separator at every midnight (week clock). The cursor reads time, speed and activity.
// Altitude and weather ticks arrive with Part 9 (the samples carry no altitude).
import '../styles/trips.css';
import { TRIP, WORK } from '../config';
import { spanChartData, type SpanChartData } from '../trip/dayChart';
import { key, scrub, speedStrip } from '../trip/dayChartView';
import { fmtHour } from '../trip/tripFormat';
import { h } from '../ui/dom';
import { stepsOf } from '../work/dayFacts';
import type { Trip, WorkModel } from '../work/types';
import { clockText, dayLabel, hoursText, WORDS } from './words';

const ZONE = WORK.weekZone;

/** The chart's data for a trip: its span (to now while it runs), the samples and segments in it, its stops in order. */
export function tripChartData(t: Trip, track: WorkModel['track'], now: number): SpanChartData | null {
  if (!track || t.startTs === null || t.startTs >= now) return null;
  const startTs = t.startTs, endTs = Math.min(t.endTs ?? now, now);
  if (!(endTs > startTs)) return null;
  const samples = track.samples.filter((s) => s.t1 > startTs && s.t0 < endTs);
  if (!samples.length && !t.stops.length) return null;
  const stops = [...t.stops].sort((a, b) => a.startTs - b.startTs);
  return spanChartData({ startTs, endTs }, stepsOf(samples), track.segments, stops, { tz: ZONE, maxBins: WORK.ui.chartMaxBins });
}

function activityStrip(c: SpanChartData, label: string): HTMLElement {
  return h('div', { class: 'tr-bar tr-dc-act', role: 'img', 'aria-label': label, style: { height: `${TRIP.ui.chartActivityPx}px` } },
    c.activity.map((p) => {
      const el = h('span', {
        class: `tr-p tr-act-${p.cls}`,
        style: { left: `${(p.left * 100).toFixed(3)}%`, width: `${(p.width * 100).toFixed(3)}%` },
        ...(p.ref !== undefined ? { 'data-stop': String(p.ref + 1), 'data-start': String(p.startTs), 'data-end': String(p.endTs) } : {}),
      }, p.ref !== undefined && p.width >= TRIP.ui.chartStopNumMinWidth ? String(p.ref + 1) : '');
      el.setAttribute('aria-hidden', 'true');
      return el;
    }));
}

export function tripChart(t: Trip, track: WorkModel['track'], now: number): HTMLElement {
  const c = tripChartData(t, track, now);
  if (!c) return h('p', { class: 'ns-note wk-chart-none' }, `Speed and stops over the trip: — ${WORDS.noRecording}.`);
  const { startTs, endTs } = c.row;
  const stops = c.activity.filter((p) => p.cls !== 'drive').length;
  const label = `${dayLabel(startTs)} ${clockText(startTs)} to ${dayLabel(endTs)} ${clockText(endTs)}: ${stops} ${stops === 1 ? 'stop' : 'stops'}. `
    + `Driving ${hoursText(c.totals.drive / 3600)}, stopped ${hoursText((c.totals.stop + c.totals.held) / 3600)}.`;
  const sp = speedStrip(c);
  const days = c.midnights.map((m) => h('span', { class: 'wk-tc-day', style: { left: `${(m.at * 100).toFixed(3)}%` }, 'aria-hidden': 'true' }));
  const plots = h('div', {
    class: 'tr-dc-plots wk-tc-plots', role: 'group', tabindex: '0', 'aria-keyshortcuts': 'ArrowLeft ArrowRight Home End',
    'aria-label': 'The trip: move along it with the arrow keys',
  }, activityStrip(c, label), sp, ...days);
  scrub(plots, c, startTs, endTs, ZONE, c.binS, (ref) => `stop ${ref + 1}`);
  // a midnight gets the day's name; other ticks the hour
  const marks = [...c.midnights.map((m) => ({ at: m.at, text: dayLabel(m.ts) })), ...c.row.ticks.filter((k) => !c.midnights.some((m) => m.ts === k.ts)).map((k) => ({ at: k.at, text: fmtHour(k.ts, ZONE) }))]
    .sort((a, b) => a.at - b.at);
  const ticks = h('div', { class: 'tr-ticks wk-tc-ticks', 'aria-hidden': 'true' }, marks.map((m) => h('span', { style: { left: `${(m.at * 100).toFixed(2)}%` } }, m.text)));
  return h('div', { class: 'wk-tc', 'data-from': String(startTs), 'data-to': String(endTs) },
    h('p', { class: 'wk-tc-head' }, `${dayLabel(startTs)} ${clockText(startTs)} → ${dayLabel(endTs)} ${clockText(endTs)}`),
    plots, ticks, key(c.totals, sp !== null, false),
    h('p', { class: 'ns-note' }, WORDS.chartLater));
}
