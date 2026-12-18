// Trips → Fill-ups: the MPG and price charts (all weeks), a week stepper, the week's spend as the hero, and one row per fill-up (place, day and time, $ and
// gal). A row opens a sheet with the price, trip miles, receipt and the Maps link.
import { weekLabel, todayKey } from '../loads/weeks';
import { savedLabel } from '../loads/format';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { icon } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { detailLine, mapsUrl, placeText, pricePerGal, receiptLine, usd, whenLabel, type Fillup } from './fillups';
import { fillupCharts } from './fillupCharts';
import { fillupWeeks, type FillupWeek } from './fillupWeeks';

export interface FillupsInput {
  fillups: readonly Fillup[];
  now: Date;
  /** When the bot was last read successfully (ISO), or null. */
  syncedAt: string | null;
  /** Whether the bot answered the latest try: null while that is not known yet. */
  botReached: boolean | null;
  /** The login screen lives on Money: say so when there is nothing to show. */
  loggedIn: boolean;
  openLoads(): void;
  /** The Monday of the week shown; null or unknown = this week. */
  weekKey?: string | null;
  onWeek?(key: string): void;
  /** Typical MPG from the truck settings: the MPG chart's reference line; null = none. */
  typicalMpg?: number | null;
  /** Opens the Fill up sheet; the button is left out without it. */
  onAdd?(opener: HTMLElement): void;
  /** Deletes a fill-up (after the sheet's confirm). */
  onDelete?(f: Fillup): void;
}

const whole = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');
const gal = (n: number): string => `${Math.round(n).toLocaleString('en-US')} gal`;
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** `‹ This week ›`, newest first (so "Older week" moves to a higher index). */
function stepper(weeks: readonly FillupWeek[], index: number, today: string, go: (key: string) => void): HTMLElement {
  const lab = weekLabel(weeks[index]!.key, today);
  const btn = (label: string, to: number, glyph: 'chevronLeft' | 'chevronRight') =>
    h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': label, disabled: to < 0 || to >= weeks.length, onclick: () => go(weeks[to]!.key) }, icon(glyph, 22));
  return h('div', { class: 'ns-stepper' }, btn('Older week', index + 1, 'chevronLeft'),
    h('div', { class: 'ns-stepper-label', role: 'status' }, h('strong', {}, lab.name), h('span', {}, lab.range)),
    btn('Newer week', index - 1, 'chevronRight'));
}

/** "Delete this fill-up", then a confirm line with the real button: one tap cannot delete it. */
function deleteButton(f: Fillup, close: () => void, onDelete: (f: Fillup) => void): HTMLElement {
  const box = h('div', { class: 'fp-delete' });
  const ask = h('button', { type: 'button', class: 'ns-btn ns-btn-danger en-btn', onclick: () => {
    box.replaceChildren(h('p', null, 'Delete this fill-up? You can undo it for a few seconds.'),
      h('div', { class: 'ns-form-actions' },
        h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => box.replaceChildren(ask) }, 'Keep it'),
        h('button', { type: 'button', class: 'ns-btn ns-btn-danger en-btn', onclick: () => { onDelete(f); close(); } }, 'Delete')));
  } }, 'Delete this fill-up');
  box.append(ask);
  return box;
}

