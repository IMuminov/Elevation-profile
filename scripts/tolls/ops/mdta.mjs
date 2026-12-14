// Maryland Transportation Authority (Part T1-F): one published rate table for its bridges and tunnels.
//   Verified: Nice/Middleton Bridge (FHWA 91), Fort McHenry Tunnel (93), JFK Memorial Highway / I-95 (94), Hatem Bridge
//   (95), Bay Bridge (96). Trucks prohibited: Baltimore Harbor Tunnel (92). Not built here (see DECISIONS "Tolls T1-F"):
//   Francis Scott Key Bridge (97, collapsed 2024-03-26, being rebuilt). I-95 Express Toll Lanes (98) and the ICC (99, estimates
//   by miles) live in ops/mdta-etl.mjs and ops/mdta-icc.mjs.
//
// Sources (official, read 2026-12-14):
//  - "Toll Rates Tables" (mdta.maryland.gov/TollRatesTables): "MARYLAND TOLL RATES Effective April 29, 2021", one table
//    per facility, 2 axle … 6+ axle; columns Commuter Plan, E-ZPass Maryland, Pay-By-Plate, Video Toll, E-ZPass
//    Out-of-State. Parsed on every refresh. MDTA plans a systemwide increase for FY2028 (from 2027-07-01 at the
//    earliest; FY2027 budget testimony): none is approved yet, so the 2021 table is open-ended.
//  - charged direction: "tolls are collected in the eastbound direction only" (Bay Bridge rate page), "in the southbound
//    direction only" (Nice/Middleton rate page), "Tolls are collected in the northbound direction only at the toll plaza
//    located one mile north of the Millard E. Tydings Memorial Bridge" (JFK facility page), "Tolls are collected in the
//    eastbound directions only" (Hatem facility page). The harbor crossings table has no one-direction footnote: both
//    directions.
//  - restrictions (Fort McHenry / Harbor Tunnel facility pages): hazardous materials (bulk gasoline, explosives,
//    propane over 10 lb per container, …) are prohibited in both tunnels; "vehicles in excess of 13 feet, 6 inches, in
//    height, or 96 inches (8 feet) in width; and all double trailers are prohibited from using the Baltimore Harbor
//    Tunnel" -> a standard 102-inch tractor-trailer may not use it.
import { axleMap } from '../classes.mjs';
import { AXLES } from '../lib.mjs';
import { htmlText, money } from './delaware-bridges.mjs';
import { iccFacility } from './mdta-icc.mjs';
import { etlFacilities, parseEtl } from './mdta-etl.mjs';

const SRC = {
  operator: 'Maryland Transportation Authority',
  tables: 'https://mdta.maryland.gov/TollRatesTables',
  bay: 'https://mdta.maryland.gov/Toll_Rates/Bay_Bridge_Rates.html',
  nice: 'https://mdta.maryland.gov/Toll_Rates/nice_rates.html',
  jfk: 'https://mdta.maryland.gov/Toll_Facilities/JFK.html',
  hatem: 'https://mdta.maryland.gov/Toll_Facilities/TJH.html',
  fmt: 'https://mdta.maryland.gov/Toll_Facilities/FMT.html',
  bht: 'https://mdta.maryland.gov/Toll_Facilities/BHT.html',
  icc: 'https://mdta.maryland.gov/ICC/Toll_Rates.html',
  notice2015: 'https://mdta.maryland.gov/sites/default/files/Files/MD_Toll_Rates_Effective_July_1.pdf',
  versions: [{ id: '2021', from: '2021-04-29T00:00:00-04:00', to: null }],
};

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n], note: n >= 6 ? '6+ axle' : undefined })) };
axleMap(CLASSES); // throws if the scheme is ambiguous

/** Rate table headings on the page, in page order. */
export const TABLES = {
  harbor: 'Baltimore Harbor Tunnel (I-895), Fort McHenry Tunnel (I-95), Francis Scott Key Bridge (I-695)',
  bay: 'William Preston Lane Jr. Memorial (Bay) Bridge (US 50/301)',
  jfk: 'John F. Kennedy Memorial Highway (I-95)',
  nice: 'Nice/Middleton Memorial Bridge (US 301)',
  hatem: 'Thomas J. Hatem Memorial Bridge (US 40)',
};
const COLS = ['md', 'pbp', 'video', 'oos'];

