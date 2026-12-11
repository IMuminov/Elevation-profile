import { TOLL_DEFAULTS } from '../config';
import { basisText } from '../fuel/dieselPrice';
import { currentDieselPrice, onDieselPriceChange } from '../fuel/currentPrice';
import type { TollSettings, TollStore } from '../tolls/state';
import { h } from './dom';

const AGENCIES: Array<[string, string]> = [
  ['other', 'Other / not NJ'],
  ['NJ', 'New Jersey (NJ E-ZPass)'],
  ['PA', 'Pennsylvania'],
  ['OH', 'Ohio'],
  ['NY', 'New York'],
];

const pad = (n: number) => String(n).padStart(2, '0');
/** `datetime-local` value in the device's zone. */
export function toLocalInput(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Vehicle, payment and fuel inputs for the toll comparison. Every change re-prices the routes. */
export function createTollInputs(tolls: TollStore): HTMLElement {
  const s0 = tolls.get().settings;
  const patch = (p: Partial<TollSettings>) => tolls.set({ settings: { ...tolls.get().settings, ...p } });
  let n = 0;
  const field = (label: string, control: HTMLElement, hint?: string) => {
    const id = `toll-in-${++n}`;
    control.id = id;
    return h('div', { class: 'toll-field' }, h('label', { for: id }, label), control, hint ? h('small', null, hint) : null);
  };
  const select = (opts: Array<[string, string]>, value: string, on: (v: string) => void) => {
    const el = h('select', { onchange: () => on(el.value) }, opts.map(([v, t]) => h('option', { value: v }, t)));
    el.value = value;
    return el;
  };
  const number = (value: number, step: string, min: string, max: string, on: (v: number) => void) => {
    const el = h('input', { type: 'number', inputmode: 'decimal', step, min, max, value: String(value) });
    el.addEventListener('change', () => {
      const v = Number(el.value);
      if (Number.isFinite(v) && v >= Number(min) && v <= Number(max)) on(v);
      else el.value = String(tolls.get().settings.mpg);
    });
    return el;
  };
  // the diesel price is the fill-up average of the last 7 days (shown, not typed)
  const diesel = h('output', { class: 'toll-diesel' });
  const dieselNote = h('small');
  const syncDiesel = (): void => {
    const b = currentDieselPrice();
    const price = b ? Math.round(b.pricePerGal * 1000) / 1000 : TOLL_DEFAULTS.dieselPrice;
    diesel.textContent = `$${price.toFixed(3)}`;
    dieselNote.textContent = b ? `From your fill-ups: ${basisText(b, 'today')}` : `No fill-ups yet: $${price.toFixed(2)} assumed until you log one in the bot`;
    if (tolls.get().settings.dieselPrice !== price) patch({ dieselPrice: price });
  };
  syncDiesel();
  onDieselPriceChange(syncDiesel);
  const mpg = number(s0.mpg, '0.1', '1', '30', (v) => patch({ mpg: v }));
  mpg.dataset.key = 'mpg';
  const departure = h('input', { type: 'datetime-local', value: s0.departure ? toLocalInput(s0.departure) : '' });
  departure.addEventListener('change', () => {
    const t = departure.value ? new Date(departure.value).getTime() : NaN;
    patch({ departure: Number.isFinite(t) ? t : null });
  });
  return h(
    'fieldset',
    { class: 'toll-inputs' },
    h('legend', null, 'Vehicle, payment and fuel'),
    field(
      'Axles',
      select(
        [2, 3, 4, 5, 6, 7].map((a) => [String(a), a === 5 ? '5 (tractor + 53 ft trailer)' : String(a)]),
        String(s0.axles),
        (v) => patch({ axles: Number(v) }),
      ),
    ),
    field(
      'Payment',
      select(
        [
          ['ezpass', 'E-ZPass'],
          ['plate', 'Toll by plate / mail'],
          ['cash', 'Cash'],
        ],
        s0.payment,
        (v) => patch({ payment: v as TollSettings['payment'] }),
      ),
    ),
    field('E-ZPass issued by', select(AGENCIES, s0.agency, (v) => patch({ agency: v })), 'Some discounts apply only to local transponders'),
    field('Departure', departure, 'Empty = now. Rates follow the date and time of entry.'),
    h('div', { class: 'toll-field' }, h('span', null, 'Diesel ($/gal)'), diesel, dieselNote),
    field('Fuel economy (MPG)', mpg),
  );
}
