// Florida's Turnpike Enterprise (T1-H): Turnpike mainline SR 91 (FHWA 46), Homestead Extension SR 821 (50), Beachline
// West SR 528 (49), Sawgrass Expressway SR 869 (54), Veterans Expressway SR 589 (56), Seminole Expressway SR 417 (57),
// Southern Connector Extension SR 417 (61), Suncoast Parkway SR 589 (63), Polk Parkway SR 570 (64).
// I-4 Connector (339, T1-H2): one plaza, a toll per movement. FTE's map defines them: "S" = to/from the east on I-4 and the west
// on the Selmon Expressway, "Z" = to/from the west on I-4 and the east on the Selmon, "T" = both I-4 directions to/from the Port of
// Tampa (22nd Street). Each movement is its own lane group of OSM gantries (florida-geometry.mjs OVERRIDES), a few metres wide.
// T2-C: the FDOT facilities FTE prints in the same tables: Sunshine Skyway Bridge I-275 (30), Alligator Alley I-75 (44),
// Pinellas Bayway System SR 682 / SR 679 (33), Garcon Point Bridge SR 281 (43), Daniel Webster Western Beltway Part C SR 429
// (59), and the FDOT section of the Wekiva Parkway SR 429 (addition X-23). FTE's maps print the charged direction where a plaza charges one way only (Skyway, Alligator Alley, Bayway).
// Not here (DECISIONS "Tolls T1-H"): Beachline East (47; FTE prints only its "FDOT portion", the rest is CFX's).
//
// Source (official): the region PDFs linked from FTE's toll rate page (ops/florida-rates.mjs parses them). Every table
// row is one toll location: a mainline PLAZA (gantries across both carriageways) or an interchange whose ramps carry
// gantries. All-electronic, both directions at every gantry it covers. Columns: SunPass rate and TOLL-BY-PLATE rate for
// 2, 3, 4, 5 axles and each additional axle. FTE: "With SunPass, customers will always pay the lowest toll rate
// available"; the accepted transponders (SunPass, E-PASS, E-ZPass, LeeWay, Peach Pass, NC Quick Pass, PIKEPASS, K-TAG,
// EZTAG, TollTag, Express Toll) pay the transponder rate, anything else is billed TOLL-BY-PLATE ($2.50 invoice charge
// not included). No cash.
// Each table has its own "FDOT Toll Rates - Effective <date>" line (Florida indexes on its own dates, e.g. HEFT
// 2026-04-21, mainline north of Three Lakes 2026-08-14, Suncoast 2025-08-25): a facility's version starts on the
// latest date among its tables, and the notes list each table's date.
// Positions: scripts/tolls/data/florida-gantries.json, made once by scripts/tolls/florida-geometry.mjs from OSM gantry
// nodes (plazas: one point per direction, radius 60 m + spread; ramps: 12–30 m, so only a route using the ramp pays).
import { readFileSync } from 'node:fs';
import { axleMap } from '../classes.mjs';
import { RATE_PAGE, REGION_PDFS, byAxles, eastern, parseRegion } from './florida-rates.mjs';

const OPERATOR = "Florida's Turnpike Enterprise (FDOT)";
const GEOMETRY = 'scripts/tolls/data/florida-gantries.json';
const CALCULATOR = 'https://floridasturnpike.com/TollCalc/index.htm';
const AET = 'https://floridasturnpike.com/tolls/all-electronic-tolling/';

