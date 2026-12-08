import { formatCoords, parseCoordinateQuery, parseZipQuery, searchPlaces, type Place } from '../geocode/photon';
import type { LngLat } from '../types';
import { debounce } from '../util/debounce';
import { addRecent, loadRecent } from '../state/recent';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { toast } from './toast';

export interface SearchBoxOptions {
  label: string;
  placeholder: string;
  role: 'start' | 'via' | 'end';
  getNear?: () => LngLat | undefined;
  onSelect(place: Place): void;
  onClear(): void;
  onPickOnMap(): void;
  onUseMyLocation?: () => void;
  onRemove?: () => void;
}

export interface SearchBox {
  el: HTMLElement;
  input: HTMLInputElement;
  setValue(label: string): void;
  focus(): void;
  setLoading(loading: boolean): void;
}

let uid = 0;

export function createSearchBox(opts: SearchBoxOptions): SearchBox {
  const id = `sb${++uid}`;
  const input = h('input', {
    type: 'text',
    id: `${id}-input`,
    placeholder: opts.placeholder,
    autocomplete: 'off',
    role: 'combobox',
    'aria-expanded': 'false',
    'aria-controls': `${id}-list`,
    'aria-autocomplete': 'list',
    enterkeyhint: 'search',
  });
  const list = h('ul', { id: `${id}-list`, class: 'sb-list', role: 'listbox', hidden: true });
  let items: Place[] = [];
  let active = -1;
  let ctl: AbortController | null = null;

  const btn = (name: IconName, title: string, onclick: () => void, cls = '') =>
    h(
      'button',
      { type: 'button', class: `sb-btn ${cls}`.trim(), title, 'aria-label': title, onclick },
      icon(name),
    );

  const setLoading = (loading: boolean) => root.classList.toggle('loading', loading);

  const close = () => {
    list.hidden = true;
    list.replaceChildren();
    items = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const highlight = (i: number) => {
    active = i;
    [...list.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) input.setAttribute('aria-activedescendant', `${id}-opt-${i}`);
    else input.removeAttribute('aria-activedescendant');
  };

  let showingRecent = false;
  const choose = (p: Place) => {
    // a search still in flight must not reopen the list after a choice was made
    search.cancel();
    ctl?.abort();
    setLoading(false);
    input.value = p.label;
    close();
    addRecent(p);
    opts.onSelect(p);
  };

  const render = (places: Place[], recent = false) => {
    showingRecent = recent;
    items = places;
    list.replaceChildren(
      ...places.map((p, i) =>
        h(
          'li',
          {
            id: `${id}-opt-${i}`,
            role: 'option',
            'aria-selected': 'false',
            // mousedown fires before the input blur that would close the list
            onmousedown: (e: Event) => {
              e.preventDefault();
              choose(p);
            },
          },
          p.label,
        ),
      ),
    );
    list.hidden = places.length === 0;
    input.setAttribute('aria-expanded', String(places.length > 0));
    active = -1;
  };

  const search = debounce(async (q: string) => {
    ctl?.abort();
    ctl = new AbortController();
    setLoading(true);
    try {
      render(await searchPlaces(q, { near: opts.getNear?.(), signal: ctl.signal }));
      if (items.length === 0) {
        list.hidden = false;
        list.replaceChildren(h('li', { class: 'sb-empty', role: 'presentation' }, 'No US results'));
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      console.warn('search failed', err);
      toast('Search failed — check your connection', { type: 'error' });
      close();
    } finally {
      setLoading(false);
    }
  }, 250);

  input.addEventListener('input', () => {
    const q = input.value.trim();
    search.cancel();
    ctl?.abort();
    // recent places shown on focus no longer match once the driver types
    if (showingRecent) close();
    if (q === '') {
      close();
      opts.onClear();
      return;
    }
    const coord = parseCoordinateQuery(q);
    if (coord) {
      render([{ label: `📍 ${formatCoords(coord)}`, lngLat: coord, kind: 'coordinates' }]);
      return;
    }
    if (q.length < 3 && !parseZipQuery(q)) return close();
    search(q);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      highlight((active + 1) % items.length);
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      highlight((active - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      const p = items[active >= 0 ? active : 0];
      if (p) {
        e.preventDefault();
        choose(p);
      }
    } else if (e.key === 'Escape') close();
  });
  input.addEventListener('focus', () => {
    if (input.value.trim() === '') render(loadRecent(), true);
  });
  input.addEventListener('blur', () => setTimeout(close, 120));

  const buttons = h(
    'div',
    { class: 'sb-btns' },
    opts.onUseMyLocation ? btn('locate', 'Use my location', opts.onUseMyLocation) : null,
    btn('pin', 'Pick on map', opts.onPickOnMap),
    btn('x', opts.onRemove ? 'Remove stop' : 'Clear', () => {
      input.value = '';
      close();
      if (opts.onRemove) opts.onRemove();
      else opts.onClear();
    }),
  );
  const root = h(
    'div',
    { class: `sb sb-${opts.role}` },
    h('label', { for: `${id}-input`, class: 'sb-label' }, opts.label),
    h('div', { class: 'sb-row' }, h('span', { class: 'sb-dot', 'aria-hidden': 'true' }), input, buttons),
    list,
  );
  return {
    el: root,
    input,
    setValue: (label) => {
      input.value = label;
    },
    focus: () => input.focus(),
    setLoading,
  };
}