/**
 * Pure: the rate-table page text → { [table]: { md, pbp, video, oos: cents[6] } } for axles 2..7 (7 = the "6+ axle"
 * row). Rows read "5 axle N/A $24 $24 $36 $24": Commuter Plan (ignored), E-ZPass Maryland, Pay-By-Plate, Video Toll,
 * E-ZPass Out-of-State. Throws when the effective date, a table or a row is missing.
 * @returns {Record<string, Record<'md' | 'pbp' | 'video' | 'oos', number[]>>}
 */
export function parseTables(text) {
  const t = text.replace(/\s+/g, ' ');
  if (!/MARYLAND TOLL RATES Effective April 29, 2021/i.test(t)) throw new Error('MDTA rate tables: effective date changed (expected April 29, 2021)');
  /** @type {Record<string, Record<'md' | 'pbp' | 'video' | 'oos', number[]>>} */
  const out = {};
  for (const [key, heading] of Object.entries(TABLES)) {
    const at = t.indexOf(heading);
    if (at < 0) throw new Error(`MDTA rate tables: no table "${heading}"`);
    const end = t.indexOf('Video Toll Rates are 1.5 times', at);
    const part = t.slice(at, end < 0 ? undefined : end);
    const row = {};
    for (const n of [2, 3, 4, 5, 6]) {
      const m = part.match(new RegExp(`${n}\\+? axle (?:N/A|\\$[\\d.]+) \\$([\\d.]+) \\$([\\d.]+) \\$([\\d.]+) \\$([\\d.]+)`, 'i'));
      if (!m) throw new Error(`MDTA rate tables: no ${n}-axle row in "${heading}"`);
      row[n] = m.slice(1, 5).map(money);
    }
    out[key] = /** @type {Record<'md' | 'pbp' | 'video' | 'oos', number[]>} */ (Object.fromEntries(COLS.map((c, i) => [c, AXLES.map((a) => row[Math.min(a, 6)][i])])));
  }
  return out;
}

const HAZMAT = 'Hazardous materials prohibited (bulk gasoline, explosives, propane over 10 lb per container, radioactive materials)';
/** [id, fhwa, name, table, roads, states, points: [suffix, label, lng, lat, bearing][], extra] (OpenStreetMap, 2026-12-14). */
const FACILITIES = [
  ['mdta-fort-mchenry-tunnel', 93, 'Fort McHenry Tunnel', 'harbor', ['Fort McHenry Tunnel', 'I 95', 'I-95'], ['MD'],
    [['nb', 'northbound, bores 3–4', -76.578234, 39.260394, 95], ['sb', 'southbound, bores 1–2', -76.578129, 39.26066, 273]],
    { restrictions: { hazmat: HAZMAT }, notes: ['Charged in both directions (no one-direction footnote on the harbor crossings table); position: tunnel midpoint.'] }],
  ['mdta-bay-bridge', 96, 'William Preston Lane Jr. Memorial (Bay) Bridge', 'bay', ['Chesapeake Bay Bridge', 'US 50', 'US-50', 'US 301', 'US-301'], ['MD'],
    [['eb', 'eastbound span', -76.376381, 38.991855, 107]],
    { notes: ['Tolls are collected eastbound only (MDTA Bay Bridge rate page); the westbound crossing is free. Position: eastbound span midpoint.'] }],
  ['mdta-jfk-highway', 94, 'John F. Kennedy Memorial Highway (I-95)', 'jfk', ['John F. Kennedy Memorial Highway', 'I 95', 'I-95'], ['MD'],
    [['nb', 'northbound toll gantry north of the Tydings Bridge', -76.0882015, 39.5854929, 72]],
    { notes: ['Tolls are collected northbound only, at the plaza one mile north of the Tydings Bridge (MDTA); southbound is free.'] }],
  ['mdta-hatem-bridge', 95, 'Thomas J. Hatem Memorial Bridge', 'hatem', ['Pulaski Highway', 'US 40', 'US-40', 'Hatem Bridge'], ['MD'],
    [['eb', 'eastbound', -76.086873, 39.562021, 59]],
    { notes: ['Tolls are collected eastbound only (MDTA); position: eastbound carriageway midpoint.', 'The Hatem E-ZPass Maryland discount plans are for 2- and 3-axle vehicles only.'] }],
  ['mdta-nice-middleton-bridge', 91, 'Harry W. Nice Memorial / Thomas "Mac" Middleton Bridge', 'nice', ['Nice Middleton Bridge', 'US 301', 'US-301'], ['MD', 'VA'],
    [['sb', 'southbound, to Virginia', -76.998341, 38.362019, 260]],
    { notes: ['Tolls are collected southbound (into Virginia) only (MDTA Nice/Middleton rate page). Position: southbound carriageway midpoint.'] }],
];
const BHT = ['mdta-baltimore-harbor-tunnel', 92, 'Baltimore Harbor Tunnel', ['Baltimore Harbor Tunnel', 'Harbor Tunnel Thruway', 'I 895', 'I-895'],
  [['nb', 'northbound', -76.571112, 39.254481, 27], ['sb', 'southbound', -76.571289, 39.254419, 207]]];

