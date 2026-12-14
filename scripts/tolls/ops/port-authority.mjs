// Port Authority of New York and New Jersey: George Washington Bridge (FHWA 122), Goethals (123), Bayonne (125),
// Outerbridge Crossing (126), Lincoln Tunnel (127) and Holland Tunnel (124).
//
// Sources (official):
//  - the Port Authority's toll page, read from its page model (the page itself is rendered in the browser):
//    https://www.panynj.gov/bridges-tunnels/en/tolls.model.json -> the "July 2026 Toll Rates" table;
//  - the Truckers' Guide (April 2026, rates "effective January 4, 2026 at 12:01 AM"; restrictions; height limits).
// Charged direction: "Tolls are collected only entering New York. No tolls are collected entering New Jersey."
// All six crossings are cashless: the plate (Tolls by Mail) rate applies to cash and plate.
// Columns used for a 5-axle truck: NY/NJ E-ZPass off-peak, peak, and (trucks only) weekday overnight; the "Mid-Tier"
// rate (a NY/NJ E-ZPass tag that was not read: a mounting fault) is not modelled; Tolls by Mail for everything else.
// "All E-ZPass discounts apply only to NY and NJ E-ZPass accounts": every other issuer pays Tolls by Mail.
// Time bands (America/New_York): peak weekdays 6-10 a.m. and 4-8 p.m., Sat/Sun 11 a.m.-9 p.m.; overnight for trucks
// Sunday-Thursday 10 p.m. until 6 a.m. the next morning; off-peak all other times.
// Holland Tunnel: "NO TRACTOR-TRAILERS, THREE-AXLE DUAL-UNIT TRUCKS, OR TRUCKS WITH FOUR OR MORE AXLES" -> prohibited.
// George Washington Bridge: all trucks must use the upper level (the charge point sits on the upper level).
// Lincoln Tunnel: no trucks in the Center Tube (trucks use the North and South tubes; both toll New York-bound).
// A new schedule: add a version to SRC.versions (from/to in America/New_York) and fixtures; the table is parsed.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const ZONE = 'America/New_York';
const SRC = {
  operator: 'Port Authority of New York and New Jersey',
  rates: 'https://www.panynj.gov/bridges-tunnels/en/tolls/july-2026-tolls.model.json',
  guide: 'https://www.panynj.gov/content/dam/bridges-tunnels/truckers-guides/Truckers%20Guide_Eng_Apr%202026.pdf',
  page: 'https://www.panynj.gov/bridges-tunnels/en/tolls.html',
  /** The Truckers' Guide prints "Toll Rates (Effective January 4, 2026 at 12:01 AM)"; the web table carries the same truck rates. */
  versions: [{ id: '2026', from: '2026-01-04T00:01:00-05:00', to: null }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6', axles: [6, 7], note: '6+ axles: base toll plus the additional-axle toll per axle beyond 6' }]),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

/** Column order of the published table (after the vehicle type and axle cells). */
export const COLUMNS = ['off', 'peak', 'mid', 'night', 'mail'];
/** Header cells of the second header row, in order ("TOLLS BY MAIL" spans both header rows and sits in the first). */
const HEADERS = [/OFF-PEAK/, /PEAK HOURS/, /MID-TIER/, /OVERNIGHT/];

const cellText = (c) =>
  c
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const money = (s) => Math.round(Number(s) * 100);

/**
 * Pure: the toll page's HTML table → { 2..6: { off, peak, mid, night, mail } } in cents, plus `extra` (cents per
 * axle beyond 6, same columns). Throws when the header order or a truck row is missing.
 */
export function parseRates(html) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => cellText(c[1])).filter(Boolean));
  const header = rows.map((r) => r.join(' ')).find((t) => /OFF-PEAK HOURS/.test(t) && /MID-TIER/.test(t));
  if (!header || !rows.some((r) => /TOLLS BY MAIL/.test(r.join(' ')))) throw new Error('Port Authority toll table: header row not found');
  const at = HEADERS.map((re) => header.search(re));
  if (at.some((i) => i < 0) || at.some((v, i) => i > 0 && v <= at[i - 1])) throw new Error(`Port Authority toll table: column order changed (${header})`);
  const out = {};
  let extra = null;
  for (const r of rows) {
    if (!/^[2-6]$/.test(r[0] ?? '') || !/AXLES/i.test(r[1] ?? '')) continue;
    const n = Number(r[0]);
    const cells = r.filter((c) => /\$\d/.test(c));
    if (cells.length !== 5) throw new Error(`Port Authority toll table: class ${n} has ${cells.length} rate cells`);
    const first = cells.map((c) => money(c.match(/\$([\d.]+)/)[1]));
    out[n] = Object.fromEntries(COLUMNS.map((k, i) => [k, first[i]]));
    if (n === 6) {
      const add = cells.map((c) => c.match(/Additional Axles \$([\d.]+)/i));
      if (add.some((m) => !m)) throw new Error('Port Authority toll table: no additional-axle rate for class 6');
      extra = Object.fromEntries(COLUMNS.map((k, i) => [k, money(add[i][1])]));
    }
  }
  for (const n of [2, 3, 4, 5, 6]) if (!out[n]) throw new Error(`Port Authority toll table: no class ${n} row`);
  return { rows: out, extra };
}

