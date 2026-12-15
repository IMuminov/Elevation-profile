import { TOLL_DEFAULTS, TRANSPONDERS } from '../config';
import { basisText } from '../fuel/dieselPrice';
import { currentDieselPrice, onDieselPriceChange } from '../fuel/currentPrice';
import { sharedFillups } from '../fuel/fillupStore';
import { planningFuel, planningText } from '../fuel/measuredMpg';
import type { TollSettings, TollStore } from '../tolls/state';
import { h } from './dom';

const AGENCIES: Array<[string, string]> = [
  ['other', 'Other / not NJ'],
  ['NJ', 'New Jersey (NJ E-ZPass)'],
  ['PA', 'Pennsylvania'],
  ['OH', 'Ohio'],
  ['NY', 'New York'],
  ['NH', 'New Hampshire'],
  ['MD', 'Maryland'],
  ['DE', 'Delaware'],
  ['VA', 'Virginia'],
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
  // the diesel price is the fill-up average of the last 7 days (shown, not typed)
  const diesel = h('output', { class: 'toll-diesel' });
  const dieselNote = h('small');
  const syncDiesel = (): void => {
    const b = currentDieselPrice();
    const price = b ? Math.round(b.pricePerGal * 1000) / 1000 : TOLL_DEFAULTS.dieselPrice;
    diesel.textContent = `$${price.toFixed(2)}`;
    dieselNote.textContent = b ? `From your fill-ups: ${basisText(b, 'today')}` : `No fill-ups yet: $${price.toFixed(2)} assumed until you log one in the bot`;
    if (tolls.get().settings.dieselPrice !== price) patch({ dieselPrice: price });
  };
  syncDiesel();
  onDieselPriceChange(syncDiesel);
  // the fuel economy is measured from the fill-ups' trip miles and gallons (shown, not typed), like the diesel price
  const mpg = h('output', { class: 'toll-diesel' });
  mpg.dataset.key = 'mpg';
  const mpgNote = h('small');
  const syncMpg = (): void => {
    const p = planningFuel(sharedFillups().all());
    const v = Math.round(p.mpg * 100) / 100;
    mpg.textContent = v.toFixed(2);
    mpgNote.textContent = p.source === 'measured' ? `From your fill-ups: ${planningText(p)}` : `No trip miles logged yet: ${v.toFixed(2)} mpg assumed`;
    if (tolls.get().settings.mpg !== v) patch({ mpg: v });
  };
  syncMpg();
  onDieselPriceChange(syncMpg);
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
          ['ezpass', 'Transponder'],
          ['plate', 'Toll by plate / mail'],
          ['cash', 'Cash'],
        ],
        s0.payment,
        (v) => patch({ payment: v as TollSettings['payment'] }),
      ),
    ),
    field(
      'My transponder',
      select(TRANSPONDERS.map(([k, label]) => [k, label]), s0.transponder, (v) => patch({ transponder: v })),
      'Where it is not accepted, the toll-by-plate rate applies',
    ),
    field('E-ZPass issued by', select(AGENCIES, s0.agency, (v) => patch({ agency: v })), 'Some discounts apply only to local transponders'),
    field('Departure', departure, 'Empty = now. Rates follow the date and time of entry.'),
    h('div', { class: 'toll-field' }, h('span', null, 'Diesel ($/gal)'), diesel, dieselNote),
    h('div', { class: 'toll-field' }, h('span', null, 'Fuel economy (MPG)'), mpg, mpgNote),
  );
}
