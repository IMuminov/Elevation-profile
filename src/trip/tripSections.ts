// The Trips view's stat tiles, timeline, stop list and flags (DOM from the pure model). Every figure says whether it
// is measured (and from what) or estimated (and how).
import type { Fillup } from '../fuel/fillups';
import { h } from '../ui/dom';
import { dateLabel } from './dayList';
import { fmtClock, fmtDur, fmtHour, fmtMiles, fmtMph, fmtRange } from './tripFormat';
import type { TripResult } from './tripData';
import type { TripStats } from './tripStats';
import type { TripWeather } from './tripWeather';
import type { DriveMode, Stop, StopKind } from './types';
import { renderWindRow } from './weatherSection';
import { tile } from './tripTile';

const title = (text: string) => h('h2', { class: 'fp-card-title' }, text);

export const MODE_TEXT: Record<DriveMode, string> = { cruise: 'Cruise', 'highway-slow': 'Highway, slower', city: 'City, stop-and-go', creep: 'Crawling' };
const MODES: DriveMode[] = ['cruise', 'highway-slow', 'city', 'creep'];

export function renderStats(s: TripStats): HTMLElement {
  const idle = s.idle;
  const avg = s.engineOnAvgMph;
  const brakeText = `${s.harsh.byKind.brake} braking, ${s.harsh.byKind.accel} accelerating, ${s.harsh.byKind.corner} cornering`;
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Trip figures' },
    title('Figures'),
    h('div', { class: 'tr-tiles' },
      tile('Miles driven', fmtMiles(s.distanceM), 'measured', 'from the GPS track, while moving'),
      tile('Moving time', fmtDur(s.movingS), 'measured', 'from GPS speed above walking pace', s.movingAvgMph === null ? undefined : `Average ${fmtMph(s.movingAvgMph)} while moving`),
      tile('Idle time', fmtRange(idle.lowS, idle.highS), 'estimated', 'engine on, not moving: guessed from the phone\'s vibration or your Engine on/off taps',
        s.unknownS > 0 ? `Unknown for ${fmtDur(s.unknownS)} of stops, so shown as a range. Engine off: ${fmtDur(s.offS)}.` : `Engine off: ${fmtDur(s.offS)}.`),
      tile('Cruise speed', s.cruiseGpsMph === null ? '—' : `${fmtMph(s.cruiseGpsMph)} GPS`, 'measured', s.cruiseWindows ? `median of ${s.cruiseWindows} clear-road minutes` : 'no steady highway minutes yet',
        s.cruiseDashMph === null ? undefined : `About ${s.cruiseDashMph.toFixed(0)} mph on the dash (estimated: GPS × 75 / 71.5)`),
      tile('Average speed, engine on', avg === null ? '—' : avg.high - avg.low < 0.05 ? fmtMph(avg.high) : `${avg.low.toFixed(1)} – ${avg.high.toFixed(1)} mph`, 'estimated', 'miles ÷ time with the engine on (what the dash average shows)'),
      tile('Harsh events', `${s.harsh.total}${s.harsh.per100Mi === null ? '' : ` · ${s.harsh.per100Mi.toFixed(1)} per 100 mi`}`, 'estimated', 'from the phone\'s accelerometer; thresholds not yet tuned on real days', brakeText)));
}

const STOP_TEXT: Record<StopKind, string> = { pickup: 'Pickup', delivery: 'Delivery', fuel: 'Fuel stop', rest: 'Rest stop', traffic: 'Short stop', weigh: 'Weigh station', unknown: 'Stop' };
const SOURCE_TEXT = { label: 'from your Engine on/off taps', sensor: 'estimated from the phone\'s vibration', heuristic: 'guessed from the time of day' } as const;