/** Pure: the page model's JSON → the HTML of its "Toll Rates" table (the page is rendered in the browser from this JSON). */
export function tableFromModel(json) {
  let found = null;
  const walk = (o) => {
    if (found) return;
    if (typeof o === 'string') {
      if (/<table/i.test(o) && /OFF-PEAK HOURS/.test(o)) found = o;
    } else if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v);
  };
  walk(JSON.parse(json));
  if (!found) throw new Error('Port Authority page model: toll table not found');
  return found;
}

/** Pure: cents for axles 2..7 in one column; 7 axles = 6 axles + one additional axle. */
export function ratesFor({ rows, extra }, col) {
  return AXLES.map((a) => (a <= 6 ? rows[a][col] : rows[6][col] + extra[col]));
}

const NIGHT = [['22:00', '24:00']];
const EARLY = [['00:00', '06:00']];
const STEPS = [
  {
    key: 'night',
    label: 'NY/NJ E-ZPass overnight (trucks, Sun–Thu 10 p.m.–6 a.m.)',
    weekdays: [],
    // the night "until 6 a.m. the following morning" covers Sun–Thu evenings and Mon–Fri early mornings
    byDay: { 0: NIGHT, 1: [...EARLY, ...NIGHT], 2: [...EARLY, ...NIGHT], 3: [...EARLY, ...NIGHT], 4: [...EARLY, ...NIGHT], 5: EARLY },
  },
  {
    key: 'peak',
    label: 'NY/NJ E-ZPass peak',
    weekdays: [['06:00', '10:00'], ['16:00', '20:00']],
    weekends: [['11:00', '21:00']],
  },
];
const PAYMENTS = {
  ezpass: {
    key: 'mail',
    label: 'Tolls by Mail (E-ZPass not issued in NY or NJ)',
    issuers: [{ agencies: ['NY', 'NJ'], key: 'off', label: 'NY/NJ E-ZPass off-peak', zone: ZONE, steps: STEPS }],
  },
  plate: { key: 'mail', label: 'Tolls by Mail' },
  cash: { key: 'mail', label: 'Tolls by Mail (cashless: no cash lanes)' },
};

/**
 * [facility id, FHWA row, name, roads, [lng, lat, bearing of the New York-bound direction], height limit (in), note]
 * Positions: the midpoint of the New York-bound OpenStreetMap carriageway over the water (Overpass, 2026-12-14); the
 * bearing is that way's heading there. The Lincoln Tunnel point is the midpoint of the New York-bound tunnel way.
 */
const CROSSINGS = [
  ['pa-george-washington-bridge', 122, 'George Washington Bridge (upper level)', ['George Washington Bridge', 'I 95', 'I-95', 'US 1', 'US 9', 'US 46'], [-73.95663, 40.85238, 105], 162, 'Trucks must use the upper level (Truckers’ Guide).'],
  ['pa-goethals-bridge', 123, 'Goethals Bridge', ['Goethals Bridge', 'I 278', 'I-278'], [-74.19607, 40.63462, 125], 162],
  ['pa-bayonne-bridge', 125, 'Bayonne Bridge', ['Bayonne Bridge', 'NJ 440', 'NY 440'], [-74.14191, 40.64278, 197], 162],
  ['pa-outerbridge-crossing', 126, 'Outerbridge Crossing', ['Outerbridge Crossing', 'NJ 440', 'NY 440'], [-74.25331, 40.52441, 86], 162],
  ['pa-lincoln-tunnel', 127, 'Lincoln Tunnel (North and South tubes)', ['Lincoln Tunnel', 'NJ 495', 'NJ-495'], [-74.01493, 40.76455, 119], 156, 'No trucks in the Center Tube (Truckers’ Guide); height limit 13 ft.'],
];