const PAYMENTS = {
  ezpass: { key: 'oos', label: 'E-ZPass (other issuers)', issuers: [{ agencies: ['MD'], key: 'md', label: 'E-ZPass Maryland' }] },
  plate: { key: 'video', label: 'Video toll (plate not registered for Pay-By-Plate)' },
  cash: { key: 'video', label: 'Video toll (all-electronic: no cash)' },
};
const NOTES = [
  'All-electronic: E-ZPass Maryland, E-ZPass of other issuers, Pay-By-Plate (registered plates, billed at the E-ZPass Maryland rate) or Video Toll (1.5 × the base rate, at most $15 more).',
  'For 3+ axles E-ZPass Maryland and other E-ZPass pay the same; the Maryland discount and commuter plans differ only for 2-axle vehicles.',
];

const pointsOf = (id, name, pts) => pts.map(([s, label, lng, lat, bearing]) => ({ id: `${id}-${s}`, name: `${name} (${label})`, at: [lng, lat], bearing }));

function build(ctx) {
  const page = htmlText(ctx.text(SRC.tables));
  const tables = parseTables(page);
  const src = (title, url) => ({ title, url });
  const common = [src('MDTA Toll Rates Tables (effective April 29, 2021)', SRC.tables)];
  const dir = {
    'mdta-bay-bridge': [src('MDTA Bay Bridge rates (tolls eastbound only)', SRC.bay)],
    'mdta-nice-middleton-bridge': [src('MDTA Nice/Middleton Bridge rates (tolls southbound only)', SRC.nice)],
    'mdta-jfk-highway': [src('MDTA: John F. Kennedy Memorial Highway (tolls northbound only)', SRC.jfk)],
    'mdta-hatem-bridge': [src('MDTA: Thomas J. Hatem Memorial Bridge (tolls eastbound only)', SRC.hatem)],
    'mdta-fort-mchenry-tunnel': [src('MDTA: Fort McHenry Tunnel (hazardous materials)', SRC.fmt)],
  };
  const out = FACILITIES.map(([id, fhwa, name, table, roads, states, pts, extra]) => {
    const points = pointsOf(id, name, pts);
    const sources = [...common, ...(dir[id] ?? [])];
    return {
      id,
      name,
      operator: SRC.operator,
      states,
      fhwaIds: [fhwa],
      kind: 'point',
      status: 'verified',
      roads,
      vehicleClass: { scheme: 'axles', note: '2 axle … 6+ axle (7 axles pay the 6+ rate)' },
      payments: PAYMENTS,
      accepts: ['e-zpass'],
      ...(extra.restrictions ? { restrictions: extra.restrictions } : {}),
      points,
      notes: [...NOTES, ...extra.notes],
      sources,
      verified: ctx.today,
      versions: SRC.versions.map((v) => ({ id: v.id, from: v.from, to: v.to, sources, rates: Object.fromEntries(points.map((p) => [p.id, { '*': tables[table] }])) })),
    };
  });
  const [id, fhwa, name, roads, pts] = BHT;
  out.push({
    id,
    name,
    operator: SRC.operator,
    states: ['MD'],
    fhwaIds: [fhwa],
    kind: 'point',
    status: 'trucks-prohibited',
    roads,
    restrictions: { trucksProhibited: true, maxHeightIn: 162, hazmat: HAZMAT },
    points: pointsOf(id, name, pts),
    notes: [
      'Vehicles over 13 ft 6 in high or 96 in (8 ft) wide and all double trailers are prohibited (MDTA): a standard 102-inch tractor-trailer may not use the tunnel. Trucks use the Fort McHenry Tunnel (I-95) or the I-695 beltway.',
      'The published toll (the harbor crossings table) applies to vehicles allowed in the tunnel.',
    ],
    sources: [...common, src('MDTA: Baltimore Harbor Tunnel (size limits and hazardous materials)', SRC.bht)],
    verified: ctx.today,
    versions: [],
  });
  out.push(...etlFacilities(parseEtl(page), { today: ctx.today, from: '2024-12-01T00:00:00-05:00', operator: SRC.operator, sources: common }));
  const iccSources = [
    ...common,
    src('MDTA ICC toll rates: per-mile rates, pricing periods, minimum toll', SRC.icc),
    src('MDTA "A New Direction for Maryland" (July 1, 2015): ICC per-mile rates by axle count', SRC.notice2015),
  ];
  out.push(iccFacility({ today: ctx.today, from: '2026-01-01T00:00:00-05:00', sources: iccSources, operator: SRC.operator }));
  return out;
}

