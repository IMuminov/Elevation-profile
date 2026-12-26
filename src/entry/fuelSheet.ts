// "Fill up": the sheet that adds a diesel fill-up in a few taps (phases/10). It checks the form (fuelForm.ts), finds
// "Here" when saving, and hands the change to the outbox, which shows it at once and sends it when it can.
import '../styles/loads.css'; // the form's classes: Today opens this before Weeks or Settings loads them
import { ENTRY } from '../config';
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { saveWithUndo, type UndoOutbox } from '../ui/undo';
import { checkFuel, fuelBody, totalLine, wallOf, type FuelErrors } from './fuelForm';
import { createGaugeSlider } from './gaugeSlider';
import { browserHere, type HereFinder } from './geo';

const LAST_PRICE_KEY = 'ep:entry:last-price';
let seq = 0;

export interface FuelSheetOptions {
  opener?: HTMLElement | null;
  outbox?: UndoOutbox;
  here?: HereFinder;
  now?(): Date;
  uuid?(): string;
  online?(): boolean;
}

const lastPrice = (): string => { try { return localStorage.getItem(LAST_PRICE_KEY) ?? ''; } catch { return ''; } };
const rememberPrice = (p: number): void => { try { localStorage.setItem(LAST_PRICE_KEY, String(p)); } catch { /* storage unavailable */ } };