function build(ctx) {
  const table = parseRates(tableFromModel(ctx.text(SRC.rates)));
  const sources = [
    { title: 'Port Authority toll rates (July 2026 table)', url: SRC.page },
    { title: 'Port Authority Truckers’ Guide, April 2026 (rates effective January 4, 2026)', url: SRC.guide },
  ];
  const rows = (pointId) => ({ [pointId]: { '*': Object.fromEntries(['off', 'peak', 'night', 'mail'].map((k) => [k, ratesFor(table, k)])) } });
  const common = {
    operator: SRC.operator,
    states: ['NJ', 'NY'],
    kind: 'point',
    vehicleClass: { scheme: 'axles', note: 'Trucks by axle count (2–5 axles; 6 and more pay the 6-axle toll plus the additional-axle toll)' },
    payments: PAYMENTS,
    accepts: ['e-zpass'],
    verified: ctx.today,
  };
  const facilities = CROSSINGS.map(([id, fhwa, name, roads, pos, heightIn, note]) => ({
    ...common,
    id,
    name,
    fhwaIds: [fhwa],
    status: 'verified',
    roads,
    restrictions: { maxHeightIn: heightIn, hazmat: 'Hazardous materials restricted (see the Port Authority Traffic Rules and Regulations)' },
    points: [{ id: `${id}-ny`, name: `${name} (New York-bound)`, at: [pos[0], pos[1]], bearing: pos[2] }],
    notes: [
      'Tolls are collected only entering New York; no toll entering New Jersey. Cashless: E-ZPass or Tolls by Mail.',
      'E-ZPass rates apply to NY and NJ E-ZPass accounts only; every other issuer pays Tolls by Mail. The Mid-Tier rate (tag not read) is not modelled.',
      ...(note ? [note] : []),
    ],
    sources: [...sources, { title: 'Port Authority truckers’ resources', url: 'https://www.panynj.gov/bridges-tunnels/en/trucker-resources.html' }],
    versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: rows(`${id}-ny`) })),
  }));
  facilities.push({
    ...common,
    id: 'holland-tunnel',
    name: 'Holland Tunnel',
    fhwaIds: [124],
    status: 'trucks-prohibited',
    roads: ['Holland Tunnel', 'NJ 139', 'Route 139'],
    restrictions: { trucksProhibited: true, maxHeightIn: 150 },
    points: [{ id: 'nj-portal', name: 'Holland Tunnel (New York-bound)', at: [-74.0341, 40.7279], bearing: 90 }],
    notes: [
      'Trucks with four or more axles and all tractor-trailers are prohibited in both directions (Port Authority Truckers’ Guide, April 2026): only two- and three-axle single-unit trucks are allowed.',
      'Toll collected New York-bound only; the NJ-bound approach is recognised as "No charge".',
    ],
    sources: [{ title: 'Port Authority Truckers’ Guide, April 2026 (Holland Tunnel restrictions)', url: SRC.guide }],
    versions: [],
  });
  return facilities;
}

export default {
  id: 'port-authority',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [122, 123, 124, 125, 126, 127],
  sources: [SRC.rates, SRC.guide],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // Port Authority Truckers' Guide, April 2026 (rates effective 2026-01-04), 5 axle trucks; times are America/New_York
    { facility: 'pa-goethals-bridge', entry: 'pa-goethals-bridge-ny', exit: '*', axles: 5, pay: 'off', at: '2026-12-15T12:00:00-05:00', cents: 10835, source: 'Truckers’ Guide: five axle trucks, off-peak $108.35' },
    { facility: 'pa-goethals-bridge', entry: 'pa-goethals-bridge-ny', exit: '*', axles: 5, pay: 'peak', at: '2026-12-15T08:00:00-05:00', cents: 11335, source: 'Truckers’ Guide: five axle trucks, peak $113.35' },
    { facility: 'pa-george-washington-bridge', entry: 'pa-george-washington-bridge-ny', exit: '*', axles: 5, pay: 'night', at: '2026-12-15T23:00:00-05:00', cents: 10085, source: 'Truckers’ Guide: five axle trucks, weekday overnight $100.85' },
    { facility: 'pa-outerbridge-crossing', entry: 'pa-outerbridge-crossing-ny', exit: '*', axles: 5, pay: 'mail', at: '2026-12-15T12:00:00-05:00', cents: 12835, source: 'Truckers’ Guide: five axle trucks, Tolls by Mail $128.35' },
    { facility: 'pa-lincoln-tunnel', entry: 'pa-lincoln-tunnel-ny', exit: '*', axles: 6, pay: 'peak', at: '2026-12-15T08:00:00-05:00', cents: 13602, source: 'Truckers’ Guide: six axle trucks, peak $136.02' },
  ],
};
