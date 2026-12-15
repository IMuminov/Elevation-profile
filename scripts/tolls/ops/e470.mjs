// E-470 Public Highway Authority: E-470 (Denver eastern beltway, FHWA 26) (T2-F2).
//
// Source (official): e470.com "Toll Rates", parsed on every refresh (read 2026-12-15). Columns Mainline Toll Plaza A |
// Mainline Toll Plaza C | Mainline Toll Plazas B, D and E | Toll Ramps, tables:
//   "ExpressToll 2-Axle Rates – All Hours"                (2 axles: $2.60 / $2.65 / $2.90 / $1.25)
//   "ExpressToll 3+ Axle Rates – 9 a.m. to 12 p.m."       (3 axles $3.95 / $4.05 / $4.40 / $1.25, each additional axle $2.00 / $2.00 / $2.20 / –)
//   "ExpressToll 3+ Axle Rates – 12 p.m. to 9 a.m."       (3 axles $4.95 / $5.05 / $5.50 / $1.25, each additional axle $2.50 / $2.55 / $2.75 / –)
//   "License Plate Toll Rates – All Hours"                (3 axles $8.40 / $8.50 / $9.20 / $2.05, each additional axle $4.20 / $4.25 / $4.60 / –)
// so 5 axles at plaza A: ExpressToll $7.95 (9–12) / $9.95, License Plate $16.80. A ramp is one rate for 3 or more axles ("–").
// "ExpressToll customers driving 3+ axle vehicles will get … a 20% discount by driving between 9 a.m. and 12 p.m. daily"
// (E470 3+ Axle Discount page): the 9–12 band applies every day.
// The page carries no date; the last rate announcement is the December 2023 freeze "into 2024", and the Board sets rates
// each year: the version starts on the day it was first read (2026-12-15). A changed table changes the parsed rates.
// Payment: ExpressToll; through the Central Hub, Colorado toll roads also read TollTag / TxTag, K-TAG, PIKEPASS and SunPass
// Pro (E470 FAQ). E-ZPass is not read → License Plate Toll. No cash.
// Positions (`e470-sites.mjs`): main-line plazas from E-470's calculator data (read on every refresh), both directions;
// ramp gantries from OSM, checked against the calculator's list of tolled ramps. Tolled ramps with no OSM gantry are not
// charged (the build line lists them).
import { axleMap } from '../classes.mjs';
import { money, pageText, plazaPoints, pointRates } from './plazas.mjs';
import { e470Sites } from './e470-sites.mjs';

const OPERATOR = 'E-470 Public Highway Authority';
const PAGE = 'https://e470.com/toll-rates/';
const DISCOUNT = 'https://e470.com/e470-3-axle-pilot-program/';
const FAQ = 'https://e470.com/how-tolling-works/faqs/';
const DATA = 'https://e470.com/app/themes/fru_timber/calculator/data.json';
const FROM = '2026-12-15T00:00:00-07:00';
const COLS = ['A', 'C', 'BDE', 'ramp'];

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

function table(t, title) {
  const i = t.indexOf(title);
  if (i < 0) throw new Error(`E-470: table "${title}" not found`);
  const rest = t.slice(i + title.length);
  const end = rest.search(/ExpressToll \d|License Plate Toll Rates|Toll Calculator/);
  const part = end < 0 ? rest : rest.slice(0, end);
  if (!/Mainline Toll Plaza A \| Mainline Toll Plaza C \| Mainline Toll Plazas B, D and E \| Toll Ramps/.test(part)) throw new Error(`E-470: "${title}" columns changed`);
  const row = (label) => {
    const m = part.match(new RegExp(`\\| ${label} \\| ([^|]+) \\| ([^|]+) \\| ([^|]+) \\| ([^|\\n]+)`));
    if (!m) return null;
    return m.slice(1, 5).map((c) => (/\$/.test(c) ? money(c) : null));
  };
  return { two: row('2 Axles'), three: row('3 Axles'), extra: row('Each Additional Axle') };
}

