// MTA Bridges and Tunnels (Triborough Bridge and Tunnel Authority): Bronx-Whitestone (FHWA 162), Throgs Neck (163),
// Verrazzano-Narrows (164), Queens Midtown Tunnel (165), Hugh L. Carey / Brooklyn Battery Tunnel (166), Marine Parkway-
// Gil Hodges Memorial (176), Cross Bay Veterans Memorial (177) and RFK / Triborough (161); the Henry Hudson Bridge (175)
// is listed as trucks-prohibited (parkway: "Only vehicles authorized to use parkways are authorized to use the Henry
// Hudson Bridge", on the same truck page; PROHIB, 2026-12-15).
//
// Sources (official):
//  - the truck toll page, parsed on every refresh: https://www.mta.info/fares-tolls/tolls/vehicle-types/trucks
//    ("These toll rates are effective as of January 4, 2026"; plain `curl` is served, browser User-Agents get 403);
//  - the Crossing Charge Schedule adopted by the Board on 2025-09-30 (Part 1021.1 of Title 21 NYCRR), "Bridge and Tunnel
//    Toll Change Items": https://www.mta.info/document/186876 (implemented on or about 2026-01-04). Its truck classes
//    32-36 equal the page's, and the Verrazzano-Narrows has the same truck charges as Bronx-Whitestone, Throgs Neck,
//    Queens Midtown and Carey.
// Charged direction: every crossing, both directions. The schedule lists one "Crossing Charge" per crossing (the Board
// summary calls it "the one-way ... Crossing Charge"), with no facility exempt in either direction. See DECISIONS.
// Payment columns for a truck: E-ZPass for New York Customer Service Center (NYCSC) accounts (tags issued by the Port
// Authority, the Thruway and MTA B&T = "NY") with the tag mounted; everything else (other issuers, plate, cash) pays
// "Tolls by Mail / non-NYCSC E-ZPass". The Mid-Tier rate (an NYCSC tag that was not read) is not modelled.
// RFK: three spans (Manhattan, Bronx, Queens) meet on Randalls Island and a trip between two of them pays one crossing
// charge. The toll plaza layout is not published, so each span has ONE point, in the direction toward the island: every
// trip enters the island exactly once, so it is charged exactly once whichever two spans it uses (T1-D4, 2026-12-14).
// Six axles or greater is one flat charge (class 36); the per-axle add-on (class 38) applies only to class 31 cars.
// A new schedule: add a version to SRC.versions (from/to in America/New_York) and fixtures; the page is parsed.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'MTA Bridges and Tunnels',
  rates: 'https://www.mta.info/fares-tolls/tolls/vehicle-types/trucks',
  schedule: 'https://www.mta.info/document/186876',
  versions: [{ id: '2026', from: '2026-01-04T00:00:00-05:00', to: null }],
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6', axles: [6, 7], note: '6 axles or greater: one flat charge' }]),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

const cellText = (c) =>
  c
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const money = (s) => Math.round(Number(s) * 100);
const HEAD = [/E-ZPass \(NYCSC\)/i, /Mid-Tier/i, /Tolls by Mail/i];
/** The page prints two tables, each under a heading naming its crossings. */
const GROUPS = [
  { key: 'major', heading: /Bronx-Whitestone/i },
  { key: 'minor', heading: /Cross Bay and Marine Parkway/i },
];

/**
 * Pure: the truck page's HTML → { major, minor }, each { 2..6: { ezpass, mid, mail } } in cents ("6 Axles or Greater" is
 * class 6). Throws when a table, its column order or a class row is missing.
 */