export function openFuelSheet(o: FuelSheetOptions = {}): SheetHandle {
  const n = ++seq;
  const now = o.now ?? (() => new Date());
  const outbox = o.outbox ?? sharedOutbox();
  const here = o.here ?? browserHere;
  const field = (name: string, label: string, attrs: Record<string, string> = {}): { input: HTMLInputElement; wrap: HTMLElement; err: HTMLElement } => {
    const input = h('input', { id: `en-fuel-${name}-${n}`, class: 'ns-input en-input', name, type: 'text', autocomplete: 'off', ...attrs });
    const err = h('p', { class: 'ns-form-error en-error', id: `en-fuel-${name}-err-${n}` });
    input.setAttribute('aria-describedby', err.id);
    return { input, err, wrap: h('div', { class: 'ns-field' }, h('label', { for: input.id }, label), input, err) };
  };
  const gauge = createGaugeSlider(`en-fuel-gauge-${n}`);
  const gallons = field('gallons', 'Gallons', { inputmode: 'decimal', placeholder: 'for example 112.4' });
  const price = field('price', 'Price per gallon (after the discount)', { inputmode: 'decimal', placeholder: lastPrice() || 'for example 3.459' });
  const miles = field('tripMiles', 'Trip miles', { inputmode: 'decimal', placeholder: 'optional' });
  const engine = field('engineHours', 'Engine hours', { inputmode: 'numeric', placeholder: 'optional, like 12:34' });
  const partial = h('input', { id: `en-fuel-partial-${n}`, type: 'checkbox', class: 'en-check', name: 'partial' });
  const total = h('p', { class: 'en-total', role: 'status', 'aria-live': 'polite' });
  const updateTotal = (): void => { total.textContent = totalLine(gallons.input.value, price.input.value); };
  gallons.input.addEventListener('input', updateTotal);
  price.input.addEventListener('input', updateTotal);

  // When: Now (default) or a date and time
  let whenMode: 'now' | 'pick' = 'now';
  const d0 = now();
  const date = h('input', { id: `en-fuel-date-${n}`, class: 'ns-input en-input', type: 'date', name: 'date', value: wallOf(d0).slice(0, 10), 'aria-label': 'Date' });
  const time = h('input', { id: `en-fuel-time-${n}`, class: 'ns-input en-input', type: 'time', name: 'time', value: wallOf(d0).slice(11), 'aria-label': 'Time' });
  const whenPick = h('div', { class: 'en-pair', hidden: true }, date, time,
    h('p', { class: 'en-hint en-pair-wide' }, 'The time where you filled up.'));
  const whenErr = h('p', { class: 'ns-form-error en-error' });
  // Where: Here (default) or a typed city / ZIP
  let placeMode: 'here' | 'text' = 'here';
  const placeText = field('place', 'City or ZIP', { placeholder: 'for example Dallas, TX or 75201' });
  placeText.wrap.hidden = true;

  const choice = (label: string, onPick: () => void, pressed: boolean): HTMLButtonElement =>
    h('button', { type: 'button', class: 'en-choice', 'aria-pressed': String(pressed), onclick: onPick }, label);
  const pair = (a: HTMLButtonElement, b: HTMLButtonElement): HTMLElement => h('div', { class: 'en-choices', role: 'group' }, a, b);
  const nowBtn: HTMLButtonElement = choice('Now', () => setWhen('now'), true);
  const pickBtn: HTMLButtonElement = choice('Pick a time', () => setWhen('pick'), false);
  const hereBtn: HTMLButtonElement = choice('Here', () => setPlace('here'), true);
  const typeBtn: HTMLButtonElement = choice('A city or ZIP', () => setPlace('text'), false);
  const setWhen = (m: 'now' | 'pick'): void => { whenMode = m; nowBtn.setAttribute('aria-pressed', String(m === 'now')); pickBtn.setAttribute('aria-pressed', String(m === 'pick')); whenPick.hidden = m === 'now'; };
  const setPlace = (m: 'here' | 'text'): void => { placeMode = m; hereBtn.setAttribute('aria-pressed', String(m === 'here')); typeBtn.setAttribute('aria-pressed', String(m === 'text')); placeText.wrap.hidden = m === 'here'; if (m === 'text') placeText.input.focus(); };

  const formErr = h('p', { class: 'ns-form-error en-error', role: 'alert' });
  const save = h('button', { type: 'submit', class: 'ns-btn ns-btn-primary en-btn' }, 'Save');
  let sheet: SheetHandle | null = null;
  const cancel = h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => sheet?.close() }, 'Cancel');
  const form = h('form', { class: 'ns-form en-form', novalidate: true },
    gauge.el,
    gallons.wrap,
    h('label', { class: 'en-switch', for: partial.id }, partial, h('span', null, 'Tank not filled up')),
    price.wrap, total,
    h('div', { class: 'en-pair' }, miles.wrap, engine.wrap),
    h('div', { class: 'ns-field', role: 'group', 'aria-labelledby': `en-fuel-when-${n}` },
      h('span', { class: 'wk-field-label', id: `en-fuel-when-${n}` }, 'When'), pair(nowBtn, pickBtn), whenPick, whenErr),
    h('div', { class: 'ns-field', role: 'group', 'aria-labelledby': `en-fuel-where-${n}` },
      h('span', { class: 'wk-field-label', id: `en-fuel-where-${n}` }, 'Where'), pair(hereBtn, typeBtn), placeText.wrap),
    formErr,
    h('div', { class: 'ns-form-actions' }, cancel, save));

  const show = (e: FuelErrors): void => {
    gallons.err.textContent = e.gallons ?? ''; price.err.textContent = e.price ?? ''; miles.err.textContent = e.tripMiles ?? '';
    engine.err.textContent = e.engineHours ?? ''; whenErr.textContent = e.when ?? ''; placeText.err.textContent = e.place ?? '';
    const first = e.gallons ? gallons.input : e.price ? price.input : e.tripMiles ? miles.input : e.engineHours ? engine.input : e.place ? placeText.input : null;
    first?.focus();
  };

  let busy = false;
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (busy) return;
    formErr.textContent = '';
    const r = checkFuel({
      gauge: gauge.value(), gallons: gallons.input.value, partial: partial.checked, price: price.input.value,
      tripMiles: miles.input.value, engineHours: engine.input.value,
      when: whenMode === 'now' ? 'now' : { date: date.value, time: time.value },
      place: placeMode === 'here' ? 'here' : { text: placeText.input.value },
    }, ENTRY.fuel, now());
    show(r.ok ? {} : r.errors);
    if (!r.ok) return;
    busy = true; save.disabled = true;
    const f = r.fields;
    const pressedAt = now().toISOString(); // finding the place, or being offline, may take a while
    void (async () => {
      let place: { text: string } | { lat: number; lng: number } | null = f.place === 'here' ? null : f.place;
      if (f.place === 'here') {
        save.textContent = 'Finding where you are…';
        const p = await here(ENTRY.fuel.geoTimeoutMs);
        if (!p) {
          // keep everything typed: ask for a city or ZIP instead
          busy = false; save.disabled = false; save.textContent = 'Save';
          setPlace('text');
          placeText.err.textContent = 'The phone could not tell where you are. Type a city or ZIP.';
          return;
        }
        place = p;
      }
      if (!place) return;
      const id = (o.uuid ?? (() => crypto.randomUUID()))();
      const offline = o.online ? !o.online() : typeof navigator !== 'undefined' && navigator.onLine === false;
      await saveWithUndo(outbox, {
        kind: 'fuelup.add', path: '/fuelups', body: fuelBody(id, f, place, pressedAt),
        message: offline ? 'Fill-up saved on this phone. It will be sent when there is a connection.' : 'Fill-up saved',
        undone: 'Fill-up not saved',
      });
      rememberPrice(f.pricePerGal);
      sheet?.close();
    })();
  });

  // no field takes the focus: the phone's keyboard would cover the gauge, which comes first
  sheet = openSheet({ title: 'Fill up', opener: o.opener ?? null, content: form });
  return sheet;
}
