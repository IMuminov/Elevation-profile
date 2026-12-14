// New York State Bridge Authority: Bear Mountain (FHWA 173), Newburgh-Beacon (160), Mid-Hudson (172),
// Kingston-Rhinecliff (170) and Rip Van Winkle (171). One commercial toll schedule applies to all five spans
// (https://www.nysba.ny.gov/toll-rates-commercial-vehicles): E-ZPass (any issuer) and Tolls by Mail, per axle count.
// The bridges are cashless, so cash/plate pay the Tolls by Mail column.
// Charged direction: eastbound only. NYSBA's toll history says "Eastbound tolls were doubled and all westbound toll
// collections ceased" (1970) and records no later change; the schedule is a per-crossing toll "round trip" in effect.
// Positions: the midpoint of each span's OpenStreetMap bridge way (OSM has no toll point for the cashless gantries),
// with the way's eastbound heading. A route that crosses the span eastbound passes within 250 m of the midpoint.
// New schedule: the table is parsed from the page, so a new rate only needs the new version's `from` date added to
// SRC.versions (the page shows the current table only, without an effective date) and fixtures.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'New York State Bridge Authority',
  rates: 'https://www.nysba.ny.gov/toll-rates-commercial-vehicles',
  history: 'https://www.nysba.ny.gov/toll-history',
  oversize: 'https://www.nysba.ny.gov/oversize-vehicles',
  /**
   * The page prints no effective date. Passenger E-ZPass $1.65 is the last step of the phased increase that began on
   * 2020-05-01 and ended in 2023 (toll history page), so the schedule is dated 2023-05-01 and open-ended.
   */
  versions: [{ id: '2023', from: '2023-05-01T00:00:00-04:00', to: null }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5, 6].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '7', axles: [7], note: '6 axles plus one extra axle' }]),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

/**
 * Pure: the page's commercial table → { axleRows: { 2: [ezpassCents, mailCents], … 6 }, extra: [ezpass, mail] }.
 * Script blocks are dropped first: the page embeds an old (2020) copy of the table in a JSON blob.
 * Rows look like `<td><p> 5 axles </p></td><td><p> $15.25 </p></td><td><p> $20.00 </p></td>`.
 */
export function parseRates(html) {
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#36;/g, '$').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const money = (s) => Math.round(Number(s) * 100);
  const axleRows = {};
  for (const m of text.matchAll(/\b([2-6]) axles \$([\d.]+) \$([\d.]+)/g)) axleRows[m[1]] = [money(m[2]), money(m[3])];
  const x = text.match(/Extra axle ?\(w\/classes 2-6\) \$([\d.]+) \$([\d.]+)/);
  for (const n of [2, 3, 4, 5, 6]) if (!axleRows[n]) throw new Error(`NYSBA rate page: no ${n}-axle row`);
  if (!x) throw new Error('NYSBA rate page: no extra-axle row');
  return { axleRows, extra: [money(x[1]), money(x[2])] };
}

/** Pure: cents for axles 2..7 in one payment column (0 = E-ZPass, 1 = Tolls by Mail); 7 axles = 6 axles + 1 extra. */
export function ratesFor({ axleRows, extra }, col) {
  return AXLES.map((a) => (a <= 6 ? axleRows[a][col] : axleRows[6][col] + extra[col]));
}

const PAYMENTS = {
  ezpass: { key: 'ezpass', label: 'E-ZPass (any issuer)' },
  plate: { key: 'mail', label: 'Tolls by Mail' },
  cash: { key: 'mail', label: 'Tolls by Mail (cashless: no cash lanes)' },
};

