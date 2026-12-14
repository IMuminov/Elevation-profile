// What the person sees of the sync: "As of 3:40 PM · no connection" when the loads shown are the device's copy, and a
// chip "2 not sent yet" / "1 could not be saved" that opens the list of changes (Try again, Discard).
import type { Load } from '../loads/api';
import type { LoadsService } from '../loads/service';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { openSheet } from '../ui/sheet';
import { chipText, describeChange } from './describe';
import type { Outbox } from './outbox';
import type { Change } from './types';

/** "As of 3:40 PM · no connection", or '' when the data is fresh. */
export function staleLine(s: { stale: boolean; asOf: number | null; phase: string }): string {
  if (!s.stale || s.asOf === null || s.phase === 'updating') return '';
  const t = new Date(s.asOf).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `As of ${t} · no connection`;
}

function changesList(outbox: Outbox, loads: () => readonly Load[], close: () => void): HTMLElement {
  const root = h('div', { class: 'sync-list' });
  const draw = (): void => {
    const q = outbox.changes();
    if (!q.length) { close(); return; }
    root.replaceChildren(...q.map((c: Change) => h('div', { class: 'sync-item', 'data-state': c.state },
      h('div', { class: 'sync-what' }, describeChange(c, loads())),
      h('div', { class: 'sync-state' }, c.state === 'refused' ? `Not saved: ${c.message ?? 'the bot did not accept it'}` : 'Waiting to be sent'),
      c.state === 'refused'
        ? h('div', { class: 'sync-actions' },
          h('button', { type: 'button', class: 'ns-btn', onclick: () => void outbox.retry(c.id) }, 'Try again'),
          c.kind === 'load.text' ? h('button', { type: 'button', class: 'ns-btn', onclick: () => { close(); void editLoadText(c, outbox); } }, 'Edit') : null,
          h('button', { type: 'button', class: 'ns-btn', onclick: () => void outbox.discard(c.id) }, 'Discard'))
        : null)));
  };
  const off = outbox.subscribe(draw);
  draw();
  root.addEventListener('sync-closed', off);
  return root;
}

/** The strip at the top of a page: the stale note and the chip. Hidden while there is nothing to say. */
export function createSyncStrip(outbox: Outbox, svc: Pick<LoadsService, 'status' | 'current' | 'subscribe'>): HTMLElement {
  const note = h('span', { class: 'sync-note', role: 'status' });
  const chip = h('button', { type: 'button', class: 'ns-wait-chip sync-chip' });
  const el = h('div', { class: 'sync-strip', hidden: true }, note, chip);
  const paint = (): void => {
    const line = staleLine(svc.status());
    const c = chipText(outbox.changes());
    note.textContent = line;
    note.hidden = !line;
    chip.hidden = !c;
    if (c) { chip.replaceChildren(icon('clock', 15), h('span', null, c.text)); chip.dataset.warn = String(c.warn); }
    el.hidden = !line && !c;
  };
  chip.addEventListener('click', () => {
    const body = h('div', { class: 'sync-sheet' });
    const sheet = openSheet({ title: 'Changes not sent yet', opener: chip, content: body, onClose: () => body.firstElementChild?.dispatchEvent(new Event('sync-closed')) });
    body.append(changesList(outbox, () => svc.current(), () => sheet.close()));
  });
  outbox.subscribe(paint);
  svc.subscribe(paint);
  paint();
  return el;
}

/** A refused load text goes back into the Add a load sheet, to be corrected and sent again. */
async function editLoadText(c: Change, outbox: Outbox): Promise<void> {
  const b = typeof c.body === 'object' && c.body !== null ? (c.body as { text?: unknown; rate?: unknown }) : {};
  await outbox.discard(c.id);
  const m = await import('../entry/loadSheet');
  m.openLoadSheet({ text: typeof b.text === 'string' ? b.text : '', rate: typeof b.rate === 'number' ? b.rate : null, outbox });
}
