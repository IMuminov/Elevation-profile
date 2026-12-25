// Settings → Night mode (Auto / Day / Night, one sheet) and Colour scheme (a sheet with one swatch row per scheme, and
// Liquid Glass above it (glassGroup.ts) and the classic grade colours switch under it). Design C, owner 2026-12-18.
import { SCHEMES, type SchemeId } from '../config';
import { h } from '../ui/dom';
import { row } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { localTimes, setLocalTimes } from '../util/placeTime';
import { resolveGradeColors, resolveScheme, resolveTheme, resolveThemeChoice, setGradeColors, setScheme, setTheme } from '../util/theme';
import { createGlassGroup } from './glassGroup';
import { setRowValue } from './truckGroup';

/** The tokens a swatch strip shows: page, card, text, accent, ok / warning / problem, then the five grade classes. */
const SWATCH_TOKENS = ['--c-bg', '--c-card', '--c-fg', '--c-primary', '--c-ok', '--c-warn', '--c-bad', '--grade-1', '--grade-2', '--grade-3', '--grade-4', '--grade-5'] as const;

/** One strip of a scheme's colours, day or night: the element carries the scheme's own token set. */
const strip = (id: SchemeId, theme: 'light' | 'dark'): HTMLElement =>
  h('span', { class: 'ns-swatches', 'data-scheme': id, 'data-theme': theme, 'data-grades': 'scheme', 'aria-hidden': 'true' },
    ...SWATCH_TOKENS.map((t) => h('span', { class: 'ns-swatch', style: { background: `var(${t})` } })));

type NightChoice = 'auto' | 'light' | 'dark';
const NIGHT: readonly { id: NightChoice; label: string; note: string; value: string }[] = [
  { id: 'auto', label: 'Match device', note: 'Day or night, as this phone or iPad is set', value: 'Auto' },
  { id: 'light', label: 'Day', note: 'Light colours all the time', value: 'Off' },
  { id: 'dark', label: 'Night', note: 'Darker colours for the cab', value: 'On' },
];

const nightNow = (): NightChoice => (resolveThemeChoice() === 'auto' ? 'auto' : resolveTheme() === 'dark' ? 'dark' : 'light');
const nightValue = (): string => NIGHT.find((n) => n.id === nightNow())?.value ?? 'Auto';

function choices<T extends string>(label: string, items: readonly { id: T; label: string; note?: string }[], current: T, pick: (id: T) => void): HTMLElement {
  return h('div', { class: 'ns-choices', role: 'group', 'aria-label': label },
    ...items.map((it) => h('button', { type: 'button', class: 'ns-choice', 'aria-pressed': String(it.id === current), onclick: () => pick(it.id) },
      h('span', {}, h('strong', {}, it.label), it.note ? h('small', {}, it.note) : null))));
}

export function createNightRow(): HTMLElement {
  const r: HTMLElement = row({
    title: 'Night mode', icon: 'moon', tint: 'indigo', value: nightValue(),
    onClick: () => {
      const sheet = openSheet({
        title: 'Night mode', opener: r,
        content: choices('Night mode', NIGHT, nightNow(), (id) => { setTheme(id); setRowValue(r, nightValue()); sheet.close(); }),
      });
    },
  });
  r.dataset.setting = 'night';
  // the theme can also change elsewhere (the device, the map's button): keep the value honest
  window.addEventListener('ep:theme', () => setRowValue(r, nightValue()));
  return r;
}

const timesNote = (on: boolean): string => (on ? 'Each place’s own time' : 'Off: Eastern time');

/** Local times: Eastern everywhere, or each pickup, delivery, stop and fill-up on its own place's clock (owner, 2026-12-25). */
export function createTimesRow(): HTMLElement {
  const r: HTMLElement = row({
    title: 'Local times', subtitle: timesNote(localTimes()), icon: 'clock', tint: 'sky',
    toggle: {
      checked: localTimes(),
      onChange: (on) => { setLocalTimes(on); const sub = r.querySelector('.ns-row-sub'); if (sub) sub.textContent = timesNote(on); },
    },
  });
  r.dataset.setting = 'times';
  return r;
}

function schemeSheet(opener: HTMLElement, onPick: () => void): void {
  const current = resolveScheme();
  const list = h('div', { class: 'ns-schemes', role: 'group', 'aria-label': 'Colour schemes' });
  const grades = row({
    title: 'Classic grade colours', subtitle: 'Green to red on the hills, in any scheme',
    toggle: { checked: resolveGradeColors() === 'classic', onChange: (on) => setGradeColors(on ? 'classic' : 'scheme') },
  });
  const sheet = openSheet({ title: 'Colour scheme', content: h('div', { class: 'ns-content' }, createGlassGroup(), list, h('div', { class: 'ns-list' }, grades)), opener });
  for (const s of SCHEMES) {
    list.append(h('button', {
      type: 'button', class: 'ns-scheme', 'aria-pressed': String(s.id === current),
      onclick: () => { setScheme(s.id); onPick(); sheet.close(); },
    },
    h('span', { class: 'ns-scheme-text' }, h('strong', {}, s.name), h('span', {}, s.note)),
    h('span', { class: 'ns-scheme-strips' }, strip(s.id, 'light'), strip(s.id, 'dark'))));
  }
}

export function createSchemeRow(): HTMLElement {
  const schemeName = (): string => SCHEMES.find((s) => s.id === resolveScheme())?.name ?? '';
  const r: HTMLElement = row({ title: 'Colour scheme', icon: 'sun', tint: 'orange', value: schemeName(), onClick: () => schemeSheet(r, () => setRowValue(r, schemeName())) });
  r.dataset.setting = 'scheme';
  return r;
}