export function parseRates(html) {
  const chunks = html.replace(/<script[\s\S]*?<\/script>/gi, '').split(/<table/i);
  const out = {};
  for (const { key, heading } of GROUPS) {
    // the table whose preceding text (after the previous table's end) holds the heading
    const idx = chunks.findIndex((c, i) => i > 0 && heading.test(cellText(chunks[i - 1].split(/<\/table>/i).pop())) && /E-ZPass \(NYCSC\)/i.test(c));
    if (idx < 0) throw new Error(`MTA truck page: the ${key} table was not found`);
    const table = chunks[idx].split(/<\/table>/i)[0];
    const head = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => cellText(m[1]));
    if (head.length !== 4 || HEAD.some((re, i) => !re.test(head[i + 1]))) throw new Error(`MTA truck page: column order changed (${head.join(' | ')})`);
    const rows = {};
    for (const tr of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]));
      const m = /^([2-6])\s*Axles?(?:\s+or Greater)?$/i.exec(cells[0] ?? '');
      if (!m) continue;
      const v = cells.slice(1).map((c) => /^\$([\d,]+\.\d\d)$/.exec(c)?.[1].replace(',', ''));
      if (cells.length !== 4 || v.some((x) => !x)) throw new Error(`MTA truck page: bad row "${cells.join(' | ')}"`);
      rows[Number(m[1])] = { ezpass: money(v[0]), mid: money(v[1]), mail: money(v[2]) };
    }
    for (const n of [2, 3, 4, 5, 6]) if (!rows[n]) throw new Error(`MTA truck page: no ${n}-axle row in the ${key} table`);
    out[key] = rows;
  }
  return out;
}

/** Pure: cents for axles 2..7 in one column; 6 axles or greater is one charge. */
export function ratesFor(rows, col) {
  return AXLES.map((a) => rows[Math.min(a, 6)][col]);
}

const ZONE = 'America/New_York';
const PAYMENTS = {
  ezpass: { key: 'mail', label: 'Tolls by Mail / non-NYCSC E-ZPass', issuers: [{ agencies: ['NY'], key: 'ezpass', label: 'New York (NYCSC) E-ZPass', zone: ZONE }] },
  plate: { key: 'mail', label: 'Tolls by Mail' },
  cash: { key: 'mail', label: 'Tolls by Mail (cashless: no cash lanes)' },
};

const H_STD = 162; // 13 ft 6 in
const H_TUNNEL = 145; // 12 ft 1 in (MTA trucks page: Queens Midtown and Hugh L. Carey)
const NO_HAZMAT = 'Hazardous materials prohibited (MTA Bridges and Tunnels)';

/**
 * [facility id, FHWA row, name, group, roads, height limit (in), hazmat, [[label, lng, lat, bearing], …], note]
 * Positions: the midpoint (by length) of each one-way OpenStreetMap carriageway over the water or through the tunnel,
 * and its heading there (Overpass, 2026-12-14); the cashless gantries are not mapped. Both directions are charged.
 */
const CROSSINGS = [
  ['mta-rfk-bridge', 161, 'Robert F. Kennedy (Triborough) Bridge', 'major', ['Robert F. Kennedy Bridge', 'Triborough Bridge', 'RFK Bridge', 'I 278', 'I-278'], H_STD, null, [['Manhattan span, toward Randalls Island', -73.92706, 40.79996, 119], ['Bronx span, toward Randalls Island', -73.91766, 40.80086, 209], ['Queens span, toward Randalls Island', -73.92662, 40.7797, 330]], 'RFK'],
  ['mta-bronx-whitestone-bridge', 162, 'Bronx-Whitestone Bridge', 'major', ['Bronx-Whitestone Bridge', 'Bronx–Whitestone Bridge', 'I 678', 'I-678'], H_STD, null, [['Bronx-bound', -73.83051, 40.80332, 334], ['Queens-bound', -73.83064, 40.80328, 154]]],
  ['mta-throgs-neck-bridge', 163, 'Throgs Neck Bridge', 'major', ['Throgs Neck Bridge', 'I 295', 'I-295'], H_STD, null, [['Bronx-bound', -73.79362, 40.80872, 360], ['Queens-bound', -73.79377, 40.80867, 180]]],
  ['mta-verrazzano-narrows-bridge', 164, 'Verrazzano-Narrows Bridge', 'major', ['Verrazzano-Narrows Bridge', 'Verrazzano–Narrows Bridge', 'I 278', 'I-278'], H_STD, null, [['Staten Island-bound', -74.04646, 40.60612, 247], ['Brooklyn-bound', -74.04465, 40.60649, 67]]],
  ['mta-queens-midtown-tunnel', 165, 'Queens Midtown Tunnel', 'major', ['Queens Midtown Tunnel', 'Queens–Midtown Tunnel', 'I 495', 'I-495'], H_TUNNEL, NO_HAZMAT, [['Manhattan-bound', -73.96313, 40.74451, 312], ['Queens-bound', -73.96308, 40.74425, 132]]],
  ['mta-hugh-l-carey-tunnel', 166, 'Hugh L. Carey (Brooklyn Battery) Tunnel', 'major', ['Hugh L. Carey Tunnel', 'Brooklyn–Battery Tunnel', 'Brooklyn-Battery Tunnel', 'I 478', 'I-478'], H_TUNNEL, NO_HAZMAT, [['Manhattan-bound', -74.01234, 40.69315, 344], ['Brooklyn-bound', -74.0125, 40.69314, 164]]],
  ['mta-marine-parkway-bridge', 176, 'Marine Parkway-Gil Hodges Memorial Bridge', 'minor', ['Marine Parkway-Gil Hodges Memorial Bridge', 'Marine Parkway–Gil Hodges Memorial Bridge', 'Marine Parkway Bridge'], H_STD, null, [['Rockaway-bound', -73.88584, 40.57491, 155], ['Brooklyn-bound', -73.88575, 40.57494, 335]]],
  ['mta-cross-bay-bridge', 177, 'Cross Bay Veterans Memorial Bridge', 'minor', ['Cross Bay Veterans Memorial Bridge', 'Cross Bay Bridge', 'Cross Bay Boulevard'], H_STD, null, [['Rockaway-bound', -73.82016, 40.59285, 168], ['Queens-bound', -73.81987, 40.59229, 348]]],
];