/** facility id → FHWA row, name, road names for the matcher */
const FACILITIES = {
  'fl-turnpike': { fhwa: 46, name: "Florida's Turnpike (SR 91)", roads: ["Florida's Turnpike", 'Ronald Reagan Turnpike', 'SR 91', 'FL 91', "Florida's Turnpike Thru Lanes"] },
  'fl-heft': { fhwa: 50, name: "Homestead Extension of Florida's Turnpike (SR 821)", roads: ["Homestead Extension of Florida's Turnpike", 'HEFT', 'SR 821', 'FL 821'] },
  'fl-beachline-west': { fhwa: 49, name: 'Beachline West Expressway (SR 528)', roads: ['Beachline Expressway', 'Martin Andersen Beachline Expressway', 'SR 528', 'FL 528'] },
  'fl-sawgrass': { fhwa: 54, name: 'Sawgrass Expressway (SR 869)', roads: ['Sawgrass Expressway', 'SR 869', 'FL 869'] },
  'fl-veterans': { fhwa: 56, name: 'Veterans Expressway (SR 589)', roads: ['Veterans Expressway', 'SR 589', 'FL 589'] },
  'fl-seminole': { fhwa: 57, name: 'Seminole Expressway (SR 417)', roads: ['Seminole Expressway', 'SR 417', 'FL 417'] },
  'fl-southern-connector': { fhwa: 61, name: 'Southern Connector Extension (SR 417)', roads: ['Southern Connector Extension', 'SR 417', 'FL 417'] },
  'fl-suncoast': { fhwa: 63, name: 'Suncoast Parkway (SR 589)', roads: ['Suncoast Parkway', 'SR 589', 'FL 589'] },
  'fl-i4-connector': { fhwa: 339, name: 'I-4 Connector (Selmon Expressway Connector)', roads: ['Crosstown Connector', 'I-4 Connector', 'Selmon Expressway Connector'] },
  'fl-polk': { fhwa: 64, name: 'Polk Parkway (SR 570)', roads: ['Polk Parkway', 'SR 570', 'FL 570'] },
  'fl-sunshine-skyway': {
    fhwa: 30,
    name: 'Sunshine Skyway Bridge (I-275)',
    roads: ['Sunshine Skyway Bridge', 'Bob Graham Sunshine Skyway Bridge', 'I 275', 'I-275'],
    note: "One toll per crossing (FTE's map): the North Plaza charges southbound traffic, the South Plaza northbound.",
  },
  'fl-alligator-alley': {
    fhwa: 44,
    name: 'Alligator Alley (I-75, Everglades Parkway)',
    roads: ['Alligator Alley', 'Everglades Parkway', 'I 75', 'I-75'],
    note: "One toll per crossing (FTE's map): the West Plaza (near Naples) charges eastbound traffic, the East Plaza (near Fort Lauderdale) westbound.",
  },
  'fl-pinellas-bayway': {
    fhwa: 33,
    name: 'Pinellas Bayway System (SR 682, SR 679)',
    roads: ['Pinellas Bayway', 'Pinellas Bayway South', 'SR 682', 'FL 682', 'SR 679', 'FL 679'],
    note: "One direction per plaza (FTE's map): West Plaza (Bayway II) eastbound, East Plaza (Bayway I) westbound, South Plaza (Bayway IV, SR 679) southbound.",
  },
  'fl-garcon-point': {
    fhwa: 43,
    name: 'Garcon Point Bridge (SR 281)',
    roads: ['Avalon Boulevard', 'Garcon Point Bridge', 'SR 281', 'FL 281'],
    note: 'One gantry over both lanes; FTE prints no direction, so both directions are charged (as on every FTE facility without a direction on its map).',
  },
  'fl-western-beltway-c': {
    fhwa: 59,
    name: 'Daniel Webster Western Beltway, Part C (SR 429)',
    roads: ['Western Beltway', 'Daniel Webster Western Beltway', 'SR 429', 'FL 429'],
    note: 'Mainline plaza (both directions) and ramp tolls at the Seidel Road, US 192 and Sinclair Road half interchanges.',
  },
  'fl-wekiva': {
    extra: 'X-23',
    name: 'Wekiva Parkway, FDOT section (SR 429)',
    roads: ['Wekiva Parkway', 'SR 429', 'FL 429'],
    note: "FDOT's section east of CFX's Mount Plymouth gantry (CFX's own Wekiva gantries are in the CFX facility). Orange Plaza (MP 53, toward I-4) has no gantry on the map.",
  },
};

const CLASSES = {
  scheme: 'axles',
  classes: [2, 3, 4, 5].map((n) => ({ id: String(n), axles: [n] })).concat([{ id: '6+', axles: [6, 7], note: '5-axle rate plus the additional-axle rate per axle over five' }]),
};
axleMap(CLASSES); // throws if the scheme is ambiguous

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The PDF URLs on the rate page, one per region holding T1-H tables. */
export function regionUrls(page) {
  const links = [...page.matchAll(/href="([^"]+\.pdf)"/g)].map((m) => m[1]);
  return REGION_PDFS.map(([id, re]) => {
    const url = links.find((u) => re.test(u) && !(id === 'central' && /West-Central|South-Central/i.test(u)));
    if (!url) throw new Error(`Florida rates: no ${id} PDF on ${RATE_PAGE}`);
    return url;
  });
}

