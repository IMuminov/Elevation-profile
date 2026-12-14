// West Virginia Turnpike (FHWA 288), West Virginia Parkways Authority: I-77 / I-64 from Princeton to Charleston.
//
// Source (official): "Toll Rates" PDF linked from https://turnpike.wv.gov/toll-rates (also printed on that page).
// Three mainline barrier plazas, charged in both directions: Ghent (A, milepost 30), Pax (B, 56), Chelyan (C, 83).
// There is also a side toll on Route 19 at North Beckley (Exit 48), with its own rates (Pay-by-Plate, WV E-ZPass,
// non-WV E-ZPass); it is NOT priced here (see DECISIONS "Tolls T1-G"): a route that uses it stays unpriced.
// Columns at the mainline plazas: Cash, WV E-ZPass Commercial, Non-WV E-ZPass. No plate rate is printed for the
// mainline (the Pay-by-Plate column belongs to North Beckley: "Vehicle Reference Code and Price Guide"), so a plate
// payer is priced at the cash rate. Classes (by axles): 5 = 2-axle truck, 6 = 3, 7 = 4, 8 = 5, 9 = 6+ axles.
// The PDF carries no effective date (file created 2026-04-10); it is read as in force from that date.
import { axleMap } from '../classes.mjs';
import { AXLES, cents } from '../lib.mjs';

const SRC = {
  operator: 'West Virginia Parkways Authority',
  page: 'https://turnpike.wv.gov/toll-rates',
  rates: 'https://turnpike.wv.gov/media/156/download?inline',
  guide: 'https://turnpike.wv.gov/media/170/download?inline',
  versions: [{ id: '2026', from: '2026-04-10T00:00:00-04:00', to: null }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [
    { id: '5', axles: [2] },
    { id: '6', axles: [3] },
    { id: '7', axles: [4] },
    { id: '8', axles: [5] },
    { id: '9', axles: [6, 7], note: '6+ axle trucks' },
  ],
};
const CLASS_OF = axleMap(CLASSES);

/**
 * Pure: the PDF text → { class: { cash, wv, oos } } (cents, mainline plazas) for toll classes 5..9. The row reads
 * "toll class, axles, vehicle type, cash, WV commercial E-ZPass, non-WV E-ZPass, pay-by-plate, N. Beckley WV, N. Beckley non-WV".
 * @returns {Record<string, { cash: number, wv: number, oos: number }>}
 */
export function parseRates(text) {
  /** @type {Record<string, { cash: number, wv: number, oos: number }>} */
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([5-9])\s+(?:\d\+?|-)?\s*(?:\d\+?\s+)?(?:Axle\s+)?\S.*?((?:\$[\d,]+\.\d\d\s*){6})\s*$/);
    if (!m || !/Trucks/i.test(line)) continue;
    const v = m[2].trim().split(/\s+/).map(cents);
    out[m[1]] = { cash: v[0], wv: v[1], oos: v[2] };
  }
  for (const c of ['5', '6', '7', '8', '9']) if (!out[c]) throw new Error(`WV Turnpike rates: no row for toll class ${c}`);
  return out;
}

const rowsFor = (t) => Object.fromEntries(['cash', 'wv', 'oos'].map((k) => [k, AXLES.map((a) => t[CLASS_OF[a]][k])]));

/** [id, name, [[suffix, label, lng, lat, bearing], …]]: OSM toll booth nodes of each carriageway (Overpass, 2026-12-14). */
const PLAZAS = [
  ['A', 'Ghent (Toll Plaza A, milepost 30)', [['nb', 'northbound', -81.111799, 37.631506, 334], ['sb', 'southbound', -81.113448, 37.631711, 154]]],
  ['B', 'Pax (Toll Plaza B, milepost 56)', [['nb', 'northbound', -81.259706, 37.93991, 340], ['sb', 'southbound', -81.259501, 37.939803, 160]]],
  ['C', 'Chelyan (Toll Plaza C, milepost 83)', [['nb', 'northbound', -81.474901, 38.185918, 330], ['sb', 'southbound', -81.474747, 38.186107, 150]]],
];

function build(ctx) {
  const table = parseRates(ctx.pdfPages(SRC.rates).join('\n'));
  const rates = rowsFor(table);
  const points = PLAZAS.flatMap(([id, name, pts]) => pts.map(([s, label, lng, lat, bearing]) => ({ id: `${id}-${s}`, name: `${name}, ${label}`, at: [lng, lat], bearing })));
  const sources = [
    { title: 'West Virginia Turnpike toll rates (PDF)', url: SRC.rates },
    { title: 'West Virginia Turnpike toll rates page', url: SRC.page },
    { title: 'Vehicle Reference Code and Price Guide', url: SRC.guide },
  ];
  return [
    {
      id: 'wv-turnpike',
      name: 'West Virginia Turnpike',
      operator: SRC.operator,
      states: ['WV'],
      fhwaIds: [288],
      kind: 'point',
      status: 'verified',
      roads: ['West Virginia Turnpike', 'I 77', 'I-77', 'I 64', 'I-64'],
      vehicleClass: { scheme: 'axles', note: 'Toll classes 5–9 (trucks by axle count; 6 and more axles pay class 9)' },
      payments: {
        ezpass: { key: 'oos', label: 'E-ZPass (not issued in West Virginia)', issuers: [{ agencies: ['WV'], key: 'wv', label: 'West Virginia E-ZPass (commercial)' }] },
        plate: { key: 'cash', label: 'Cash rate (no plate rate is published for the mainline plazas)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      points,
      notes: [
        'Three mainline plazas, charged in both directions: Ghent (A), Pax (B), Chelyan (C); a through trip pays each one it crosses.',
        'The North Beckley (Exit 48, Route 19) side toll is not priced here.',
        'Rates have no printed effective date; read from the PDF created 2026-04-10.',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({
        id: v.id,
        from: v.from,
        to: v.to,
        sources,
        rates: Object.fromEntries(points.map((p) => [p.id, { '*': rates }])),
      })),
    },
  ];
}

export default {
  id: 'wv-turnpike',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [288],
  sources: [SRC.rates, SRC.guide, SRC.page],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // West Virginia Parkways Authority "Toll Rates" PDF (turnpike.wv.gov), mainline plazas, class 8 (5-axle truck)
    { facility: 'wv-turnpike', entry: 'A-nb', exit: '*', axles: 5, pay: 'cash', at: '2026-12-15T12:00:00-05:00', cents: 1500, source: 'WVPA Toll Rates: class 8, 5 axle trucks, cash $15.00' },
    { facility: 'wv-turnpike', entry: 'B-sb', exit: '*', axles: 5, pay: 'wv', at: '2026-12-15T12:00:00-05:00', cents: 1200, source: 'WVPA Toll Rates: class 8, WV E-ZPass commercial $12.00' },
    { facility: 'wv-turnpike', entry: 'C-nb', exit: '*', axles: 5, pay: 'oos', at: '2026-12-15T12:00:00-05:00', cents: 1300, source: 'WVPA Toll Rates: class 8, non-WV E-ZPass $13.00' },
  ],
};
