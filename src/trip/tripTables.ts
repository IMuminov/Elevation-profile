// The Trips view's fill-up intervals table and detention blocks.
import { TRIP } from '../config';
import { engineClock, fillupZone, type Fillup } from '../fuel/fillups';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import type { Detention, FillupInterval } from './link';
import { fmtDayClock, fmtDur } from './tripFormat';

const title = (text: string) => h('h2', { class: 'fp-card-title' }, text);
const miles = (v: number | null): string => (v === null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 0 }));

export const INTERVALS_NOTE = 'Measured: the gallons are the later fill-up\'s (a partial fill-up\'s gallons are added to the next full one); trip miles are the dash trip counter you read at the later fill-up (reset at every fill-up), corrected to milepost miles for the truck you drove (until Dec 19, 2026 × 33 / 34.5, that dash read 4.35 % high; since then × 106 / 105.1, this dash reads 0.85 % low; a reading worked out on a map is used as is); engine hours are the dash trip engine hours, idle is what driving does not explain; GPS miles are from the track while moving. Track coverage is GPS miles ÷ trip miles (the trip miles are taken as fact), or the share of the time with track when no trip miles were entered.';
export const DETENTION_NOTE = `Measured: arrival and departure are the first and last GPS fixes at the place. Time on site counts from arrival; the free time is ${TRIP.link.detentionFreeH} hours.`;

export function renderIntervals(intervals: readonly FillupInterval[], fills: readonly Fillup[], tz: string | null, o: { compact?: boolean } = {}): HTMLElement {
  const byId = new Map(fills.map((f) => [f.id, f]));
  const cell = (label: string, cls: string, ...kids: Array<Node | string | null>) => h('td', { 'data-label': label, class: `tr-iv-${cls}` }, ...kids);
  const rows = intervals.map((i) => {
    const to = byId.get(i.toFillupId);
    const approx = i.flags.some((f) => f.kind === 'time-approximate');
    const check = i.usable
      ? h('span', { class: 'tr-usable' }, '✓ Usable for calibration')
      : h('span', { class: 'tr-notused' }, h('b', null, 'Not used'), i.flags.map((f) => h('span', { class: 'tr-flag' }, `⚑ ${f.message}`)));
    return h('tr', { class: i.usable ? 'tr-ok' : '' },
      cell('Fill-ups', 'when', `${fmtDayClock(i.fromTs, fillupZone(byId.get(i.fromFillupId), tz))}${approx ? ' (date only)' : ''} → ${fmtDayClock(i.toTs, fillupZone(to, tz))}`, to?.location.label ? h('span', { class: 'tr-meta' }, to.location.label) : null),
      cell('Gallons', 'kv', i.gallonsMeasured.toFixed(1)),
      cell('Trip miles', 'kv', miles(i.milesOdometer)),
      cell('GPS miles', 'kv', miles(i.milesGps)),
      cell('Track coverage', 'kv', `${Math.round(i.coverage * 100)} %`),
      cell('Engine hours', 'kv', i.engineMinutes === null ? '—' : i.engineTime
        ? h('span', null, engineClock(i.engineMinutes), h('span', { class: 'tr-meta' }, `${Math.round((i.engineTime.idleS / i.engineTime.engineS) * 100)} % idle`))
        : engineClock(i.engineMinutes)),
      cell('Measured MPG', 'mpg', i.mpg === null ? '—' : h('span', null, h('b', null, i.mpg.toFixed(2)), h('span', { class: 'tr-meta' }, i.mpgSource === 'odometer' ? 'gallons ÷ trip miles' : 'gallons ÷ GPS miles'))),
      cell('Check', 'check', check));
  });
  const head = ['Fill-ups', 'Gallons', 'Trip miles', 'GPS miles', 'Track coverage', 'Engine hours', 'Measured MPG', 'Check'];
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Fill-up intervals' },
    title('Fill-up intervals'),
    o.compact ? null : h('p', { class: 'tr-hint' }, INTERVALS_NOTE),
    rows.length
      // The wrapper is a size container: in a column narrower than 640 px (a phone, a pushed screen) each row is drawn as a card (trips.css).
      ? h('div', { class: 'tr-ivl' }, h('table', { class: 'tr-table' }, h('thead', null, h('tr', null, head.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', null, rows)))
      : h('p', { class: 'tr-empty' }, 'No two fill-ups fall within these days yet. Log fill-ups in the bot, or pick more days.'));
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function block(d: Detention, copy: (t: string) => Promise<boolean>): HTMLElement {
  const pre = h('pre', { class: 'tr-pre' }, d.text);
  const btn = h('button', { type: 'button', class: 'fin-btn fin-primary', 'aria-label': `Copy the ${d.kind} detention text for ${d.label}` }, 'Copy');
  btn.addEventListener('click', () => {
    void copy(d.text).then((ok) => {
      if (ok) toast('Copied.', { type: 'success' });
      else {
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(pre);
        sel?.removeAllRanges();
        sel?.addRange(range);
        toast('Could not copy automatically. The text is selected: copy it by hand.', { type: 'error' });
      }
    });
  });
  const owed = d.detentionS > 0;
  return h('article', { class: 'tr-detention', 'aria-label': `${d.kind === 'pickup' ? 'Pickup' : 'Delivery'} ${d.label}` },
    h('div', { class: 'tr-det-head' },
      h('strong', null, `${d.kind === 'pickup' ? 'Pickup' : 'Delivery'} · ${d.label}${d.loadNo ? ` · load ${d.loadNo}` : ''}`),
      h('span', { class: owed ? 'tr-det-owed' : 'tr-meta' }, owed ? `Detention ${fmtDur(d.detentionS)}` : `On site ${fmtDur(d.onSiteS)}: within free time`)),
    pre, btn);
}

export function renderDetentions(list: readonly Detention[], copy: (t: string) => Promise<boolean> = copyText, o: { compact?: boolean } = {}): HTMLElement {
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Detention' },
    title('Detention'),
    o.compact ? null : h('p', { class: 'tr-hint' }, DETENTION_NOTE),
    list.length ? list.map((d) => block(d, copy)) : h('p', { class: 'tr-empty' }, 'No pickup or delivery of a saved load was found in these days. Log in on the Weeks page so the loads can be matched.'));
}
