// Design G7, the Day screen's chart: per day, one time axis with the activity strip (driving / stopped / held, stop
// numbers kept), the GPS speed line and the GPS altitude area beneath it, the hour ticks and the wind row. A key names
// the three activity colours with their time. Pointer or arrow keys over a day move a cursor whose tooltip reads the
// time, speed, altitude and activity there; every number is also in the rows' accessible names.
import { chartTooltip } from '../chart/tooltip';
import { TRIP } from '../config';
import { h, svg } from '../ui/dom';
import { MPS_PER_MPH } from '../truck/config';
import { localTimes } from '../util/placeTime';
import { M_PER_FT } from '../util/units';
import { dateLabel } from './dayList';
import { activityAt, altDomain, dayChartData, nearestAt, type Activity, type DayChartData, type SeriesPoint } from './dayChart';
import { fmtClock, fmtDur, fmtHour } from './tripFormat';
import type { TripResult } from './tripData';
import { zoneAlong } from '../work/zones';
import type { TripWeather } from './tripWeather';
import { renderWindRow } from './weatherSection';

const mph = (mps: number): number => mps / MPS_PER_MPH;
const ft = (m: number): string => `${Math.round(m / M_PER_FT).toLocaleString('en-US')} ft`;

export const ACTIVITY_TEXT: Record<Activity, string> = { drive: 'Driving', stop: 'Stopped', held: `Held ${TRIP.ui.heldMinS / 3600} h or more` };
const ACTIVITIES: Activity[] = ['drive', 'stop', 'held'];

/** An SVG path over the row: x in 0–100 (stretched), y in px. `area` closes each run down to the bottom. */
function pathOf(runs: readonly SeriesPoint[][], y: (v: number) => number, hPx: number, area: boolean): string {
  return runs.map((run) => {
    const pts = run.length === 1 ? [{ ...run[0]!, at: run[0]!.at - 0.002 }, { ...run[0]!, at: run[0]!.at + 0.002 }] : run;
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${(p.at * 100).toFixed(3)} ${y(p.v).toFixed(2)}`).join(' ');
    return area ? `${line} L${(pts[pts.length - 1]!.at * 100).toFixed(3)} ${hPx} L${(pts[0]!.at * 100).toFixed(3)} ${hPx} Z` : line;
  }).join(' ');
}

function strip(cls: string, hPx: number, label: string, d: string, pathCls: string, axis: string[]): HTMLElement {
  return h('div', { class: `tr-dc-strip ${cls}`, role: 'img', 'aria-label': label, style: { height: `${hPx}px` } },
    svg('svg', { class: 'tr-dc-svg', viewBox: `0 0 100 ${hPx}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
      svg('path', { d, class: pathCls, 'vector-effect': 'non-scaling-stroke' })),
    h('span', { class: 'tr-dc-axis', 'aria-hidden': 'true' }, ...axis.map((t) => h('span', {}, t))));
}

export function speedStrip(c: DayChartData): HTMLElement | null {
  if (c.topSpeedMps === null || c.topSpeedMps <= 0) return null;
  const hPx = TRIP.ui.chartSpeedPx;
  const stepMph = TRIP.ui.chartSpeedStepMph;
  const top = Math.max(stepMph, Math.ceil(mph(c.topSpeedMps) / stepMph) * stepMph);
  const y = (mps: number): number => hPx - (mph(mps) / top) * (hPx - 2) - 1;
  return strip('tr-dc-speed', hPx, `Speed from GPS: top ${Math.round(mph(c.topSpeedMps))} mph`, pathOf(c.speed, y, hPx, false), 'tr-dc-line', [`${top} mph`, '0']);
}