export function openFillup(f: Fillup, now: Date, opener: HTMLElement, onDelete?: (f: Fillup) => void): void {
  const url = mapsUrl(f.location);
  const place = placeText(f.location);
  const receipt = receiptLine(f);
  const sheet = openSheet({
    title: whenLabel(f, now), opener,
    content: h('div', { class: 'fp-fillup-sheet' },
      h('div', { class: 'fp-fillup-total' }, usd(f.totalUsd)),
      h('p', {}, detailLine(f)),
      h('p', {}, place),
      receipt ? h('p', {}, receipt) : null,
      f.settlement ? h('p', {}, `Billed on settlement ${f.settlement}${f.typedTotalUsd !== undefined && Math.abs(f.typedTotalUsd - f.totalUsd) >= 0.01 ? ` (you typed ${usd(f.typedTotalUsd)})` : ''}: the billed amount is the one that counts.`) : null,
      f.pending ? h('p', { class: 'fp-pending' }, 'Not sent yet. It will be sent when there is a connection.') : null,
      onDelete ? deleteButton(f, () => sheet.close(), onDelete) : null,
      url ? h('a', { class: 'fillup-where', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${place}, open in Google Maps` }, icon('pin', 18), 'Open in Maps') : null),
  });
}

/** The ⛽ Fill up button (logged in, with a sheet to open). */
function addButton(inp: FillupsInput): HTMLElement | null {
  if (!inp.onAdd || !inp.loggedIn) return null;
  const b: HTMLElement = h('button', { type: 'button', class: 'ns-btn ns-btn-primary en-fillup-btn', onclick: () => inp.onAdd?.(b) }, icon('fuelPump', 20), 'Fill up');
  return b;
}

/** The Fill-ups screen. The returned element is replaced on every render. */
export function renderFillups(inp: FillupsInput): HTMLElement {
  const offline = inp.loggedIn && inp.botReached === false;
  if (!inp.fillups.length) {
    if (!inp.loggedIn) {
      return h('section', { class: 'ns-empty', 'aria-label': 'Fill-ups' },
        h('p', null, 'Log in on the Weeks page to see your fill-ups.'),
        h('button', { type: 'button', class: 'ns-btn', onclick: inp.openLoads }, 'Open Money'));
    }
    return h('section', { class: 'ns-empty', 'aria-label': 'Fill-ups' },
      addButton(inp),
      h('p', null, offline ? 'The bot could not be reached, and no fill-ups are saved on this device yet.' : 'No fill-ups yet. Tap ⛽ Fill up in your bot to add one.'));
  }
  const synced = savedLabel(inp.syncedAt ?? undefined);
  const note = !inp.loggedIn ? 'Saved on this device. Log in on the Weeks page to check for new ones.'
    : offline ? `The bot could not be reached: these are the fill-ups saved on this device${synced ? ` (last synced ${synced})` : ''}.`
      : synced ? `Saved on this device · last synced ${synced}` : '';

  const current = todayKey(inp.now.getTime());
  const today = current;
  const weeks = fillupWeeks(inp.fillups, current);
  const index = Math.max(0, weeks.findIndex((w) => w.key === (inp.weekKey ?? current)));
  const week = weeks[index]!;
  const t = week.totals;
  const figures = [
    { label: 'Avg price', value: t.avgPrice !== null ? pricePerGal(t.avgPrice) : '—' },
    { label: 'Fill-ups', value: String(t.count) },
    ...(t.savedUsd > 0 ? [{ label: 'Saved', value: whole(t.savedUsd) }] : []),
  ];
  const rows = week.fillups.map((f) => {
    const r: HTMLElement = row({
      title: placeText(f.location), subtitle: `${whenLabel(f, inp.now)}${f.pending ? ' · not sent yet' : ''}`, value: whole(f.totalUsd), valueSub: gal(f.gallons),
      onClick: () => openFillup(f, inp.now, r, inp.onDelete),
    });
    return r;
  });
  return h('section', { class: 'ns-fillups', 'aria-label': 'Fill-ups' },
    addButton(inp),
    // the charts span all weeks, so they sit above the week's stepper (as the net chart does on Finance)
    fillupCharts(inp.fillups, inp.typicalMpg ?? null, inp.now),
    stepper(weeks, index, today, (k) => inp.onWeek?.(k)),
    hero({ caption: 'Fuel bought', value: whole(t.spendUsd), sub: t.count ? `${plural(t.count, 'fill-up')} · ${gal(t.gallons)}` : 'No fill-ups this week', figures }),
    rows.length ? rowGroup(rows, { heading: 'Fill-ups' }) : null,
    note ? h('p', { class: `ns-note fp-sync${offline ? ' fp-offline' : ''}`, role: offline ? 'status' : null }, note) : null);
}
