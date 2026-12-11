// The Days list: one row per recorded day (date, miles · driving time · stops, modelled mpg and fuel dollars once the
// day was opened), and "Compare several days" which picks days in a sheet.
import { loadAuth } from '../loads/auth';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { dateLabel } from './dayList';
import { dayFuelValue, daySubtitle, fuelOfWaterfall } from './daySummary';
import type { TripController, TripState } from './tripController';
import { fmtMiles } from './tripFormat';

export interface DaysListOptions {
  /** A day was tapped. */
  open(key: string): void;
  /** Days were picked in the compare sheet. */
  openMany(keys: readonly string[]): void;
  /** The empty state's buttons: the same actions as Settings → Trip recorder. */
  importFiles(): void;
  checkBot(): void;
  /** Marks the row of the day shown beside the list (iPad). */
  current?: string | null;
}

export function renderDaysList(s: TripState, ctl: TripController, o: DaysListOptions): Node[] {
  if (!s.summaries.length) {
    return [h('section', { class: 'ns-empty', 'aria-label': 'No recorded days' },
      h('p', {}, 'No recorded days yet. Record a day with the trip logger, then read it from the bot or import its files.'),
      h('div', { class: 'ns-form-actions' },
        loadAuth() ? h('button', { type: 'button', class: 'ns-btn', onclick: o.checkBot }, 'Check the bot') : null,
        h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: o.importFiles }, 'Import files')))];
  }
  const rows = s.summaries.map((d) => {
    const fuel = dayFuelValue(fuelOfWaterfall(s.dayCards.get(d.key)) ?? undefined);
    const r = row({
      title: dateLabel(d.date), subtitle: daySubtitle(d.distanceM, s.briefs.get(d.key)),
      value: fuel?.value, valueSub: fuel?.sub, onClick: () => o.open(d.key),
    });
    if (o.current === d.key) { r.setAttribute('aria-current', 'true'); r.classList.add('is-selected'); }
    r.dataset.key = d.key;
    return r;
  });
  const out: Node[] = [rowGroup(rows)];
  if (s.summaries.length > 1) {
    out.push(rowGroup([row({ title: 'Compare several days', subtitle: 'Add them up as one trip', icon: 'layers', onClick: (e) => openCompare(s, ctl, o, e.currentTarget as HTMLElement) })]));
  }
  return out;
}

function openCompare(s: TripState, ctl: TripController, o: DaysListOptions, opener: HTMLElement): void {
  const picked = new Set(s.selected);
  const chips = h('div', { class: 'fp-compare-days', role: 'group', 'aria-label': 'Days to compare' });
  const show = h('button', { type: 'button', class: 'ns-btn ns-btn-primary' }, 'Show');
  const paint = (): void => {
    chips.replaceChildren(...s.summaries.map((d) => {
      const b = h('button', { type: 'button', class: 'tk-chip tr-day-chip', 'aria-pressed': String(picked.has(d.key)), 'data-key': d.key }, `${dateLabel(d.date)} · ${fmtMiles(d.distanceM)}`);
      b.addEventListener('click', () => {
        if (picked.has(d.key)) picked.delete(d.key);
        else { for (const o2 of s.summaries) if (o2.date === d.date) picked.delete(o2.key); picked.add(d.key); } // one copy of a date
        paint();
      });
      return b;
    }));
    show.disabled = picked.size === 0;
  };
  paint();
  const all = h('button', { type: 'button', class: 'ns-btn' }, 'All days');
  all.addEventListener('click', () => {
    picked.clear();
    const seen = new Set<string>();
    for (const d of s.summaries) if (!seen.has(d.date)) { seen.add(d.date); picked.add(d.key); }
    paint();
  });
  const sheet = openSheet({ title: 'Compare several days', opener, content: h('div', { class: 'fp-compare' }, chips, h('div', { class: 'ns-form-actions' }, all, show)) });
  show.addEventListener('click', () => { const keys = [...picked]; sheet.close(); o.openMany(keys); });
  void ctl;
}
