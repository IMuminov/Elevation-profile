import { h } from './dom';
import { readSegment, writeSegment } from './nativeLogic';

export interface SegmentItem<T extends string> {
  id: T;
  label: string;
}

export interface Segmented<T extends string> {
  /** The sticky wrapper to place under the title. */
  el: HTMLElement;
  value(): T;
  set(id: T, notify?: boolean): void;
}

export interface SegmentedOptions<T extends string> {
  items: readonly SegmentItem<T>[];
  /** Accessible name of the tab list. */
  label: string;
  /** Remembered under this key (per page) in localStorage; omit to not remember. */
  key?: string;
  initial?: T;
  onChange?(id: T): void;
  storage?: Storage | null;
}

const safeStorage = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

/** One compact row of tabs (36-40 px control in a 44 px hit area). Arrow keys move between tabs; the value is remembered. */
export function createSegmented<T extends string>(o: SegmentedOptions<T>): Segmented<T> {
  const storage = o.storage === undefined ? safeStorage() : o.storage;
  const ids = o.items.map((i) => i.id);
  let value: T = o.key ? readSegment(storage, o.key, ids, o.initial ?? ids[0]!) : (o.initial ?? ids[0]!);
  const tabs = new Map<T, HTMLButtonElement>();
  for (const it of o.items) {
    const b = h('button', { type: 'button', class: 'ns-seg-tab', role: 'tab', 'data-seg': it.id, onclick: () => set(it.id, true) }, h('span', {}, it.label));
    tabs.set(it.id, b);
  }
  const list = h('div', { class: 'ns-seg', role: 'tablist', 'aria-label': o.label }, ...tabs.values());
  const el = h('div', { class: 'ns-seg-wrap' }, list);

  /** The thumb goes under the chosen tab (native.css): the tabs may have different widths. */
  function place(): void {
    const at = tabs.get(value)?.firstElementChild;
    if (!(at instanceof HTMLElement) || !at.offsetWidth) return; // not on screen yet: the observer places it
    const first = !list.dataset.thumb;
    for (const [k, v] of [['x', at.offsetLeft], ['y', at.offsetTop], ['w', at.offsetWidth], ['h', at.offsetHeight]] as const) list.style.setProperty(`--seg-${k}`, `${v}px`);
    // the first time it is simply there
    if (first) requestAnimationFrame(() => { list.dataset.thumb = 'on'; });
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(place).observe(list);
  function paint(): void {
    place();
    for (const [id, b] of tabs) {
      b.setAttribute('aria-selected', String(id === value));
      b.tabIndex = id === value ? 0 : -1;
    }
  }
  function set(id: T, notify = false): void {
    if (!tabs.has(id)) return;
    const changed = id !== value;
    value = id;
    paint();
    if (o.key) writeSegment(storage, o.key, id);
    if (changed || notify) o.onChange?.(id);
  }
  list.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = ids[(ids.indexOf(value) + step + ids.length) % ids.length]!;
    set(next, true);
    tabs.get(next)?.focus();
  });
  paint();
  return { el, value: () => value, set };
}