/** [facility id, FHWA row, name, roads, point (OSM span midpoint, eastbound heading)] */
const BRIDGES = [
  ['nysba-bear-mountain', 173, 'Bear Mountain Bridge', ['Bear Mountain Bridge', 'US 6', 'US 202', 'US-6', 'US-202'], [-73.984086, 41.319972, 91]],
  ['nysba-newburgh-beacon', 160, 'Newburgh-Beacon Bridge', ['Newburgh-Beacon Bridge', 'I 84', 'I-84'], [-73.996249, 41.519436, 98]],
  ['nysba-mid-hudson', 172, 'Mid-Hudson Bridge', ['Mid-Hudson Bridge', 'US 44', 'NY 55', 'US-44', 'NY-55'], [-73.945848, 41.702861, 98]],
  ['nysba-kingston-rhinecliff', 170, 'Kingston-Rhinecliff Bridge', ['Kingston-Rhinecliff Bridge', 'NY 199', 'NY-199'], [-73.946582, 41.97786, 114]],
  ['nysba-rip-van-winkle', 171, 'Rip Van Winkle Bridge', ['Rip Van Winkle Bridge', 'NY 23', 'NY-23'], [-73.843969, 42.221876, 108]],
];

function build(ctx) {
  const table = parseRates(ctx.text(SRC.rates));
  const sources = [
    { title: 'NYSBA toll rates for commercial vehicles', url: SRC.rates },
    { title: 'NYSBA toll history (tolls collected eastbound only)', url: SRC.history },
  ];
  const rows = (pointId) => ({ [pointId]: { '*': { ezpass: ratesFor(table, 0), mail: ratesFor(table, 1) } } });
  return BRIDGES.map(([id, fhwa, name, roads, [lng, lat, bearing]]) => ({
    id,
    name,
    operator: SRC.operator,
    states: ['NY'],
    fhwaIds: [fhwa],
    kind: 'point',
    status: 'verified',
    roads,
    vehicleClass: { scheme: 'axles', note: 'Commercial vehicles by axle count (2–6 axles; each axle beyond 6 pays the published extra-axle toll)' },
    payments: PAYMENTS,
    accepts: ['e-zpass'],
    points: [{ id: `${id}-eb`, name: `${name} (eastbound)`, at: [lng, lat], bearing }],
    notes: [
      'Tolls are collected eastbound only (NYSBA toll history: "all westbound toll collections ceased"); the rate is the same for every E-ZPass issuer.',
      'The rate page prints no effective date; the schedule is dated 2023-05-01 (end of the phased increase) and stays in force until NYSBA publishes another.',
      'Over-width/over-weight vehicles need a NYSBA permit (HOOCS); an 80,000 lb 5-axle tractor-trailer is within the axle-load thresholds.',
      `Position: midpoint of the span's OpenStreetMap bridge way; the 7-axle rate is the 6-axle toll plus one extra-axle toll.`,
    ],
    sources: [...sources, { title: 'NYSBA oversized / overweight vehicle regulations', url: SRC.oversize }],
    verified: ctx.today,
    versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: rows(`${id}-eb`) })),
  }));
}

export default {
  id: 'nysba',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: BRIDGES.map((b) => b[1]),
  sources: [SRC.rates, SRC.history],
  // the page embeds a per-request CSRF token, so its hash changes on every download
  volatile: [SRC.rates, SRC.history],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // NYSBA "Toll Rates" for commercial vehicles, read 2026-12-14
    { facility: 'nysba-newburgh-beacon', entry: 'nysba-newburgh-beacon-eb', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 1525, source: 'NYSBA commercial toll rates, 5 axles, E-ZPass' },
    { facility: 'nysba-newburgh-beacon', entry: 'nysba-newburgh-beacon-eb', exit: '*', axles: 5, pay: 'mail', at: '2026-12-14T10:00:00-05:00', cents: 2000, source: 'NYSBA commercial toll rates, 5 axles, Tolls by Mail' },
    { facility: 'nysba-bear-mountain', entry: 'nysba-bear-mountain-eb', exit: '*', axles: 2, pay: 'ezpass', at: '2026-12-14T10:00:00-05:00', cents: 610, source: 'NYSBA commercial toll rates, 2 axles, E-ZPass' },
    { facility: 'nysba-rip-van-winkle', entry: 'nysba-rip-van-winkle-eb', exit: '*', axles: 6, pay: 'mail', at: '2026-12-14T10:00:00-05:00', cents: 2400, source: 'NYSBA commercial toll rates, 6 axles, Tolls by Mail' },
  ],
};