export function stopTitle(s: Stop, fills: ReadonlyMap<string, Fillup>): string {
  const kind = STOP_TEXT[s.kind];
  if (s.kind === 'pickup' || s.kind === 'delivery') return `${kind}${s.placeLabel ? ` · ${s.placeLabel}` : ''}`;
  const f = s.fillupId ? fills.get(s.fillupId) : undefined;
  return f ? `${kind} · ${f.gallons.toFixed(1)} gal${f.location.label ? ` · ${f.location.label}` : ''}` : kind;
}

function engineText(s: Stop): string {
  const parts = [s.onS > 0 ? `on ${fmtDur(s.onS)}` : '', s.offS > 0 ? `off ${fmtDur(s.offS)}` : '', s.unknownS > 0 ? `unknown ${fmtDur(s.unknownS)}` : ''].filter(Boolean);
  return `Engine ${parts.join(', ') || 'unknown'} (${SOURCE_TEXT[s.engineSource]})`;
}

export interface TimelineOptions {
  /** The colour legend under the bars (the Day screen leaves it out). */
  legend?: boolean;
  /** The numbered stop list under the bars (it has its own screen). */
  list?: boolean;
}

export function renderTimeline(r: TripResult, fills: readonly Fillup[], loadNos: ReadonlyMap<string, string | null>, wx: TripWeather | null = null, o: TimelineOptions = {}): HTMLElement {
  const stops = r.links.stops;
  const tz = r.tz;
  const flagged = new Set(r.links.flags.filter((f) => f.stopStartTs !== undefined).map((f) => f.stopStartTs));
  const rows = r.rows.map((row) => {
    const bar = h('div', { class: 'tr-bar', role: 'img', 'aria-label': `${dateLabel(row.date)}: ${row.pieces.filter((p) => p.kind === 'stop').length} stops between ${fmtClock(row.startTs, r.days[0]?.day.tz ?? null)} and ${fmtClock(row.endTs, r.days[0]?.day.tz ?? null)}` },
      row.pieces.map((p) => {
        const stop = p.ref !== undefined ? stops[p.ref] : undefined;
        const el = h('span', {
          class: `tr-p tr-${p.kind}-${p.tag}${stop && flagged.has(stop.startTs) ? ' tr-flagged' : ''}`,
          style: { left: `${(p.left * 100).toFixed(3)}%`, width: `${(p.width * 100).toFixed(3)}%` },
        }, p.ref !== undefined && p.width >= 0.025 ? String(p.ref + 1) : '');
        el.setAttribute('aria-hidden', 'true');
        return el;
      }));
    const ticks = h('div', { class: 'tr-ticks', 'aria-hidden': 'true' }, row.ticks.map((t) => h('span', { style: { left: `${(t.at * 100).toFixed(2)}%` } }, fmtHour(t.ts, r.days.find((d) => d.day.date === row.date)?.day.tz ?? tz))));
    const rowTz = r.days.find((d) => d.day.date === row.date)?.day.tz ?? tz;
    const wind = wx ? renderWindRow(wx, row.ticks, (ts) => fmtHour(ts, rowTz)) : null;
    return h('div', { class: 'tr-trow' }, h('h3', { class: 'tr-date' }, dateLabel(row.date)), bar, ticks, wind);
  });

  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Timeline' },
    title('Timeline'),
    rows.length ? rows : h('p', { class: 'tr-empty' }, 'These days have no drivable track.'),
    o.legend === false ? null : renderLegend(r, wx),
    o.list === false ? null : renderStopList(r, fills, loadNos));
}

/** What the colours of the timeline bars mean, with the time and miles in each driving mode. */
export function renderLegend(r: TripResult, wx: TripWeather | null): HTMLElement {
  const bands = r.stats.bands;
  return h('ul', { class: 'tr-legend', 'aria-label': 'Legend' }, [
    ...MODES.map((m) => h('li', null, h('i', { class: `tr-sw tr-drive-${m}`, 'aria-hidden': 'true' }), `${MODE_TEXT[m]} ${bands[m].s > 0 ? `· ${fmtDur(bands[m].s)} · ${fmtMiles(bands[m].m)}` : '· none'}`)),
    h('li', null, h('i', { class: 'tr-sw tr-stop-unknown', 'aria-hidden': 'true' }), 'Stop (numbered)'),
    wx ? h('li', null, h('span', { class: 'tr-arrow', 'aria-hidden': 'true' }, '↑'), 'Wind row: the arrow points the way the wind blows; estimated from the weather data') : null,
  ]);
}