/** Pure: the toll rates page → { [col A|C|BDE|ramp]: { et, etMid, plate: cents[6] for axles 2..7 } }. */
export function parseRates(html) {
  const t = pageText(html).replace(/–|&#8211;/g, '–').replace(/[ \t]+/g, ' ');
  const two = table(t, 'ExpressToll 2-Axle Rates – All Hours').two;
  const mid = table(t, 'ExpressToll 3+ Axle Rates – 9 a.m. to 12 p.m.');
  const rest = table(t, 'ExpressToll 3+ Axle Rates – 12 p.m. to 9 a.m.');
  const plate = table(t, 'License Plate Toll Rates – All Hours');
  if (!two || !mid.three || !mid.extra || !rest.three || !rest.extra || !plate.two || !plate.three || !plate.extra) throw new Error('E-470: a rate row is missing');
  const heavy = (tb, k) => [3, 4, 5, 6, 7].map((n) => tb.three[k] + (n - 3) * (tb.extra[k] ?? 0));
  return Object.fromEntries(
    COLS.map((c, k) => [c, { et: [two[k], ...heavy(rest, k)], etMid: [two[k], ...heavy(mid, k)], plate: [plate.two[k], ...heavy(plate, k)] }]),
  );
}

function build(ctx) {
  const rates = parseRates(ctx.text(PAGE));
  const { sites: SITES, unplaced } = e470Sites(JSON.parse(ctx.text(DATA)));
  if (unplaced.length) ctx.log(`${unplaced.length} tolled ramps without a gantry: ${unplaced.join('; ')}`);
  const sources = [
    { title: 'E470 toll rates (ExpressToll and License Plate Toll)', url: PAGE },
    { title: 'E470 3+ axle discount (9 a.m. to 12 p.m. daily)', url: DISCOUNT },
    { title: 'E470 FAQ (transponders read in Colorado)', url: FAQ },
    { title: 'E470 toll calculator data (plaza positions, tolled ramps)', url: DATA },
  ];
  const points = plazaPoints('e470', SITES);
  const byPlaza = Object.fromEntries(SITES.map((s) => [s.label, rates[s.col]]));
  const ET = 'ExpressToll';
  return [
    {
      id: 'e470',
      name: 'E-470',
      operator: OPERATOR,
      states: ['CO'],
      fhwaIds: [26],
      kind: 'point',
      status: 'verified',
      roads: ['E-470', 'E470', 'E 470', 'CO 470'],
      vehicleClass: { scheme: 'axles', note: '2 axles; 3 axles plus each additional axle' },
      payments: {
        ezpass: {
          key: 'et',
          label: ET,
          issuers: [{ agencies: ['*'], key: 'et', label: ET, zone: 'America/Denver', steps: [{ key: 'etMid', label: `${ET} (3+ axles, 9 a.m.–12 p.m.)`, weekdays: [['09:00', '12:00']], weekends: [['09:00', '12:00']] }] }],
        },
        plate: { key: 'plate', label: 'License Plate Toll' },
        cash: { key: 'plate', label: 'No cash: License Plate Toll' },
      },
      accepts: ['expresstoll', 'txtag', 'k-tag', 'pikepass', 'sunpass'],
      points: points.map((p) => p.point),
      notes: [
        'All-electronic. Main-line plazas A–E charge both directions; ramp gantries charge only vehicles using that ramp.',
        'ExpressToll 3+ axle vehicles pay 20% less from 9 a.m. to 12 p.m. every day. E-ZPass is not read in Colorado: billed as a License Plate Toll.',
      ],
      sources,
      verified: ctx.today,
      versions: [{ id: FROM.slice(0, 10), from: FROM, to: null, pricing: 'time-of-day', sources, rates: pointRates(points, byPlaza) }],
    },
  ];
}

export default {
  id: 'e470',
  operator: OPERATOR,
  region: 'plains',
  fhwaIds: [26],
  sources: [PAGE, DISCOUNT, FAQ, DATA],
  versions: () => [FROM.slice(0, 10)],
  classes: CLASSES,
  build,
  fixtures: [
    // e470.com toll rates, read 2026-12-15
    { facility: 'e470', entry: 'e470-plaza-a-1', exit: '*', axles: 5, pay: 'et', at: '2026-12-15T14:00:00-07:00', cents: 995, source: 'Plaza A, ExpressToll 3+ axles 12 p.m.–9 a.m.: $4.95 + 2 × $2.50' },
    { facility: 'e470', entry: 'e470-plaza-a-1', exit: '*', axles: 5, pay: 'etMid', at: '2026-12-15T10:00:00-07:00', cents: 795, source: 'Plaza A, ExpressToll 3+ axles 9 a.m.–12 p.m.: $3.95 + 2 × $2.00' },
    { facility: 'e470', entry: 'e470-plaza-a-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T10:00:00-07:00', cents: 1680, source: 'Plaza A, License Plate Toll: $8.40 + 2 × $4.20' },
  ],
};
