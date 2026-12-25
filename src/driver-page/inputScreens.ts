// What the owner types: the five tightness numbers and the date to learn from. No number is filled in by the app.
import { BAND_KEYS, createBandStore } from '../driver/bands';
import { validDate } from '../driver/prefs';
import type { BandLimits } from '../driver/types';
import { h } from '../ui/dom';
import { openSheet } from '../ui/sheet';
import type { Stack } from '../ui/stack';
import { content, line } from './parts';

const FIELDS: Record<keyof BandLimits, { label: string; hint: string }> = {
  floor: { label: 'Not possible under', hint: 'Fewer hours than this cannot be done.' },
  veryTight: { label: 'Very tight up to', hint: '' },
  tight: { label: 'Tight up to', hint: 'Above this it is normal.' },
  relaxed: { label: 'Relaxed from', hint: '' },
  open: { label: 'Open from', hint: 'This many hours or more: plenty of time.' },
};

export function openScaleScreen(stack: Stack, changed: () => void, storage: Storage = localStorage): void {
  const store = createBandStore(storage);
  const now = store.get();
  const inputs = BAND_KEYS.map((k) => h('input', { class: 'ns-input', id: `hb-${k}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: now ? String(now[k]) : '' }));
  const message = h('p', { class: 'hb-error', role: 'alert' });
  const save = (): void => {
    const r = store.set(Object.fromEntries(BAND_KEYS.map((k, i) => { const text = inputs[i]!.value.trim().replace(',', '.'); return [k, text === '' ? null : Number(text)]; })));
    message.textContent = r.ok ? '' : r.message;
    if (r.ok) { changed(); stack.pop(); }
  };
  const fields = BAND_KEYS.map((k, i) => h('div', { class: 'ns-field' }, h('label', { for: `hb-${k}` }, FIELDS[k].label), inputs[i]!,
    FIELDS[k].hint ? h('span', { class: 'ns-field-hint' }, FIELDS[k].hint) : null));
  const form = h('form', { class: 'hb-form', novalidate: true, onsubmit: (e: Event) => { e.preventDefault(); save(); } }, ...fields, message,
    h('button', { type: 'submit', class: 'ns-btn ns-btn-primary' }, 'Save numbers'),
    now ? h('button', { type: 'button', class: 'ns-btn ns-btn-danger', onclick: () => { store.clear(); changed(); stack.pop(); } }, 'Remove my numbers') : null);
  stack.push({
    title: 'Tightness numbers', backLabel: 'Habits',
    content: content(line('How many hours a load gives you for every 1,000 miles. Type five numbers, each bigger than the one before it.', 'ns-note'), form),
  });
}

export function openLearnFrom(opener: HTMLElement, current: string | null, pick: (date: string | null) => void): void {
  const input = h('input', { class: 'ns-input', id: 'hb-from', type: 'date', value: current ?? '' });
  const sheet = openSheet({
    title: 'Learn from', opener,
    content: h('form', { class: 'ns-demo-actions', novalidate: true, onsubmit: (e: Event) => { e.preventDefault(); pick(validDate(input.value) ? input.value : null); sheet.close(); } },
      h('div', { class: 'ns-field' }, h('label', { for: 'hb-from' }, 'Count only loads finished on or after'), input),
      h('button', { type: 'submit', class: 'ns-btn ns-btn-primary' }, 'Save'),
      h('button', { type: 'button', class: 'ns-btn', onclick: () => { pick(null); sheet.close(); } }, 'Use everything')),
  });
}