export function altStrip(c: DayChartData): HTMLElement | null {
  if (!c.altRange) return null;
  const hPx = TRIP.ui.chartAltPx;
  const [lo, hi] = c.altRange;
  // a flat day stays a band (centred in the minimum span), not a magnified wobble or a hairline on the baseline
  const [d0, d1] = altDomain(c.altRange, TRIP.ui.chartAltMinSpanM);
  const y = (m: number): number => hPx - ((m - d0) / (d1 - d0)) * (hPx - 4) - 2;
  return strip('tr-dc-alt', hPx, ft(hi) === ft(lo) ? `Altitude from GPS, approximate: ${ft(lo)}` : `Altitude from GPS, approximate: ${ft(lo)} to ${ft(hi)}`, pathOf(c.alt, y, hPx, true), 'tr-dc-area', ft(hi) === ft(lo) ? [ft(hi)] : [ft(hi), ft(lo)]);
}

function activityStrip(r: TripResult, c: DayChartData, label: string): HTMLElement {
  const flagged = new Set(r.links.flags.filter((f) => f.stopStartTs !== undefined).map((f) => f.stopStartTs));
  return h('div', { class: 'tr-bar tr-dc-act', role: 'img', 'aria-label': label, style: { height: `${TRIP.ui.chartActivityPx}px` } },
    c.activity.map((p) => {
      const stop = p.ref !== undefined ? r.links.stops[p.ref] : undefined;
      const el = h('span', {
        class: `tr-p tr-act-${p.cls}${stop && flagged.has(stop.startTs) ? ' tr-flagged' : ''}`,
        style: { left: `${(p.left * 100).toFixed(3)}%`, width: `${(p.width * 100).toFixed(3)}%` },
      }, p.ref !== undefined && p.width >= TRIP.ui.chartStopNumMinWidth ? String(p.ref + 1) : '');
      el.setAttribute('aria-hidden', 'true');
      return el;
    }));
}

/** Hover and arrow keys over a day (or any span): a cursor line, and a tooltip reading the four values at that time. */
export function scrub(plots: HTMLElement, c: DayChartData, startTs: number, endTs: number, tz: string | null | ((ts: number) => string | null), binS: number = TRIP.ui.chartBinS, stopWord: (ref: number) => string = (ref) => `stop ${ref + 1}`): void {
  const cursor = h('span', { class: 'tr-dc-cursor', 'aria-hidden': 'true', hidden: true });
  plots.append(cursor);
  plots.dataset['noSwipe'] = ''; // a finger across the chart moves its cursor, not the page
  const tip = chartTooltip(plots);
  // the tooltip is visual only; keyboard moves are also read out here (pointer moves are not, they would flood it)
  const said = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  plots.append(said);
  const maxGap = (binS * 1000 * TRIP.ui.chartReadGapBins) / (endTs - startTs);
  let at = 0;
  const show = (x: number): string => {
    at = Math.min(1, Math.max(0, x));
    cursor.hidden = false;
    cursor.style.left = `${(at * 100).toFixed(2)}%`;
    const sp = nearestAt(c.speed, at, maxGap), al = nearestAt(c.alt, at, maxGap), act = activityAt(c.activity, at);
    const ts = startTs + at * (endTs - startTs);
    const parts = [fmtClock(ts, typeof tz === 'function' ? tz(ts) : tz), sp ? `${Math.round(mph(sp.v))} mph` : null, al ? ft(al.v) : null, act ? (act.ref !== undefined ? `${ACTIVITY_TEXT[act.cls]} · ${stopWord(act.ref)}` : ACTIVITY_TEXT[act.cls]) : null];
    const text = parts.filter(Boolean).join(' · ');
    tip.show(text, cursor);
    return text;
  };
  const say = (x: number): void => {
    said.textContent = show(x);
    plots.dataset.cursorTs = String(startTs + at * (endTs - startTs));
  };
  const hide = (): void => { cursor.hidden = true; tip.hide(); said.textContent = ''; };
  plots.addEventListener('pointermove', (e) => { const b = plots.getBoundingClientRect(); if (b.width > 0) show((e.clientX - b.left) / b.width); });
  const readCursor = (): void => {
    const ts = Number(plots.dataset.cursorTs);
    say(Number.isFinite(ts) && endTs > startTs ? (ts - startTs) / (endTs - startTs) : at);
  };
  // A page redraw can move the plot out from under the pointer while it still has keyboard focus.
  plots.addEventListener('pointerleave', () => document.activeElement === plots ? readCursor() : hide());
  plots.addEventListener('blur', hide);
  plots.addEventListener('focus', readCursor);
  plots.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? TRIP.ui.chartKeyStepShift : TRIP.ui.chartKeyStep;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); say(at + (e.key === 'ArrowRight' ? step : -step)); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); say(e.key === 'Home' ? 0 : 1); }
  });
}

