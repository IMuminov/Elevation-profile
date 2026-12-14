// Delaware Department of Transportation (Part T1-F): I-95 Newark Toll Plaza on the Delaware Turnpike (FHWA 28).
// SR 1 (FHWA 29, a published entry × exit grid) and US 301 are left to Part T1-F2 (see DECISIONS "Tolls T1-F").
//
// Sources (official, read 2026-12-14):
//  - DelDOT toll calculator, I-95 page: "I-95 Newark Toll Plaza  Cash  E-ZPass  …  5 Axle (includes trailer) $10.00
//    $10.00" (2 to 6 axles; parsed on every refresh; the page prints no date);
//  - DelDOT "2025 Fee and Toll Increases": the same rates "BEGINNING AUGUST 15, 2025" (before: $9.00 for 5 axles);
//  - DMV toll services page: the Newark plaza is "Located on I-95 south of the Route 896 interchange"; the main plazas
//    have lanes "in both the North and South directions" -> charged both ways. Delaware's three automated toll ramps
//    are all on SR 1, so there is no I-95 ramp toll.
// Cash and E-ZPass (any issuer) pay the same. 7 axles: no published rate (the page stops at 6 axles; permitted
// oversize/overweight vehicles pay $12.00).
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';
import { htmlText, money } from './delaware-bridges.mjs';

const SRC = {
  operator: 'Delaware Department of Transportation',
  i95: 'https://deldot.gov/public.ejs?command=PublicTollRateI95',
  increases: 'https://deldot.gov/Publications/pdfs/DelDOTTollFeeScheduleTollandFeeIncreases.pdf',
  plazas: 'https://dmv.de.gov/About/tollServices/',
  versions: [{ id: '2025', from: '2025-08-15T00:00:00-04:00', to: null }],
};

const CLASSES = { scheme: 'axles', classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

/** Pure: the I-95 calculator page text → { cash, ezpass: cents[6] } for axles 2..7 (7 = -1, not published). */
export function parseI95(text) {
  const t = text.replace(/\s+/g, ' ');
  if (!/I-95 Newark Toll Plaza Cash E-ZPass/i.test(t)) throw new Error('DelDOT I-95: table heading not found');
  const row = {};
  for (const n of [2, 3, 4, 5, 6]) {
    const m = t.match(new RegExp(`${n} Axle \\([^)]*\\) \\$([\\d.]+) \\$([\\d.]+)`, 'i'));
    if (!m) throw new Error(`DelDOT I-95: no ${n}-axle row`);
    row[n] = [money(m[1]), money(m[2])];
  }
  const col = (i) => AXLES.map((a) => (a <= 6 ? row[a][i] : -1));
  return { cash: col(0), ezpass: col(1) };
}

const ID = 'deldot-i95-newark';
/** OpenStreetMap carriageways at the Newark plaza's gantries (2026-12-14): [suffix, label, lng, lat, bearing]. */
const POINTS = [
  ['nb', 'northbound', -75.761761, 39.645664, 67],
  ['sb', 'southbound', -75.76262, 39.645956, 246],
];

function build(ctx) {
  const rates = parseI95(htmlText(ctx.text(SRC.i95)));
  const sources = [
    { title: 'DelDOT toll calculator: I-95 Newark Toll Plaza', url: SRC.i95 },
    { title: 'DelDOT 2025 Fee and Toll Increases (from August 15, 2025)', url: SRC.increases },
    { title: 'Delaware DMV toll services (plaza location, both directions)', url: SRC.plazas },
  ];
  const points = POINTS.map(([s, label, lng, lat, bearing]) => ({ id: `${ID}-${s}`, name: `I-95 Newark Toll Plaza (${label})`, at: [lng, lat], bearing }));
  return [
    {
      id: ID,
      name: 'Delaware Turnpike (I-95), Newark Toll Plaza',
      operator: SRC.operator,
      states: ['DE'],
      fhwaIds: [28],
      kind: 'point',
      status: 'verified',
      roads: ['Delaware Turnpike', 'John F. Kennedy Memorial Highway', 'I 95', 'I-95'],
      vehicleClass: { scheme: 'axles', note: '2 to 6 axles (trailer axles included); 7 axles not published' },
      payments: {
        ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
        plate: { key: 'cash', label: 'Cash rate (no plate rate published)' },
        cash: { key: 'cash', label: 'Cash' },
      },
      accepts: ['e-zpass'],
      points,
      notes: [
        'One mainline plaza, charged in both directions; cash and E-ZPass pay the same. A trip entering or leaving I-95 at DE 896 (east of the plaza) does not pass it.',
        'Rates from August 15, 2025 (DelDOT); earlier trips are priced with them as the nearest schedule.',
      ],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: Object.fromEntries(points.map((p) => [p.id, { '*': rates }])) })),
    },
  ];
}

export default {
  id: 'deldot',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [28],
  sources: [SRC.i95, SRC.increases, SRC.plazas],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // DelDOT I-95 calculator page and "2025 Fee and Toll Increases" (beginning August 15, 2025), read 2026-12-14
    { facility: ID, entry: `${ID}-nb`, exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 1000, source: '5 Axle (includes trailer), E-ZPass: $10.00' },
    { facility: ID, entry: `${ID}-sb`, exit: '*', axles: 6, pay: 'cash', at: '2026-12-14T10:00:00-05:00', cents: 1200, source: '6 Axle (includes trailer), cash: $12.00' },
  ],
};