const CHIP_TEXT: Record<StopKind, string> = { pickup: 'Pickup', delivery: 'Delivery', fuel: 'Fuel', rest: 'Rest', traffic: 'Short stop', weigh: 'Weigh', unknown: 'Stop' };

/** One row of chips under the timeline: `1 Fuel 25 min`. A stop that ran into detention is amber (and says so). */
export function renderStopChips(r: TripResult): HTMLElement | null {
  const stops = r.links.stops;
  if (!stops.length) return null;
  const owed = new Set(r.links.detentions.filter((d) => d.detentionS > 0).map((d) => d.stopStartTs));
  return h('ul', { class: 'fp-chips', 'aria-label': 'Stop summary' }, stops.map((s, i) => {
    const late = owed.has(s.startTs);
    return h('li', { class: `fp-chip${late ? ' fp-chip-warn' : ''}` },
      h('span', { class: 'fp-chip-n', 'aria-hidden': 'true' }, String(i + 1)),
      h('span', {}, `${CHIP_TEXT[s.kind]} ${fmtDur((s.endTs - s.startTs) / 1000)}`, late ? h('span', { class: 'sr-only' }, ', detention') : null));
  }));
}

/** The numbered stops of the picked days, with their times, engine state and flags. */
export function renderStopList(r: TripResult, fills: readonly Fillup[], loadNos: ReadonlyMap<string, string | null>): HTMLElement {
  const byId = new Map(fills.map((f) => [f.id, f]));
  const stops = r.links.stops;
  const tz = r.tz;
  const list = h('ol', { class: 'tr-stops', 'aria-label': 'Stops' }, stops.map((s, i) => {
    const flags = r.links.flags.filter((f) => f.stopStartTs === s.startTs);
    const loadNo = s.loadId ? loadNos.get(s.loadId) : null;
    return h('li', { class: 'tr-stop' },
      h('span', { class: 'tr-num', 'aria-hidden': 'true' }, String(i + 1)),
      h('div', { class: 'tr-stop-body' },
        h('strong', null, stopTitle(s, byId), loadNo ? ` (load ${loadNo})` : ''),
        h('span', { class: 'tr-meta' }, `${fmtClock(s.startTs, tz)} – ${fmtClock(s.endTs, tz)} · ${fmtDur((s.endTs - s.startTs) / 1000)}`),
        h('span', { class: 'tr-meta' }, engineText(s)),
        flags.map((f) => h('span', { class: 'tr-flag' }, `⚑ ${f.message}`))));
  }));
  return stops.length ? list : h('p', { class: 'tr-hint' }, 'No stops of three minutes or more were found.');
}

/** Flags that belong to no stop, and loads that found no stop. */
export function renderNotes(r: TripResult, loadNos: ReadonlyMap<string, string | null>): HTMLElement | null {
  const loose = r.links.flags.filter((f) => f.stopStartTs === undefined);
  const lost = r.links.unmatchedLoads.map((u) => `Load ${loadNos.get(u.loadId) ?? ''} ${u.kind}: no stop found at that address and time in this track.`.replace('Load  ', 'Load '));
  if (!loose.length && !lost.length) return null;
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Things to check' },
    title('Things to check'),
    h('ul', { class: 'tr-notes' }, [...loose.map((f) => h('li', null, `⚑ ${f.message}`)), ...lost.map((t) => h('li', null, `⚑ ${t}`))]));
}
