// The Fuel page's "Recorded" view: days from the Trip Logger phone, imported from files or read from the bot, and
// "Show on map". (The trip timeline, stops and stats come in Parts 4–6.)
import { TRIP } from '../config';
import { loadAuth } from '../loads/auth';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import { fetchBotDay, fetchBotDays, TripBotError } from './botApi';
import { dateLabel, dayRows, detailLabel, whereLabel, type DayRow } from './dayList';
import { importFiles, type PickedFile } from './importFiles';
import type { BotDayInfo } from './parse';
import { showDay } from './shown';
import type { TripStore } from './tripStore';

export interface RecordedViewDeps {
  store: Promise<TripStore>;
  /** Switch to the Map page. */
  showMap(): void;
  showLoads(): void;
}

export interface RecordedView { el: HTMLElement; refresh(): void }

const title = (text: string) => h('h2', { class: 'fp-card-title' }, text);

export function createRecordedView(deps: RecordedViewDeps): RecordedView {
  let bot: BotDayInfo[] = [];
  let botNote = '';
  let busy = '';
  const status = h('p', { class: 'tr-status', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'tr-list' });
  const input = h('input', { type: 'file', multiple: true, accept: '.csv,.zip,text/csv,application/zip', hidden: true });
  const importBtn = h('button', { type: 'button', class: 'fin-btn' }, 'Import files…');
  const botBtn = h('button', { type: 'button', class: 'fin-btn' }, 'Check the bot');
  importBtn.addEventListener('click', () => input.click());
  botBtn.addEventListener('click', () => { void readBot(); });
  input.addEventListener('change', () => { void importPicked(); });

  const el = h('section', { class: 'fp-card tr-card', 'aria-label': 'Recorded days' },
    title('Recorded days'),
    h('p', { class: 'tr-hint' }, 'Days recorded by the Trip Logger phone: read from the bot, or imported from exported files (the CSVs or the Share zip). Saved on this device.'),
    h('div', { class: 'tr-actions' }, importBtn, botBtn, input),
    status, list);

  const setStatus = (text: string): void => { status.textContent = text; };

  async function render(): Promise<void> {
    const store = await deps.store;
    const rows = dayRows(await store.list(), bot);
    list.replaceChildren(...(rows.length ? rows.map(row) : [h('p', { class: 'tr-empty' }, 'No recorded days yet.')]));
    botBtn.hidden = !loadAuth();
    setStatus(busy || botNote);
  }

  function row(r: DayRow): HTMLElement {
    // a day with no GPS fixes (motion only) has nothing to draw
    const show = r.points > 0 ? h('button', { type: 'button', class: 'fin-btn fin-primary' }, 'Show on map') : null;
    show?.addEventListener('click', () => { void showRow(r); });
    const remove = r.local ? h('button', { type: 'button', class: 'fin-btn', 'aria-label': `Remove ${dateLabel(r.date)} from this device` }, 'Remove') : null;
    remove?.addEventListener('click', () => { void removeRow(r); });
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
    for (const b of [importBtn, botBtn]) b.disabled = true;
    try { await fn(); } finally {
      busy = '';
      for (const b of [importBtn, botBtn]) b.disabled = false;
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
    const auth = loadAuth();
    if (!auth) return;
    await withBusy('Asking the bot…', async () => {
      try {
        bot = await fetchBotDays(auth);
        botNote = bot.length ? '' : 'The bot has no recorded days yet. Check the phone\'s upload address and token.';
      } catch (e) {
        botNote = e instanceof TripBotError && e.kind === 'setup' ? e.message : '';
        if (!(e instanceof TripBotError && e.kind === 'setup')) toast(e instanceof Error ? e.message : 'The bot could not be read.', { type: 'error' });
      }
    });
  }

  async function showRow(r: DayRow): Promise<void> {
    const store = await deps.store;
    const auth = loadAuth();
    await withBusy(`Loading ${dateLabel(r.date)}…`, async () => {
      try {
        let day = r.local && !(r.botNewer && auth) ? await store.get(r.deviceId, r.date) : null;
        if (!day && auth && r.bot) {
          day = await fetchBotDay(auth, r.date, { device: r.deviceId });
          await store.save([day]);
        }
        if (!day) { toast('That day is not saved on this device. Log in on the Loads page to read it from the bot.', { type: 'error' }); return; }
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
    refresh() {
      void render();
      if (loadAuth()) void readBot();
    },
  };
}