function build(ctx) {
  const urls = regionUrls(ctx.text(RATE_PAGE));
  const tables = urls.flatMap((u) => parseRegion(ctx.pdfPages(u).join('\n')));
  const geometry = JSON.parse(readFileSync(GEOMETRY, 'utf8'));
  const sources = [
    { title: "Florida's Turnpike Enterprise toll rates (region PDFs)", url: RATE_PAGE },
    ...urls.map((u) => ({ title: `Toll rates PDF: ${u.split('/').pop()}`, url: u })),
    { title: 'Electronic toll collection: accepted transponders, TOLL-BY-PLATE', url: AET },
    { title: 'SunPass toll calculator', url: CALCULATOR },
  ];
  const out = [];
  for (const [id, f] of Object.entries(FACILITIES)) {
    const mine = tables.filter((t) => t.facility === id);
    if (!mine.length) throw new Error(`Florida rates: no table for ${id}`);
    // a row printed in two tables (Lantana, Three Lakes) keeps the newer table's rate
    const rows = new Map();
    for (const t of [...mine].sort((a, b) => a.effective.localeCompare(b.effective))) for (const r of t.rows) if (r.mp) rows.set(r.label, { ...r, effective: t.effective });
    const geo = geometry[id] ?? {};
    const points = [];
    const rates = {};
    const unplaced = [];
    for (const r of rows.values()) {
      const g = geo[r.label];
      if (!g?.points.length) {
        unplaced.push(r.label);
        continue;
      }
      g.points.forEach((p, i) => {
        const pid = `${id}-${slug(r.label)}-${i + 1}`;
        points.push({ id: pid, name: `${r.label.replace(/\s*[-–]\s*/, ' – ')}${g.plaza ? '' : ' (ramp)'}`, at: p.at, bearing: p.bearing, radiusM: p.radiusM });
        rates[pid] = { '*': { sunpass: byAxles(r.sunpass), plate: byAxles(r.plate) } };
      });
    }
    const from = [...new Set(mine.map((t) => t.effective))].sort();
    const version = { id: from.at(-1), from: eastern(from.at(-1)), to: null, sources, rates };
    out.push({
      id,
      name: f.name,
      operator: OPERATOR,
      states: ['FL'],
      fhwaIds: f.fhwa ? [f.fhwa] : [],
      ...(f.extra ? { extraIds: [f.extra] } : {}),
      kind: 'point',
      status: 'verified',
      roads: f.roads,
      vehicleClass: { scheme: 'axles', note: '2–5 axles; 6 and 7 axles pay the 5-axle rate plus the additional-axle rate per axle (flat where none is printed)' },
      payments: {
        ezpass: { key: 'sunpass', label: 'SunPass rate (SunPass, E-ZPass and other accepted transponders)' },
        plate: { key: 'plate', label: 'TOLL-BY-PLATE (before the $2.50 invoice charge)' },
        cash: { key: 'plate', label: 'TOLL-BY-PLATE (all-electronic: no cash)' },
      },
      accepts: ['sunpass', 'e-zpass', 'peach-pass', 'nc-quickpass', 'pikepass', 'k-tag'],
      points,
      notes: [
        'All-electronic: each gantry charges once per crossing, in both directions; ramp tolls only when the route uses the tolled ramp.',
        `Rates in force: ${mine.map((t) => `${t.heading} from ${t.effective}`).join('; ')}.`,
        ...(unplaced.length ? [`Toll locations with no gantry on the map (not detected): ${unplaced.join(', ')}.`] : []),
        ...(id === 'fl-beachline-west' ? ['The mainline plaza total includes the Central Florida Expressway portion of the toll (printed by FTE).'] : []),
        ...(id === 'fl-i4-connector' ? ['Movements (FTE map): S = east I-4 ↔ west Selmon, Z = west I-4 ↔ east Selmon, T = both I-4 directions ↔ Port of Tampa. Each is charged once, by the lane group a route drives through (gantries a few metres apart, both directions).'] : []),
        ...(id === 'fl-turnpike' ? ['Belvedere plaza (MP 98) has no gantry on the map: it is placed where the mainline passes Belvedere Road.'] : []),
        ...(f.note ? [f.note] : []),
      ],
      sources,
      verified: ctx.today,
      versions: [version],
    });
  }
  return out;
}