/** The key under the rows: the three activity colours with their time over the picked days, then the two lines. */
export function key(totals: Record<Activity, number>, hasSpeed: boolean, hasAlt: boolean): HTMLElement {
  return h('ul', { class: 'tr-legend tr-dc-key', 'aria-label': 'Key' },
    ...ACTIVITIES.map((a) => h('li', null, h('i', { class: `tr-sw tr-act-${a}`, 'aria-hidden': 'true' }), `${ACTIVITY_TEXT[a]} · ${totals[a] > 0 ? fmtDur(totals[a]) : 'none'}`)),
    hasSpeed ? h('li', null, h('i', { class: 'tr-sw tr-dc-sw-line', 'aria-hidden': 'true' }), 'Speed (GPS)') : null,
    hasAlt ? h('li', null, h('i', { class: 'tr-sw tr-dc-sw-area', 'aria-hidden': 'true' }), 'Altitude (GPS, approximate)') : null);
}

export function renderDayChart(r: TripResult, wx: TripWeather | null = null): HTMLElement {
  const totals: Record<Activity, number> = { drive: 0, stop: 0, held: 0 };
  let anySpeed = false, anyAlt = false;
  const rows = r.rows.map((row) => {
    const day = r.days.find((d) => d.day.date === row.date);
    const own = day?.day.tz ?? r.tz, along = zoneAlong(day?.steps ?? []);
    const tz = (ts: number): string | null => (localTimes() ? along(ts) : own);
    const c = dayChartData(row, day?.steps ?? [], day?.day.points ?? []);
    for (const a of ACTIVITIES) totals[a] += c.totals[a];
    const stops = c.activity.filter((p) => p.cls !== 'drive').length;
    const held = c.activity.filter((p) => p.cls === 'held').length;
    const label = `${dateLabel(row.date)}: ${stops} stops between ${fmtClock(row.startTs, tz(row.startTs))} and ${fmtClock(row.endTs, tz(row.endTs))}. `
      + `Driving ${fmtDur(c.totals.drive)}, stopped ${fmtDur(c.totals.stop)}${held ? `, held ${fmtDur(c.totals.held)} at ${held} ${held === 1 ? 'stop' : 'stops'}` : ''}.`;
    const sp = speedStrip(c), al = altStrip(c);
    anySpeed ||= sp !== null; anyAlt ||= al !== null;
    const plots = h('div', {
      class: 'tr-dc-plots', role: 'group', tabindex: '0', 'aria-keyshortcuts': 'ArrowLeft ArrowRight Home End',
      'aria-label': `${dateLabel(row.date)}: move along the day with the arrow keys`,
    }, activityStrip(r, c, label), sp, al);
    scrub(plots, c, row.startTs, row.endTs, tz);
    const ticks = h('div', { class: 'tr-ticks', 'aria-hidden': 'true' }, row.ticks.map((t) => h('span', { style: { left: `${(t.at * 100).toFixed(2)}%` } }, fmtHour(t.ts, tz(t.ts)))));
    const wind = wx ? renderWindRow(wx, row.ticks, (ts) => fmtHour(ts, tz(ts))) : null;
    return h('div', { class: 'tr-trow' }, h('h3', { class: 'tr-date' }, dateLabel(row.date)), plots, ticks, wind);
  });
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Timeline' },
    h('h2', { class: 'fp-card-title' }, 'Timeline'),
    rows.length ? rows : h('p', { class: 'tr-empty' }, 'These days have no drivable track.'),
    rows.length ? key(totals, anySpeed, anyAlt) : null);
}
