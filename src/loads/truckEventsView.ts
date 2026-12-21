// Under the mileage log: "Changed trucks" (another truck picked up: its miles start again, no MPG across it) and "Not in
// the truck" (a rental car to the new truck: that drive is no truck miles, fuel, hours or deadhead). Both are saved in
// the mileage log, so they reach the bot and every device with it.
import { confirmAction } from '../ui/confirm';
import { h } from '../ui/dom';
import { localUndo } from '../ui/undo';
import { addOffTruck, addSwap, removeOffTruck, removeSwap, type MileageStore } from './mileage';

const when = (ts: number): string => new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** A `datetime-local` value (the device's clock) → ms; null when empty or unreadable. */
export const localInputTs = (v: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};
const newId = (p: string): string => `${p}-${Date.now().toString(36)}`;

function deleteButton(label: string, title: string, message: string, run: () => void): HTMLElement {
  return h('button', { type: 'button', class: 'fin-btn', 'aria-label': label, onclick: (ev: MouseEvent) => {
    confirmAction({ title, message, confirmLabel: 'Delete', danger: true, opener: ev.currentTarget as HTMLElement, onConfirm: run });
  } }, 'Delete');
}

export function truckEventsView(store: MileageStore): { el: HTMLElement; render(): void } {
  // ---- changed trucks ----
  const swapAt = h('input', { type: 'datetime-local', id: 'swap-at', class: 'fin-date' }) as HTMLInputElement;
  const swapPlace = h('input', { type: 'text', id: 'swap-place', autocomplete: 'off', placeholder: 'e.g. Las Vegas, NV', class: 'fin-search' }) as HTMLInputElement;
  const swapErr = h('p', { class: 'loads-note', role: 'alert', hidden: true });
  const swapForm = h('form', { class: 'mileage-form' },
    h('label', { for: 'swap-at' }, 'Picked up the other truck'), swapAt,
    h('label', { for: 'swap-place' }, 'Where'), swapPlace,
    h('button', { type: 'submit', class: 'fin-btn fin-primary' }, 'Save truck change'), swapErr);
  swapForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const ts = localInputTs(swapAt.value);
    const fail = (t: string): void => { swapErr.textContent = t; swapErr.hidden = false; };
    if (ts === null) return fail('Pick when the other truck was picked up.');
    if (ts > Date.now()) return fail('That time is in the future.');
    if (!swapPlace.value.trim()) return fail('Type where it was picked up.');
    const r = addSwap(store.get(), { id: newId('s'), ts, place: swapPlace.value }, swapAt.value.slice(0, 10));
    if (!r.ok) return fail(r.error);
    swapErr.hidden = true; swapAt.value = ''; swapPlace.value = '';
    store.set(r.log);
  });

  // ---- not in the truck ----
  const offFrom = h('input', { type: 'datetime-local', id: 'off-from', class: 'fin-date' }) as HTMLInputElement;
  const offTo = h('input', { type: 'datetime-local', id: 'off-to', class: 'fin-date' }) as HTMLInputElement;
  const offNote = h('input', { type: 'text', id: 'off-note', autocomplete: 'off', placeholder: 'e.g. Rental car to the new truck', class: 'fin-search' }) as HTMLInputElement;
  const offErr = h('p', { class: 'loads-note', role: 'alert', hidden: true });
  const offForm = h('form', { class: 'mileage-form' },
    h('label', { for: 'off-from' }, 'From'), offFrom,
    h('label', { for: 'off-to' }, 'To'), offTo,
    h('label', { for: 'off-note' }, 'Note'), offNote,
    h('button', { type: 'submit', class: 'fin-btn fin-primary' }, 'Save'), offErr);
  offForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const fromTs = localInputTs(offFrom.value), toTs = localInputTs(offTo.value);
    const fail = (t: string): void => { offErr.textContent = t; offErr.hidden = false; };
    if (fromTs === null || toTs === null) return fail('Pick both times.');
    const r = addOffTruck(store.get(), { id: newId('o'), fromTs, toTs, note: offNote.value }, Date.now());
    if (!r.ok) return fail(r.error);
    offErr.hidden = true; offFrom.value = ''; offTo.value = ''; offNote.value = '';
    store.set(r.log);
  });

  const swapList = h('div', { class: 'mileage-readings' });
  const offList = h('div', { class: 'mileage-readings' });
  const row = (title: string, sub: string, del: HTMLElement): HTMLElement =>
    h('div', { class: 'mileage-row' }, h('span', { class: 'fin-row-main' }, h('span', { class: 'fin-row-title' }, title), h('span', { class: 'fin-row-sub' }, sub)), del);

  function render(): void {
    const log = store.get();
    swapList.replaceChildren(...(log.swaps.length ? [...log.swaps].reverse().map((s) => row(
      `${when(s.ts)}${s.place ? ` · ${s.place}` : ''}`, 'Another truck from here on: no MPG is measured across this change.',
      deleteButton(`Delete the truck change of ${when(s.ts)}`, 'Delete this truck change?', 'The fill-ups around it are measured as one truck again. The log’s start date stays. You can undo it for a few seconds.',
        () => { const before = store.get(); store.set(removeSwap(before, s.id)); localUndo('Truck change deleted', 'Truck change kept', () => store.set(before)); }),
    )) : [h('p', { class: 'fin-hint' }, 'None.')]));
    offList.replaceChildren(...(log.offTruck.length ? [...log.offTruck].reverse().map((o) => row(
      `${when(o.fromTs)} → ${when(o.toTs)}`, o.note || 'Not in the truck',
      deleteButton(`Delete the time not in the truck from ${when(o.fromTs)}`, 'Delete this time?', 'What the phone recorded then counts as the truck’s driving again. You can undo it for a few seconds.',
        () => { const before = store.get(); store.set(removeOffTruck(before, o.id)); localUndo('Deleted', 'Kept', () => store.set(before)); }),
    )) : [h('p', { class: 'fin-hint' }, 'None.')]));
  }
  render();
  const el = h('div', { class: 'truck-events' },
    h('h3', { class: 'fin-day' }, 'Changed trucks'),
    h('p', { class: 'fin-hint' }, 'When you switch to another truck: the miles since pickup start again there, and the fuel economy is never measured across the change.'),
    swapList, swapForm,
    h('h3', { class: 'fin-day' }, 'Not in the truck'),
    h('p', { class: 'fin-hint' }, 'A drive in another vehicle, like a rental car to pick up a truck. What the phone recorded then does not count: no truck miles, deadhead, fuel or driving hours.'),
    offList, offForm);
  return { el, render };
}
