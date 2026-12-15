// Bay Area Toll Authority: the seven state-owned toll bridges (FHWA 8–14): San Francisco-Oakland Bay, Carquinez,
// Benicia-Martinez, Richmond-San Rafael, Antioch, San Mateo-Hayward and Dumbarton.
//
// Sources (official, read 2026-12-15):
//  - BATA Resolution No. 184, Attachment A, "Toll Schedule for Toll Bridges (Effective January 1, 2026)", parsed on every
//    refresh: one multi-axle table per calendar year 2026 … 2030 ("All Bridges": 3, 4, 5, 6, "7 axles or more") and the
//    2-axle regular toll per year; "Commencing January 1, 2027, an additional $0.25 will be added for multi-axle vehicles
//    paying by License Plate Accounts and an additional $1 will be added for multi-axle vehicles paying by invoice" (same
//    rule for 2-axle vehicles). "Toll is based on the total number of axles on the roadway in a vehicle combination."
//  - Direction (same attachment): "Tolls are collected eastbound only on Antioch Bridge, Benicia-Martinez Bridge, and
//    Carquinez Bridge and westbound only on Dumbarton Bridge, Richmond-San Rafael Bridge, San Francisco-Oakland Bay Bridge,
//    and San Mateo-Hayward Bridge." BATA's "eastbound" is the Solano / Sacramento County-bound direction: I-80 east
//    (Carquinez), I-680 north (Benicia-Martinez) and SR 160 north (Antioch).
//  - Bay Bridge congestion pricing applies to 2-axle vehicles only and is suspended (Resolution 136); the RM3 commute
//    discount is 2-axle only. Neither affects trucks.
//  - Payment: FasTrak (Bay Area and the other California agencies) only; cash ended in 2020. A transponder California
//    does not read (E-ZPass) is billed by plate: the License Plate Account column ($0.25 more than FasTrak from 2027);
//    "cash" (none since 2020) maps to the invoice column ($1.00 more from 2027).
// Positions: OSM toll gantries "… Bridge Toll" (operator Bay Area Toll Authority), read 2026-12-15 through the Overpass
// mirror; one point per plaza (the gantries' centre) with the heading of the charged carriageway.
import { axleMap } from '../classes.mjs';
import { bridgeFacility } from './delaware-bridges.mjs';
import { AXLES } from '../lib.mjs';

const SRC = {
  operator: 'Bay Area Toll Authority',
  schedule: 'https://www.bayareafastrak.org/en/common/docs/BATA-Resolution-0184_approved-2024.pdf',
  page: 'https://mtc.ca.gov/about-mtc/authorities/bay-area-toll-authority/2026-toll-increase-high-occupancy-vehicle-hov-policy-updates',
};
const TZ_OFFSET = '-08:00'; // January 1 is in Pacific Standard Time

const CLASSES = { scheme: 'axles', classes: AXLES.map((n) => ({ id: String(n), axles: [n] })) };
axleMap(CLASSES);

const dollars = (s) => Math.round(Number(s) * 100);

/**
 * Pure: the resolution's text → [{ year, base: cents[6] for axles 2..7 }], one per calendar year. The 2-axle toll comes
 * from the "2 axle vehicles— regular toll" lines, the others from the "MULTI-AXLE VEHICLES" tables. Throws when a year
 * is incomplete.
 */
export function parseSchedule(text) {
  const t = text.replace(/\s+/g, ' ');
  const years = new Map();
  for (const m of t.matchAll(/Effective January 1, (\d{4})(?: through December 31, \d{4})? 2 axle vehicles\W+regular toll: \$([\d.]+)/g)) {
    years.set(Number(m[1]), { two: dollars(m[2]) });
  }
  const multi = t.slice(t.indexOf('MULTI-AXLE VEHICLES'));
  for (const m of multi.matchAll(/Effective January 1, (\d{4})(?: through December 31, \d{4})?:? 3 axles \$([\d.]+) 4 axles \$([\d.]+) (?:Attachment A BATA Resolution No\. 184 )?5 axles \$([\d.]+) 6 axles \$([\d.]+) 7 axles or more \$([\d.]+)/g)) {
    const y = years.get(Number(m[1]));
    if (!y) throw new Error(`BATA schedule: no 2-axle toll for ${m[1]}`);
    y.multi = m.slice(2, 7).map(dollars);
  }
  const out = [...years].map(([year, y]) => {
    if (!y.multi) throw new Error(`BATA schedule: no multi-axle table for ${year}`);
    return { year, base: [y.two, ...y.multi] };
  });
  if (out.length < 5) throw new Error(`BATA schedule: ${out.length} years found, expected 2026–2030`);
  if (!/additional \$0\.25 will be added for multi-axle vehicles paying by License Plate Accounts and an additional \$1 will be added for multi-axle vehicles paying by invoice/.test(t)) {
    throw new Error('BATA schedule: the 2027 plate / invoice surcharge sentence changed');
  }
  if (!/eastbound only on Antioch Bridge, Benicia-Martinez Bridge, and Carquinez Bridge and westbound only on Dumbarton Bridge, Richmond-San Rafael Bridge, San Francisco-Oakland Bay Bridge, and San Mateo-Hayward Bridge/.test(t)) {
    throw new Error('BATA schedule: the direction sentence changed');
  }
  return out.sort((a, b) => a.year - b.year);
}

/** Pure: one year's base tolls → versions' rate columns (License Plate Account +$0.25, invoice +$1.00 from 2027). */
export const columns = ({ year, base }) => ({
  fastrak: base,
  plate: base.map((c) => c + (year >= 2027 ? 25 : 0)),
  invoice: base.map((c) => c + (year >= 2027 ? 100 : 0)),
});

