// The Trips page's "Recorded" view: days from the Trip Logger phone, imported from files or read from the bot, and
// "Show on map". (The trip timeline, stops and stats come in Parts 4–6.)
import { confirmAction } from '../ui/confirm';
import { TRIP } from '../config';
import { h } from '../ui/dom';
import { isNative } from '../native/bridge';
import { toast } from '../ui/toast';
import { TripBotError } from './botApi';
import { dateLabel, dayRows, detailLabel, whereLabel, type DayRow } from './dayList';
import { importFiles, type PickedFile } from './importFiles';
import type { BotDayInfo } from './parse';
import { showDay } from './shown';
import { tripDays } from './tripDays';
import type { TripStore } from './tripStore';

export interface RecordedViewDeps {
  store: Promise<TripStore>;
  /** Switch to the Map page. */
  showMap(): void;
  showLoads(): void;
  /** Shown as a toast when an import or a bot check finished (they can be started from a row elsewhere). */
  notify?(text: string): void;
}

export interface RecordedView {
  /** The list of days. */
  el: HTMLElement;
  /** The hidden file input behind `pickFiles`; put it in the page (some browsers want it attached). */
  input: HTMLInputElement;
  refresh(): void;
  /** Opens the file picker (CSVs, the Share zip). */
  pickFiles(): void;
  /** Asks the bot for its recorded days (only when logged in). */
  readBot(): Promise<void>;
}

export function createRecordedView(deps: RecordedViewDeps): RecordedView {
  let bot: BotDayInfo[] = [];
  let botNote = '';
  let busy = '';
  let working = false;
  let quiet = false; // a background refresh does not toast
  const status = h('p', { class: 'tr-status', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'tr-list' });
  const input = h('input', { type: 'file', multiple: true, accept: '.csv,.zip,text/csv,application/zip', hidden: true });
  input.addEventListener('change', () => { void importPicked(); });

  // the buttons that start an import or a bot check live above this list (Trips → Recorded) and on the empty Days list
  const el = h('section', { class: 'fp-card tr-card', 'aria-label': 'Recorded days' }, status, list);

  const setStatus = (text: string): void => { status.textContent = text; };

  async function render(): Promise<void> {
    const store = await deps.store;
    const rows = dayRows(await store.list(), bot);
    list.replaceChildren(...(rows.length ? rows.map(row) : [h('p', { class: 'tr-empty' }, 'No recorded days yet.')]));
    setStatus(busy || botNote);
  }

  function row(r: DayRow): HTMLElement {
    // a day with no GPS fixes (motion only) has nothing to draw
    const show = r.points > 0 ? h('button', { type: 'button', class: 'fin-btn fin-primary' }, 'Show on map') : null;
    show?.addEventListener('click', () => { void showRow(r); });
    const remove = r.local ? h('button', { type: 'button', class: 'fin-btn', 'aria-label': `Remove ${dateLabel(r.date)} from this device` }, 'Remove') : null;
    remove?.addEventListener('click', () => {
      confirmAction({
        title: `Remove ${dateLabel(r.date)}?`, message: 'This recorded day is removed from this device. A copy in your bot is not touched.',
        confirmLabel: 'Remove day', danger: true, opener: remove, onConfirm: () => { void removeRow(r); },
      });
    });
    return h('article', { class: 'load-item tr-day', 'aria-label': `Recorded day ${dateLabel(r.date)}`, 'data-key': r.key },
      h('div', { class: 'load-bar tr-row' },
        h('span', { class: 'load-main' },
          h('span', { class: 'load-route' }, dateLabel(r.date)),
          h('span', { class: 'load-times' }, detailLabel(r)),
          h('span', { class: 'load-times tr-where' }, whereLabel(r))),
        h('span', { class: 'tr-buttons' }, show, remove)));
  }

  async function withBusy(text: string, fn: () => Promise<void>): Promise<void> {
    busy = text;
    setStatus(text);
    working = true;
    try { await fn(); } finally {
      busy = '';
      working = false;
      if (botNote && !quiet) deps.notify?.(botNote);
      await render();
    }
  }

  async function importPicked(): Promise<void> {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    const tooBig = files.find((f) => f.size > TRIP.importMaxBytes);
    if (tooBig) { toast(`${tooBig.name} is too large to import.`, { type: 'error' }); return; }
    await withBusy('Importing…', async () => {
      try {
        const picked: PickedFile[] = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
        const r = await importFiles(picked);
        const store = await deps.store;
        await store.save(r.days);
        botNote = `Imported ${r.days.length} day${r.days.length === 1 ? '' : 's'}${r.skipped.length ? ` (skipped ${r.skipped.join(', ')})` : ''}.`;
      } catch (e) {
        botNote = '';
        toast(e instanceof Error ? e.message : 'Those files could not be imported.', { type: 'error' });
      }
    });
  }

  async function readBot(): Promise<void> {
    if (!tripDays.reachable() || working) return;
    await withBusy(isNative() ? 'Asking the phone…' : 'Asking the bot…', async () => {
      try {
        bot = (await tripDays.days()) ?? [];
        const partial = tripDays.problem();
        botNote = partial ?? (bot.length ? '' : isNative() ? 'No recorded days yet.' : 'The bot has no recorded days yet. Check the phone\'s upload address and token.');
        if (partial && !quiet) toast(partial, { type: 'error' });
        if (bot.length && !quiet) deps.notify?.(`${isNative() ? 'Found' : 'The bot has'} ${bot.length} recorded day${bot.length === 1 ? '' : 's'}.`);
      } catch (e) {
        botNote = e instanceof TripBotError && e.kind === 'setup' ? e.message : '';
        if (!quiet && !(e instanceof TripBotError && e.kind === 'setup')) toast(e instanceof Error ? e.message : 'The bot could not be read.', { type: 'error' });
      }
    });
  }

  async function showRow(r: DayRow): Promise<void> {
    const store = await deps.store;
    // the phone's own days can always be read (inside the app); the bot's need the login
    const reach = !!r.bot && (r.bot.source === 'phone' || tripDays.reachable());
    await withBusy(`Loading ${dateLabel(r.date)}…`, async () => {
      try {
        let day = r.local && !(r.botNewer && reach) ? await store.get(r.deviceId, r.date) : null;
        if (!day && reach) {
          day = await tripDays.day(r.date, r.deviceId);
          await store.save([day]);
        }
        if (!day) { toast('That day is not saved on this device. Log in on the Weeks page to read it from the bot.', { type: 'error' }); return; }
        if (!day.points.length) { toast('That day has no GPS fixes to draw.', { type: 'info' }); return; }
        showDay(day);
        deps.showMap();
      } catch (e) {
        toast(e instanceof Error ? e.message : 'That day could not be loaded.', { type: 'error' });
      }
    });
  }

  async function removeRow(r: DayRow): Promise<void> {
    const store = await deps.store;
    await store.remove(r.key);
    await render();
  }

  void deps.store.then((s) => s.subscribe(() => { void render(); }));
  void render();

  return {
    el,
    input,
    pickFiles() { if (!working) input.click(); },
    readBot,
    refresh() {
      void render();
      if (tripDays.reachable()) { quiet = true; void readBot().finally(() => { quiet = false; }); }
    },
  };
}