/** The page's sentence that bars trucks from the Henry Hudson Bridge; the build fails if it disappears. */
const HENRY_HUDSON_RULE = /Only vehicles authorized to use parkways are authorized to use the Henry Hudson Bridge/;

/**
 * Henry Hudson Bridge (FHWA 175): no price, a warning. One point per deck (upper deck southbound, lower deck
 * northbound), at the midpoint of each OSM carriageway over Spuyten Duyvil Creek (Overpass, 2026-12-15); a 60 m radius
 * keeps the Broadway Bridge and the rail bridge nearby out.
 */
function henryHudson(html, sources) {
  if (!HENRY_HUDSON_RULE.test(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))) throw new Error('MTA truck page: the Henry Hudson Bridge parkway rule is missing');
  return {
    id: 'mta-henry-hudson-bridge',
    name: 'Henry Hudson Bridge',
    operator: SRC.operator,
    states: ['NY'],
    kind: 'point',
    fhwaIds: [175],
    status: 'trucks-prohibited',
    roads: ['Henry Hudson Bridge', 'Henry Hudson Parkway'],
    restrictions: { trucksProhibited: true },
    points: [
      { id: 'mta-henry-hudson-bridge-0', name: 'Henry Hudson Bridge (southbound, upper deck)', at: [-73.92195, 40.87792], bearing: 229, radiusM: 60 },
      { id: 'mta-henry-hudson-bridge-1', name: 'Henry Hudson Bridge (northbound, lower deck)', at: [-73.92212, 40.87782], bearing: 49, radiusM: 60 },
    ],
    notes: [
      'Parkway bridge: only vehicles authorized to use parkways may use it, so trucks are not allowed (MTA truck toll page; NYC DOT: commercial vehicles are not permitted on the Henry Hudson Parkway north of 59th Street).',
    ],
    sources: [
      sources[0],
      { title: 'NYC DOT parkway restrictions (commercial vehicles not permitted)', url: 'https://www.nyc.gov/html/dot/html/motorist/parkway-restrictions.shtml' },
    ],
    versions: [],
  };
}