const FMT = 'mdta-fort-mchenry-tunnel';
export default {
  id: 'mdta',
  operator: SRC.operator,
  region: 'midatlantic',
  fhwaIds: [91, 92, 93, 94, 95, 96, 98, 99],
  sources: [SRC.tables, SRC.bay, SRC.nice, SRC.jfk, SRC.hatem, SRC.fmt, SRC.bht, SRC.icc],
  versions: () => SRC.versions.map((v) => v.id),
  classes: CLASSES,
  build,
  fixtures: [
    // MDTA Toll Rates Tables, effective April 29, 2021 (read 2026-12-14)
    { facility: FMT, entry: `${FMT}-nb`, exit: '*', axles: 5, pay: 'oos', at: '2026-12-14T10:00:00-05:00', cents: 2400, source: 'Harbor crossings, 5 axle, E-ZPass Out-of-State: $24' },
    { facility: FMT, entry: `${FMT}-sb`, exit: '*', axles: 5, pay: 'video', at: '2026-12-14T10:00:00-05:00', cents: 3600, source: 'Harbor crossings, 5 axle, Video Toll: $36' },
    { facility: 'mdta-jfk-highway', entry: 'mdta-jfk-highway-nb', exit: '*', axles: 5, pay: 'video', at: '2026-12-14T10:00:00-05:00', cents: 6300, source: 'JFK Memorial Highway, 5 axle, Video Toll: $63' },
    // MDTA Toll Rates Tables, I-95 Express Toll Lanes schedules (read 2026-12-14)
    { facility: 'mdta-i95-etl-no', entry: 'I-95/I-895', exit: '67', axles: 5, pay: 'ez-peak', at: '2026-12-14T16:00:00-05:00', cents: 858, source: 'I95/I895 to MD 43 northbound, 5 axle, E-ZPass Peak: $8.58' },
    { facility: 'mdta-i95-etl-no', entry: '67', exit: '74', axles: 5, pay: 'ez-off', at: '2026-12-14T10:00:00-05:00', cents: 734, source: 'MD 43 to MD 152 northbound, 5 axle, E-ZPass Off-Peak: $7.34' },
    { facility: 'mdta-i95-etl-no', entry: 'I-95/I-895', exit: '74', axles: 5, pay: 'video-night', at: '2026-12-14T23:00:00-05:00', cents: 863, source: 'I95/I895 to MD 152 northbound, 5 axle, Video Toll Overnight: $8.63' },
    { facility: 'mdta-i95-etl-so', entry: '67', exit: 'I-95/I-895', axles: 5, pay: 'ez-night', at: '2026-12-14T23:00:00-05:00', cents: 294, source: 'MD 43 to I95/I895 southbound, 5 axle, E-ZPass Overnight: $2.94' },
    // MDTA ICC toll rates page (read 2026-12-14): I-370 to US 1, 2 axles with E-ZPass
    { facility: 'mdta-icc', entry: '2', exit: 'US 1', axles: 2, pay: 'ez-peak', at: '2026-12-14T07:00:00-05:00', cents: 386, source: 'ICC page: I-370 to US 1, 2 axles, Peak: $3.86' },
    { facility: 'mdta-icc', entry: 'US 1', exit: '2', axles: 2, pay: 'ez-off', at: '2026-12-14T10:00:00-05:00', cents: 298, source: 'ICC page: I-370 to US 1, 2 axles, Off-Peak: $2.98' },
    { facility: 'mdta-icc', entry: '2', exit: 'US 1', axles: 2, pay: 'ez-night', at: '2026-12-14T23:30:00-05:00', cents: 123, source: 'ICC page: I-370 to US 1, 2 axles, Overnight: $1.23' },
  ],
};
