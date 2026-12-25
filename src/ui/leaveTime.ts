// "Leave" on the Route card: when the planned trip starts. The weather on each route, the arrival, the tolls and the
// fuel are worked out for it (src/tolls/leave.ts). Empty means now. Hidden while driving: the truck has left, so
// starting to drive also puts it back to now.
import type { Store } from '../state/store';
import type { TollStore } from '../tolls/state';
import { h } from './dom';

const pad = (n: number): string => String(n).padStart(2, '0');
/** A `datetime-local` value in the device's zone. */
export function toLocalInput(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function createLeaveTime(store: Store, tolls: TollStore, now: () => number = Date.now): HTMLElement {
  const set = (departure: number | null): void => {
    const { settings } = tolls.get();
    if (settings.departure !== departure) tolls.set({ settings: { ...settings, departure } });
  };
  const input = h('input', { type: 'datetime-local', id: 'rc-leave', class: 'rc-leave-input' });
  input.addEventListener('change', () => {
    const t = input.value ? new Date(input.value).getTime() : NaN;
    set(Number.isFinite(t) ? t : null);
    draw();
  });
  const nowBtn = h('button', { type: 'button', class: 'rc-leave-now', onclick: () => { input.value = ''; set(null); draw(); } }, 'Now');
  const note = h('p', { class: 'rc-note', role: 'status' });
  const el = h('div', { class: 'rc-leave', role: 'group', 'aria-label': 'Leave time' },
    h('label', { for: 'rc-leave' }, 'Leave'), input, nowBtn, note);
  let shown: number | null = null;
  function draw(): void {
    const t = tolls.get().settings.departure;
    el.hidden = store.get().liveMode !== 'off';
    // only when it changed elsewhere: writing it back would interrupt someone typing
    if (t !== shown) {
      shown = t;
      const want = t === null ? '' : toLocalInput(t);
      if (input.value !== want) input.value = want;
    }
    nowBtn.setAttribute('aria-pressed', String(t === null));
    const text = t === null ? 'Leaving now. Set a time to plan a later start.'
      : t < now() ? 'That time has passed, so the trip is worked out as leaving now.'
        : 'Weather, arrival, tolls and fuel are worked out for this time.';
    if (note.textContent !== text) note.textContent = text;
  }
  tolls.subscribe(draw);
  store.subscribe(['liveMode', 'routes'], () => {
    if (store.get().liveMode !== 'off') set(null);
    draw();
  });
  draw();
  return el;
}
