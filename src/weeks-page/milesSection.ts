// Miles (docs/WEEKS_TRIPS_PLAN.md §6.2 section 7, §4.1): a bar of loaded and empty miles with their shares, then the
// cross-check table: loaded + empty · GPS · the dash · the carrier's truck miles. Also the Trip screen's miles
// (§6.3 section 8). The texts are pure.
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import type { Trip, Week } from '../work/types';
import { milesText, numMiles, pct, SRC_WORD } from './words';

export function crossCheckRows(w: Week): { label: string; value: string }[] {
  const m = w.miles;
  return [
    { label: 'Loaded + empty (the loads)', value: m.total === null ? `${milesText(m.loaded)} + —` : milesText(m.total) },
    { label: 'Trip Logger (GPS)', value: m.gps === null ? '— not every trip and gap of the week is fully recorded' : milesText(m.gps) },
    { label: 'Dash trip miles (fill-ups)', value: m.dash === null ? '— a fill-up of the week has no trip miles' : milesText(m.dash) },
    { label: 'Carrier truck miles (statement)', value: m.carrier === null ? (w.status === 'settled' ? '— the statement prints no mileage rate' : '— no statement yet') : milesText(m.carrier) },
  ];
}

export function milesSection(w: Week): HTMLElement {
  const m = w.miles;
  const total = m.total ?? m.loaded;
  const loadedShare = total > 0 ? m.loaded / total : 0;
  const bar = hero({
    caption: 'Miles', value: m.total === null ? `${milesText(m.loaded)} loaded` : milesText(m.total),
    sub: m.empty === null ? 'empty miles not known' : `${milesText(m.loaded)} loaded · ${milesText(m.empty)} empty`,
    bar: total > 0 ? {
      legend: true,
      segments: [
        { label: `Loaded ${pct(loadedShare)}`, value: m.loaded, amount: milesText(m.loaded), color: 'var(--c-primary)' },
        { label: `Empty ${pct(1 - loadedShare)}`, value: m.empty ?? 0, amount: m.empty === null ? '—' : milesText(m.empty), color: 'var(--c-warn)' },
      ],
    } : undefined,
  });
  return h('div', { class: 'wk-miles' }, bar,
    rowGroup(crossCheckRows(w).map((r) => row({ title: r.label, value: r.value })), { heading: 'Miles, four ways', note: 'The loads are the figure used; the others check it.' }));
}

/** The Trip screen's miles: the figure used and its source, GPS beside it. */
export function tripMilesRows(t: Trip): { label: string; value: string }[] {
  const l = t.miles.loaded;
  return [
    { label: 'Loaded miles', value: l === null ? '— no miles on the load, the route or the Trip Logger' : `${numMiles(l)} · ${SRC_WORD[l.src]}` },
    { label: 'Trip Logger (GPS)', value: t.miles.gps === null ? '— no recording in the app yet' : `${milesText(t.miles.gps)}${t.miles.coverage === null ? '' : ` · covers ${pct(t.miles.coverage)}`}` },
  ];
}