function build(ctx) {
  const html = ctx.text(SRC.rates);
  const tables = parseRates(html);
  const sources = [
    { title: 'MTA Bridges and Tunnels truck toll rates (effective January 4, 2026)', url: SRC.rates },
    { title: 'MTA Bridges and Tunnels Crossing Charge Schedule, Board action 2025-09-30 (21 NYCRR 1021.1)', url: SRC.schedule },
  ];
  return [...CROSSINGS.map(([id, fhwa, name, group, roads, heightIn, hazmat, dirs, kind]) => {
    const t = tables[group];
    const points = dirs.map(([label, lng, lat, bearing], i) => ({ id: `${id}-${i}`, name: `${name} (${label})`, at: [lng, lat], bearing }));
    const col = Object.fromEntries(['ezpass', 'mail'].map((k) => [k, ratesFor(t, k)]));
    return {
      id,
      name,
      operator: SRC.operator,
      states: ['NY'],
      kind: 'point',
      fhwaIds: [fhwa],
      status: 'verified',
      vehicleClass: { scheme: 'axles', note: 'Trucks by axle count (2–5 axles; 6 or more pay one charge)' },
      payments: PAYMENTS,
      accepts: ['e-zpass'],
      roads,
      restrictions: { maxWeightLb: 80000, maxHeightIn: heightIn, ...(hazmat ? { hazmat } : {}) },
      points,
      notes: [
        kind === 'RFK'
          ? 'One crossing charge per trip through Randalls Island (any two spans), charged where the trip enters the island. Cashless: E-ZPass or Tolls by Mail.'
          : 'Charged in both directions (per crossing). Cashless: E-ZPass or Tolls by Mail.',
        'The E-ZPass rate applies to New York Customer Service Center accounts only (tags issued in New York); every other issuer, plate and cash pay Tolls by Mail. The Mid-Tier rate (tag not read) is not modelled.',
      ],
      verified: ctx.today,
      sources,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: Object.fromEntries(points.map((p) => [p.id, { '*': col }])) })),
    };
  }), henryHudson(html, sources)];
}

export default {
  id: 'mta',
  operator: SRC.operator,
  region: 'northeast',
  fhwaIds: [161, 162, 163, 164, 165, 166, 175, 176, 177],
  sources: [SRC.rates, SRC.schedule],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // MTA truck toll page / Crossing Charge Schedule classes 32-36 (effective 2026-01-04); 5 axles unless stated
    { facility: 'mta-rfk-bridge', entry: 'mta-rfk-bridge-2', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 3684, source: 'Truck toll rates: Robert F. Kennedy Bridge, 5 axle, E-ZPass (NYCSC) $36.84' },
    { facility: 'mta-bronx-whitestone-bridge', entry: 'mta-bronx-whitestone-bridge-0', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 3684, source: 'Truck toll rates: 5 axle, E-ZPass (NYCSC) $36.84' },
    { facility: 'mta-verrazzano-narrows-bridge', entry: 'mta-verrazzano-narrows-bridge-1', exit: '*', axles: 5, pay: 'mail', at: '2026-12-15T12:00:00-05:00', cents: 6510, source: 'Truck toll rates: 5 axle, Tolls by Mail / non-NYCSC E-ZPass $65.10' },
    { facility: 'mta-hugh-l-carey-tunnel', entry: 'mta-hugh-l-carey-tunnel-0', exit: '*', axles: 6, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 4298, source: 'Truck toll rates: 6 axles or greater, E-ZPass (NYCSC) $42.98' },
    { facility: 'mta-queens-midtown-tunnel', entry: 'mta-queens-midtown-tunnel-1', exit: '*', axles: 3, pay: 'mail', at: '2026-12-15T12:00:00-05:00', cents: 3962, source: 'Truck toll rates: 3 axle, Tolls by Mail $39.62' },
    { facility: 'mta-cross-bay-bridge', entry: 'mta-cross-bay-bridge-0', exit: '*', axles: 5, pay: 'ezpass', at: '2026-12-15T12:00:00-05:00', cents: 1843, source: 'Truck toll rates (Cross Bay and Marine Parkway): 5 axle, E-ZPass (NYCSC) $18.43' },
    { facility: 'mta-marine-parkway-bridge', entry: 'mta-marine-parkway-bridge-1', exit: '*', axles: 5, pay: 'mail', at: '2026-12-15T12:00:00-05:00', cents: 3255, source: 'Truck toll rates (Cross Bay and Marine Parkway): 5 axle, Tolls by Mail $32.55' },
  ],
};