/** id, FHWA row, name, roads, [lng, lat, bearing] of the plaza, direction id, label */
const BRIDGES = [
  ['bata-bay-bridge', 8, 'San Francisco-Oakland Bay Bridge', ['San Francisco-Oakland Bay Bridge', 'Bay Bridge', 'I 80', 'I-80', 'Dwight D. Eisenhower Highway'], [-122.31377, 37.82491, 259], 'wb', 'westbound, to San Francisco'],
  ['bata-carquinez', 9, 'Carquinez Bridge', ['Carquinez Bridge', 'Alfred Zampa Memorial Bridge', 'I 80', 'I-80', 'Dwight D. Eisenhower Highway'], [-122.226618, 38.069117, 339], 'eb', 'eastbound (I-80 east), to Vallejo'],
  ['bata-benicia-martinez', 10, 'Benicia-Martinez Bridge', ['Benicia-Martinez Bridge', 'George Miller Jr. Memorial Bridge', 'I 680', 'I-680', 'Senator Daniel E Boatwright Highway'], [-122.114298, 38.026937, 311], 'nb', 'northbound (I-680 north), to Benicia'],
  ['bata-richmond-san-rafael', 11, 'Richmond-San Rafael Bridge', ['Richmond-San Rafael Bridge', 'John F. McCarthy Memorial Bridge', 'I 580', 'I-580', 'John T. Knox Freeway'], [-122.403333, 37.932431, 277], 'wb', 'westbound, to San Rafael'],
  ['bata-antioch', 12, 'Antioch Bridge (John A. Nejedly)', ['Antioch Bridge', 'Senator John A. Nejedly Bridge', 'CA 160', 'CA-160', 'SR 160'], [-121.751484, 38.015077, 1], 'nb', 'northbound (SR 160 north), to Sherman Island'],
  ['bata-san-mateo-hayward', 13, 'San Mateo-Hayward Bridge', ['San Mateo-Hayward Bridge', 'San Mateo Bridge', 'CA 92', 'CA-92', 'SR 92'], [-122.15226, 37.61812, 250], 'wb', 'westbound, to San Mateo'],
  ['bata-dumbarton', 14, 'Dumbarton Bridge', ['Dumbarton Bridge', 'CA 84', 'CA-84', 'SR 84'], [-122.075104, 37.535517, 241], 'wb', 'westbound, to Menlo Park'],
];

function build(ctx) {
  const years = parseSchedule(ctx.pdfPages(SRC.schedule).join('\n'));
  const sources = [
    { title: 'BATA Resolution No. 184, Attachment A: toll schedule for toll bridges (effective January 1, 2026)', url: SRC.schedule },
    { title: 'MTC: 2026 toll increase and HOV policy updates', url: SRC.page },
  ];
  const op = {
    operator: SRC.operator,
    vehicleClass: { scheme: 'axles', note: 'Total axles on the roadway in the vehicle combination: 2, 3, 4, 5, 6, 7 or more' },
    payments: {
      ezpass: { key: 'fastrak', label: 'FasTrak' },
      plate: { key: 'plate', label: 'License Plate Account (toll invoice: $1.00 more than FasTrak from 2027)' },
      cash: { key: 'invoice', label: 'No cash: toll invoice' },
    },
    accepts: ['fastrak'],
    notes: [
      'One-way toll: the return crossing is free (BATA toll schedule).',
      'All-electronic: FasTrak, a License Plate Account or a toll invoice; E-ZPass and other out-of-state tags are not read in California (billed by plate).',
      'Position: the toll plaza gantries (OpenStreetMap).',
    ],
    sources,
    versions: years.map((y, i) => ({
      id: String(y.year),
      from: `${y.year}-01-01T00:00:00${TZ_OFFSET}`,
      to: years[i + 1] ? `${years[i + 1].year}-01-01T00:00:00${TZ_OFFSET}` : null,
      rates: columns(y),
    })),
  };
  return BRIDGES.map(([id, fhwa, name, roads, [lng, lat, bearing], dir, label]) =>
    bridgeFacility(ctx, op, { id, fhwa, name, roads, states: ['CA'], at: [lng, lat], bearing, dir, label }),
  );
}

export default {
  id: 'bata',
  operator: SRC.operator,
  region: 'west',
  fhwaIds: BRIDGES.map((b) => b[1]),
  sources: [SRC.schedule, SRC.page],
  versions: () => ['2026', '2027', '2028', '2029', '2030'],
  classes: CLASSES,
  build,
  fixtures: [
    // BATA Resolution 184, Attachment A, read 2026-12-15: 2026 "5 axles $30.50"
    { facility: 'bata-bay-bridge', entry: 'bata-bay-bridge-wb', exit: '*', axles: 5, pay: 'fastrak', at: '2026-12-15T10:00:00-08:00', cents: 3050, source: 'BATA 2026: 5 axles $30.50' },
    // 2027 "5 axles $33.00" + "$1 … paying by invoice"
    { facility: 'bata-carquinez', entry: 'bata-carquinez-eb', exit: '*', axles: 5, pay: 'invoice', at: '2027-03-01T10:00:00-08:00', cents: 3400, source: 'BATA 2027: 5 axles $33.00 + $1 invoice' },
    // 2030 "7 axles or more $55.50"
    { facility: 'bata-dumbarton', entry: 'bata-dumbarton-wb', exit: '*', axles: 7, pay: 'fastrak', at: '2030-06-01T10:00:00-07:00', cents: 5550, source: 'BATA from 2030: 7 axles or more $55.50' },
  ],
};
