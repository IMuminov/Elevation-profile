// Stops (docs/WEEKS_TRIPS_PLAN.md §6.3 section 6, Part 8): the recorded stops of a trip or a gap, numbered as the trip
// chart numbers them: kind, place, from → to and length, engine on or off, and for the trip's own pickup and delivery
// the time on site against the free time and "Copy detention text". `stopRows` is pure.
import { TRIP } from '../config';
import { placeOf } from '../loads/summary';
import { detentionText } from '../trip/loadLink';
import { copyText } from '../trip/tripTables';
import type { Stop } from '../trip/types';
import { h } from '../ui/dom';
import { rowGroup } from '../ui/listRow';
import { toast } from '../ui/toast';
import type { Trip } from '../work/types';
import { pointZone } from '../work/zones';
import { clockText, dayLabel, dayTime, hoursText, STOP_WORD, WORDS } from './words';

export interface StopRow {
  n: number; startTs: number; endTs: number;
  title: string; when: string; engine: string;
  /** The trip's own pickup or delivery: the on-site line and the copy-ready text. */
  detention: { line: string; text: string } | null;
}

const H = 3600;
const sameDay = (a: number, b: number, zone: string): boolean => dayLabel(a, zone) === dayLabel(b, zone);

/** "Tue Dec 8, 10:00 AM → 12:30 PM · 2 h 30 min" (the end with its day when it is another day), on `zone`. */
export const stopWhen = (s: Pick<Stop, 'startTs' | 'endTs'>, zone: string): string =>
  `${dayTime(s.startTs, zone)} → ${sameDay(s.startTs, s.endTs, zone) ? clockText(s.endTs, zone) : dayTime(s.endTs, zone)} · ${hoursText((s.endTs - s.startTs) / 1000 / H)}`;

function engineText(s: Stop): string {
  const parts = [
    s.onS >= 60 ? `on ${hoursText(s.onS / H)}` : null,
    s.offS >= 60 ? `off ${hoursText(s.offS / H)}` : null,
    s.unknownS >= 60 ? `not known ${hoursText(s.unknownS / H)}` : null,
  ].filter(Boolean);
  return parts.length ? `Engine ${parts.join(' · ')}` : 'Engine —';
}

/** The stops in time order, numbered from 1. `trip`: its pickup and delivery stops carry the detention. */
export function stopRows(stops: readonly Stop[], trip: Trip | null): StopRow[] {
  return [...stops].sort((a, b) => a.startTs - b.startTs).map((s, i) => {
    const own = trip !== null && s.loadId === trip.id && (s.kind === 'pickup' || s.kind === 'delivery');
    const place = s.placeLabel ? ` · ${s.placeLabel}` : '';
    let detention: StopRow['detention'] = null;
    if (own) {
      const onSiteS = (s.endTs - s.startTs) / 1000, freeS = TRIP.link.detentionFreeH * H;
      const detentionS = Math.max(0, onSiteS - freeS);
      const p = placeOf(s.kind === 'pickup' ? trip.load.pickup : trip.load.delivery);
      const label = s.placeLabel ?? (p ? `${p.city}, ${p.state}` : '');
      detention = {
        line: detentionS > 0 ? `Detention ${hoursText(detentionS / H)} (free ${hoursText(freeS / H)})` : `On site ${hoursText(onSiteS / H)}: within the free ${hoursText(freeS / H)}`,
        text: detentionText({ loadId: trip.id, loadNo: trip.load.loadNo, kind: s.kind as 'pickup' | 'delivery', stopStartTs: s.startTs, arrivalTs: s.startTs, departureTs: s.endTs, onSiteS, freeS, detentionS, label, tz: pointZone(s) }),
      };
    }
    return { n: i + 1, startTs: s.startTs, endTs: s.endTs, title: `${i + 1} · ${STOP_WORD[s.kind]}${place}`, when: stopWhen(s, pointZone(s)), engine: engineText(s), detention };
  });
}

function copyButton(r: StopRow): HTMLElement {
  const b = h('button', { type: 'button', class: 'fin-btn wk-copy', 'aria-label': `Copy the detention text of stop ${r.n}` }, 'Copy detention text');
  b.addEventListener('click', () => {
    void copyText(r.detention!.text).then((ok) => toast(ok ? 'Copied.' : 'Could not copy. Open the recorded days to select the text by hand.', { type: ok ? 'success' : 'error' }));
  });
  return b;
}

/** The section; `recorded` false: the span has no recording at all (`—`, not "none"). */
export function stopsSection(stops: readonly Stop[], trip: Trip | null, recorded: boolean): HTMLElement {
  const rows = stopRows(stops, trip);
  const items = rows.map((r) => h('div', { class: 'ns-row wk-stop', 'data-stop': String(r.n), 'data-start': String(r.startTs), 'data-end': String(r.endTs) },
    h('span', { class: 'ns-row-text' },
      h('span', { class: 'ns-row-title' }, r.title),
      h('span', { class: 'ns-row-sub' }, r.when),
      h('span', { class: 'ns-row-sub' }, [r.engine, r.detention?.line].filter(Boolean).join(' · ')),
      r.detention ? copyButton(r) : null)));
  if (!items.length) items.push(h('div', { class: 'ns-row' }, h('span', { class: 'ns-row-text' }, h('span', { class: 'ns-row-title' }, recorded ? 'No stops recorded' : `— ${WORDS.noRecording}`))));
  return rowGroup(items, { heading: 'Stops', note: rows.some((r) => r.detention) ? `Arrival and departure are the truck’s GPS stop; the free time is ${TRIP.link.detentionFreeH} hours.` : undefined });
}