export default {
  id: 'florida-turnpike',
  operator: OPERATOR,
  region: 'florida',
  fhwaIds: Object.values(FACILITIES).flatMap((f) => (f.fhwa ? [f.fhwa] : [])),
  sources: [RATE_PAGE],
  /** the rate page embeds per-request script names; the PDF names change with every new schedule (refresh re-reads them) */
  volatile: [RATE_PAGE],
  versions: () => ['per table'],
  classes: CLASSES,
  build,
  fixtures: [
    // printed schedule cells (region PDFs read 2026-12-15)
    { facility: 'fl-turnpike', entry: 'fl-turnpike-236-three-lakes-plaza-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 1035, source: 'Central Florida, Turnpike Mainline MP 236–309 (eff. 2026-08-14): 236 Three Lakes Plaza, 5 axles SunPass $10.35' },
    { facility: 'fl-heft', entry: 'fl-heft-22-bird-road-plaza-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 580, source: 'South Florida, Turnpike Mainline SR 821 (eff. 2026-04-21): 22 Bird Road Plaza, 5 axles TOLL-BY-PLATE $5.80' },
    { facility: 'fl-seminole', entry: 'fl-seminole-47-lake-jesup-plaza-1', exit: '*', axles: 6, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 1150, source: 'Central Florida, Seminole Expressway (eff. 2024-06-01): 47 Lake Jesup Plaza, 5 axles $9.20 + additional axle $2.30' },
    { facility: 'fl-i4-connector', entry: 'fl-i4-connector-0-4-mainline-plaza-s-move-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 452, source: 'West Central Florida, I-4 Connector (eff. 2023-07-01): 0.4 Mainline Plaza S-Move, 5 axles SunPass $4.52' },
    { facility: 'fl-i4-connector', entry: 'fl-i4-connector-0-4-mainline-plaza-z-move-2', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 336, source: 'West Central Florida, I-4 Connector: Z-Move, 5 axles TOLL-BY-PLATE $3.36' },
    { facility: 'fl-i4-connector', entry: 'fl-i4-connector-0-4-mainline-plaza-t-move-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 113, source: 'West Central Florida, I-4 Connector: T-Move, flat $1.13 for every axle count (no additional-axle charge)' },
    // T2-C (region PDFs read 2026-12-15)
    { facility: 'fl-sunshine-skyway', entry: 'fl-sunshine-skyway-15-north-plaza-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 464, source: 'West Central Florida, Sunshine Skyway Bridge (eff. 2026-04-12): 15 North Plaza, 5 axles SunPass $4.64' },
    { facility: 'fl-alligator-alley', entry: 'fl-alligator-alley-100-west-toll-plaza-1', exit: '*', axles: 5, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 1404, source: 'South Florida, Alligator Alley (eff. 2026-08-03): 100 West Toll Plaza, 5 axles TOLL-BY-PLATE $14.04' },
    { facility: 'fl-pinellas-bayway', entry: 'fl-pinellas-bayway-6-pinellas-bayway-iv-south-plaza-1', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 112, source: 'West Central Florida, Pinellas Bayway System (eff. 2023-09-22): 6 Pinellas Bayway IV (South Plaza), 5 axles SunPass $1.12' },
    { facility: 'fl-garcon-point', entry: 'fl-garcon-point-5-garcon-point-plaza-2', exit: '*', axles: 5, pay: 'sunpass', at: '2026-12-15T12:00:00-05:00', cents: 920, source: 'Panhandle, Garcon Point Bridge (eff. 2025-09-28): 5 Garcon Point Plaza, 5 axles SunPass $9.20' },
    { facility: 'fl-western-beltway-c', entry: 'fl-western-beltway-c-7-western-beltway-plaza-1', exit: '*', axles: 6, pay: 'plate', at: '2026-12-15T12:00:00-05:00', cents: 725, source: 'Central Florida, Western Beltway Part C (eff. 2025-02-21): 7 Western Beltway Plaza, 5 axles TOLL-BY-PLATE $5.80 + additional axle $1.45' },
  ],
};
